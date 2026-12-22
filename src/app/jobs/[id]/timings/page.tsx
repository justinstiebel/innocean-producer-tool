import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Import, MapPin, PencilLine, Plus, Send, Shuffle, Trash2, Users } from "lucide-react";
import { Accordion, Section } from "@/components/Section";
import { ImportCalendarForm, TimingForm, type TimingDefaults } from "@/components/TimingForm";
import { CalendarCreate } from "@/components/CalendarCreate";
import { compareTimings } from "@/lib/timing-compare";
import { whatIfHref } from "@/lib/what-if/areas";
import { requireUser } from "@/lib/session";
import { canEditJob, personName, seesAllJobs } from "@/lib/domain";
import {
  TIMEZONE,
  TIMING_KIND_LABELS,
  dayLabel,
  daysCovered,
  formatWhen,
  monthGrid,
  monthLabel,
  shiftDay,
  shiftMonth,
  timeLabel,
  todayLocal,
  utcToZoned,
  weekDays,
  weekOf,
} from "@/lib/timings";
import type { JobMemberRow, JobRow, ProfileRow, TimingRow } from "@/lib/database.types";
import { deleteTiming } from "../../timing-actions";

export const instant = false;

type View = "month" | "week" | "list" | "compare";
const AGENCY = "agency";

export default async function TimingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ view?: string; at?: string; who?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const [{ data: jobData }, { data: tData }, { data: mData }, { data: bData }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("timings").select("*").eq("job_id", id).order("starts_at"),
    supabase.from("job_members").select("*").eq("job_id", id),
    supabase.from("bids").select("vendor").eq("job_id", id),
  ]);
  if (!jobData) notFound();
  const job = jobData as JobRow;
  const all = (tData ?? []) as TimingRow[];
  const members = (mData ?? []) as JobMemberRow[];
  const myRole = members.find((m) => m.user_id === profile.id)?.role ?? null;
  const editable = canEditJob({ role: myRole, isAdmin: seesAllJobs(profile) });

  const { data: peopleData } = members.length
    ? await supabase.from("profiles").select("*").in("id", members.map((m) => m.user_id))
    : { data: [] };
  const team = ((peopleData ?? []) as ProfileRow[]).map((p) => ({ email: p.email, name: personName(p) }));

  // Whose calendars are on this job: the agency, then each vendor.
  const sources = [...new Set(all.map((t) => t.source).filter((s): s is string => Boolean(s)))].sort((a, b) => a.localeCompare(b));
  const vendorNames = [...new Set([...sources, ...((bData ?? []) as { vendor: string }[]).map((b) => b.vendor)])].sort((a, b) => a.localeCompare(b));
  const tone = (source: string | null) => (source ? `src-${sources.indexOf(source) % 6}` : "src-agency");

  const who = sp.who && (sp.who === AGENCY || sources.includes(sp.who)) ? sp.who : "all";
  const timings = all.filter((t) => (who === "all" ? true : who === AGENCY ? !t.source : t.source === who));

  const now = new Date().toISOString();
  const today = todayLocal();
  const isPast = (t: TimingRow) => (t.ends_at ?? t.starts_at) < now;
  const next = timings.find((t) => !isPast(t));

  const view: View = sp.view === "week" || sp.view === "list" || sp.view === "compare" ? sp.view : "month";
  const anchor = next ? utcToZoned(next.starts_at).slice(0, 10) : today;
  const at =
    view === "month"
      ? /^\d{4}-\d{2}$/.test(sp.at ?? "") ? sp.at! : anchor.slice(0, 7)
      : /^\d{4}-\d{2}-\d{2}$/.test(sp.at ?? "") ? sp.at! : anchor;

  const href = (p: { view?: View; at?: string | null; who?: string }) => {
    const q = new URLSearchParams();
    const v = p.view ?? view;
    if (v !== "month") q.set("view", v);
    const a = p.at === undefined ? (p.view && p.view !== view ? null : at) : p.at;
    if (a) q.set("at", a);
    const w = p.who ?? who;
    if (w !== "all") q.set("who", w);
    const s = q.toString();
    return `/jobs/${job.id}/timings${s ? `?${s}` : ""}`;
  };

  // Each date under every day it covers.
  const byDay = new Map<string, TimingRow[]>();
  for (const t of timings) {
    for (const d of daysCovered(t.starts_at, t.ends_at, t.all_day)) {
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d)!.push(t);
    }
  }

  const pill = (t: TimingRow, day: string) => {
    const first = daysCovered(t.starts_at, t.ends_at, t.all_day)[0] === day;
    return (
      <Link key={t.id} data-timing={t.id} href={`${href({ view: "list", at: null })}#t-${t.id}`} className={`cal-pill ${tone(t.source)}${isPast(t) ? " past" : ""}`} title={`${t.title} · ${formatWhen(t.starts_at, t.ends_at, t.all_day)}${t.source ? ` · ${t.source}` : ""}`}>
        {!t.all_day && first && <span className="cal-time">{timeLabel(t.starts_at)}</span>}
        <span className="cal-title">{t.title}</span>
      </Link>
    );
  };

  const weeks = new Map<string, { label: string; items: TimingRow[] }>();
  for (const t of timings) {
    const w = weekOf(t.starts_at);
    if (!weeks.has(w.key)) weeks.set(w.key, { label: w.label, items: [] });
    weeks.get(w.key)!.items.push(t);
  }

  const defaultsFor = (t: TimingRow) => {
    const start = utcToZoned(t.starts_at);
    const end = t.ends_at ? utcToZoned(t.ends_at) : null;
    const endDate = end && end.slice(0, 10) !== start.slice(0, 10) ? end.slice(0, 10) : "";
    return {
      id: t.id,
      kind: t.kind,
      title: t.title,
      date: start.slice(0, 10),
      end_date: endDate,
      start_time: t.all_day ? "" : start.slice(11, 16),
      end_time: t.all_day || !end ? "" : end.slice(11, 16),
      all_day: t.all_day,
      location: t.location ?? "",
      notes: t.notes ?? "",
      attendees: t.attendees.join(", "),
      source: t.source ?? "",
    };
  };

  const existing: Record<string, TimingDefaults> = editable ? Object.fromEntries(all.map((t) => [t.id, defaultsFor(t)])) : {};
  const compare = compareTimings(all.map((t) => ({ id: t.id, kind: t.kind, title: t.title, starts_at: t.starts_at, ends_at: t.ends_at, all_day: t.all_day, source: t.source })));

  const icsHref = `/jobs/${job.id}/timings/ics${who !== "all" ? `?who=${encodeURIComponent(who)}` : ""}`;

  return (
    <div className="stack-lg">
      <div className="page-head">
        <div className="spread">
          <h1>Timings</h1>
          {timings.length > 0 && (
            <span className="row">
              <Link className="button" href={whatIfHref(job.id, "timing")}>
                <Shuffle size={16} strokeWidth={1.75} aria-hidden="true" />
                What if…
              </Link>
              <a className="button" href={icsHref} download>
                <CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" />
                {who === "all" ? "Add all to my calendar" : "Add these to my calendar"}
              </a>
            </span>
          )}
        </div>
        <div className="meta">
          <span>{job.job_number}</span>
          <span className="dot-sep">Times in {TIMEZONE.replace("_", " ")} time</span>
          <span className="dot-sep">{all.length} {all.length === 1 ? "date" : "dates"}</span>
        </div>
      </div>

      {next && (
        <div className="next-step">
          <span className="label">Next</span>
          <span style={{ flex: 1 }}>
            <strong>{next.title}</strong>
            <span className="muted"> · {formatWhen(next.starts_at, next.ends_at, next.all_day)}{next.source ? ` · ${next.source}` : ""}</span>
          </span>
        </div>
      )}

      <div className="cal-toolbar">
        <nav className="segmented-links" aria-label="View">
          {(["month", "week", "list", ...(sources.length ? (["compare"] as const) : [])] as View[]).map((v) => (
            <Link key={v} href={href({ view: v })} aria-current={v === view ? "page" : undefined}>
              {v === "month" ? "Month" : v === "week" ? "Week" : v === "list" ? "List" : "Compare"}
            </Link>
          ))}
        </nav>
        {(sources.length > 0 || who !== "all") && (
          <nav className="cal-filter" aria-label="Whose dates">
            <Link href={href({ who: "all" })} aria-current={who === "all" ? "page" : undefined}>Merged</Link>
            <Link href={href({ who: AGENCY })} aria-current={who === AGENCY ? "page" : undefined}>
              <span className="dot src-agency" aria-hidden="true" /> Agency
            </Link>
            {sources.map((s) => (
              <Link key={s} href={href({ who: s })} aria-current={who === s ? "page" : undefined}>
                <span className={`dot ${tone(s)}`} aria-hidden="true" /> {s}
              </Link>
            ))}
          </nav>
        )}
        {(view === "month" || view === "week") && (
          <div className="cal-nav">
            <Link className="button icon-only quiet" aria-label="Earlier" href={href({ at: view === "month" ? shiftMonth(at, -1) : shiftDay(at, -7) })}>
              <ChevronLeft size={16} aria-hidden="true" />
            </Link>
            <strong>{view === "month" ? monthLabel(at) : `${dayLabel(weekDays(at)[0], "long")} – ${dayLabel(weekDays(at)[6], "long")}`}</strong>
            <Link className="button icon-only quiet" aria-label="Later" href={href({ at: view === "month" ? shiftMonth(at, 1) : shiftDay(at, 7) })}>
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
            <Link className="small" href={href({ at: view === "month" ? today.slice(0, 7) : today })}>Today</Link>
          </div>
        )}
      </div>

      {(view === "month" || view === "week") && editable && (
        <p className="faint small cal-hint">Click a day to add a date, or drag across days for a shoot or a run of days. Click a date to change it.</p>
      )}

      <CalendarCreate jobId={job.id} editable={editable && (view === "month" || view === "week")} team={team} vendors={vendorNames} existing={existing} back={href({})}>
      {view === "month" && (
        <div className="cal-month" role="table" aria-label={monthLabel(at)}>
          <div className="cal-row cal-head" role="row">
            {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <span key={d} role="columnheader">{d}</span>)}
          </div>
          {monthGrid(at).map((week) => (
            <div className="cal-row" role="row" key={week[0]}>
              {week.map((day) => {
                const items = byDay.get(day) ?? [];
                const out = day.slice(0, 7) !== at;
                return (
                  <div key={day} role="cell" data-day={day} className={`cal-day${out ? " out" : ""}${day === today ? " today" : ""}`}>
                    <Link className="cal-date" href={href({ view: "week", at: day })} aria-label={`Week of ${dayLabel(day, "long")}`}>
                      {Number(day.slice(8))}
                    </Link>
                    {items.slice(0, 3).map((t) => pill(t, day))}
                    {items.length > 3 && (
                      <Link className="cal-more" href={href({ view: "week", at: day })}>+{items.length - 3} more</Link>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {view === "week" && (
        <div className="cal-week">
          {weekDays(at).map((day) => {
            const items = byDay.get(day) ?? [];
            return (
              <div key={day} data-day={day} className={`cal-wday${day === today ? " today" : ""}`}>
                <div className="cal-wday-head">{dayLabel(day, "long")}</div>
                {items.length ? items.map((t) => pill(t, day)) : <span className="faint small">–</span>}
              </div>
            );
          })}
        </div>
      )}
      </CalendarCreate>

      {view === "compare" && (
        <CompareView rows={compare.rows} vendors={compare.vendors} jobId={job.id} />
      )}

      {view === "list" &&
        (timings.length === 0 ? (
          <p className="muted">{editable ? "No dates yet. Add the first one below, or import a vendor's calendar." : "No dates yet."}</p>
        ) : (
          [...weeks.entries()].map(([key, week]) => (
            <Section key={key} id={`w-${key}`} icon={CalendarDays} title={week.label}>
              <div className="section-body">
                <ul className="timing-list">
                  {week.items.map((t) => (
                    <li key={t.id} id={`t-${t.id}`} className={`timing${isPast(t) ? " past" : ""}`}>
                      <div className="timing-main">
                        <span className={`tag kind-${t.kind}`}>{TIMING_KIND_LABELS[t.kind]}</span>
                        <div className="timing-text">
                          <strong>{t.title}</strong>
                          <span className="muted small">
                            {formatWhen(t.starts_at, t.ends_at, t.all_day)}
                            <span className="dot-sep">
                              <span className={`dot ${tone(t.source)}`} aria-hidden="true" /> {t.source ?? "Agency"}
                            </span>
                          </span>
                          {(t.location || t.attendees.length > 0) && (
                            <span className="faint small row" style={{ gap: 12 }}>
                              {t.location && (
                                <span><MapPin size={12} aria-hidden="true" /> {t.location}</span>
                              )}
                              {t.attendees.length > 0 && (
                                <span title={t.attendees.join(", ")}>
                                  <Users size={12} aria-hidden="true" /> {t.attendees.length} invited
                                </span>
                              )}
                            </span>
                          )}
                          {t.notes && <span className="small brief-body">{t.notes}</span>}
                        </div>
                        <div className="timing-actions">
                          {editable && t.attendees.length > 0 && (
                            <a className="button" href={`/jobs/${job.id}/timings/ics?event=${t.id}&invite=1`} download title="Opens in your calendar with the people filled in. Press Send there.">
                              <Send size={14} strokeWidth={1.75} aria-hidden="true" />
                              Send invite
                            </a>
                          )}
                          <a className="button quiet-link" href={`/jobs/${job.id}/timings/ics?event=${t.id}`} download>
                            <CalendarPlus size={14} strokeWidth={1.75} aria-hidden="true" />
                            My calendar
                          </a>
                        </div>
                      </div>
                      {editable && (
                        <Accordion
                          icon={PencilLine}
                          title="Change or remove"
                          summary={t.external_uid ? `From ${t.source}'s calendar; a new upload overwrites changes` : t.sequence ? `Changed ${t.sequence}×` : undefined}
                        >
                          <TimingForm jobId={job.id} defaults={defaultsFor(t)} team={team} vendors={vendorNames} />
                          <form action={deleteTiming} className="row" style={{ marginTop: 12 }}>
                            <input type="hidden" name="job_id" value={job.id} />
                            <input type="hidden" name="id" value={t.id} />
                            <button type="submit" className="quiet danger">
                              <Trash2 size={14} aria-hidden="true" /> Remove this date
                            </button>
                          </form>
                        </Accordion>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </Section>
          ))
        ))}

      {(view === "month" || view === "week") && timings.length === 0 && !editable && (
        <p className="muted">{editable ? "No dates yet. Add the first one below, or import a vendor's calendar." : "No dates yet."}</p>
      )}

      {editable && (
        <>
          <Section id="add" icon={Plus} title="Add a date" description="Meetings, reviews, deadlines, shoot days and deliveries.">
            <div className="section-body padded">
              <TimingForm jobId={job.id} team={team} vendors={vendorNames} />
            </div>
          </Section>
          <Section id="import" icon={Import} title="Import a vendor's calendar" description="Their dates appear alongside yours, in their own colour.">
            <div className="section-body padded">
              <ImportCalendarForm jobId={job.id} vendors={vendorNames} />
            </div>
          </Section>
        </>
      )}

      {editable && view === "list" && timings.some((t) => t.attendees.length) && (
        <p className="faint small">
          Send invite downloads a calendar invitation with the people already filled in. Open it and press Send in Outlook or your calendar,
          so it goes out from you. After a change, send it again and calendars update the same meeting.
        </p>
      )}
    </div>
  );
}

function CompareView({ rows, vendors, jobId }: { rows: ReturnType<typeof compareTimings>["rows"]; vendors: string[]; jobId: string }) {
  if (!vendors.length) return <p className="muted">Import a vendor&apos;s calendar to compare it with your timing.</p>;
  const moved = rows.filter((r) => r.agency && Object.values(r.vendors).some((v) => v && v.shift)).length;
  const missing = rows.filter((r) => r.agency && Object.values(r.vendors).some((v) => !v)).length;
  return (
    <div className="stack">
      <p className="compare-summary">
        {moved ? `${moved} ${moved === 1 ? "date has" : "dates have"} moved against your timing` : "Every matched date is where you planned it"}
        {missing ? `, ${missing} ${missing === 1 ? "is" : "are"} missing from a vendor's timing` : ""}.
      </p>
      <div className="table-wrap">
        <table className="rev-table compare-table">
          <thead>
            <tr>
              <th>Milestone</th>
              <th>Your timing</th>
              {vendors.map((v) => <th key={v}>{v}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.agency?.id ?? `extra-${i}`} className={r.agency ? undefined : "extra"}>
                <td>
                  <strong>{r.label}</strong>
                  <div className="faint small">{TIMING_KIND_LABELS[r.kind as keyof typeof TIMING_KIND_LABELS] ?? r.kind}{r.agency ? "" : " · only in a vendor's timing"}</div>
                </td>
                <td>{r.agency ? formatWhen(r.agency.starts_at, r.agency.ends_at, Boolean(r.agency.all_day)) : <span className="faint">–</span>}</td>
                {vendors.map((v) => {
                  const m = r.vendors[v];
                  if (!m) return <td key={v} className="faint">{r.agency ? "Not in their timing" : "–"}</td>;
                  const tone = m.shift == null ? "" : m.shift > 0 ? "late" : m.shift < 0 ? "early" : "same";
                  return (
                    <td key={v} className={`shift-${tone}`}>
                      <Link href={`/jobs/${jobId}/timings?view=list#t-${m.date.id}`}>{formatWhen(m.date.starts_at, m.date.ends_at, Boolean(m.date.all_day))}</Link>
                      {m.shift != null && (
                        <div className="small shift">{m.shift === 0 ? "Same day" : m.shift > 0 ? `${m.shift} ${m.shift === 1 ? "day" : "days"} later` : `${-m.shift} ${m.shift === -1 ? "day" : "days"} earlier`}</div>
                      )}
                      {m.date.title !== r.label && <div className="faint small">“{m.date.title}”</div>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
