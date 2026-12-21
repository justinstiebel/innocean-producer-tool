import { notFound } from "next/navigation";
import { CalendarDays, CalendarPlus, MapPin, PencilLine, Plus, Send, Trash2, Users } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Accordion, Section } from "@/components/Section";
import { TimingForm } from "@/components/TimingForm";
import { requireUser } from "@/lib/session";
import { canEditJob, personName } from "@/lib/domain";
import { TIMEZONE, TIMING_KIND_LABELS, formatWhen, utcToZoned, weekOf } from "@/lib/timings";
import type { JobMemberRow, JobRow, ProfileRow, TimingRow } from "@/lib/database.types";
import { deleteTiming } from "../../timing-actions";

export const instant = false;

export default async function TimingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireUser();

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) notFound();
  const job = jobData as JobRow;

  const [{ data: tData }, { data: mData }] = await Promise.all([
    supabase.from("timings").select("*").eq("job_id", id).order("starts_at"),
    supabase.from("job_members").select("*").eq("job_id", id),
  ]);
  const timings = (tData ?? []) as TimingRow[];
  const members = (mData ?? []) as JobMemberRow[];
  const myRole = members.find((m) => m.user_id === profile.id)?.role ?? null;
  const editable = canEditJob({ role: myRole, isAdmin: profile.is_admin });

  const { data: peopleData } = members.length
    ? await supabase.from("profiles").select("*").in("id", members.map((m) => m.user_id))
    : { data: [] };
  const team = ((peopleData ?? []) as ProfileRow[]).map((p) => ({ email: p.email, name: personName(p) }));

  const now = new Date().toISOString();
  const isPast = (t: TimingRow) => (t.ends_at ?? t.starts_at) < now;
  const next = timings.find((t) => !isPast(t));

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
    };
  };

  return (
    <AppShell
      profile={profile}
      crumbs={[{ label: "Jobs", href: "/jobs" }, { label: job.title, href: `/jobs/${job.id}` }, { label: "Timings" }]}
      jobId={job.id}
    >
      <div className="stack-lg">
        <div className="page-head">
          <div className="spread">
            <h1>Timings</h1>
            {timings.length > 0 && (
              <a className="button" href={`/jobs/${job.id}/timings/ics`} download>
                <CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" />
                Add all to my calendar
              </a>
            )}
          </div>
          <div className="meta">
            <span>{job.job_number}</span>
            <span className="dot-sep">Times in {TIMEZONE.replace("_", " ")} time</span>
          </div>
        </div>

        {next && (
          <div className="next-step">
            <span className="label">Next</span>
            <span style={{ flex: 1 }}>
              <strong>{next.title}</strong>
              <span className="muted"> · {formatWhen(next.starts_at, next.ends_at, next.all_day)}</span>
            </span>
          </div>
        )}


        {timings.length === 0 ? (
          <p className="muted">{editable ? "No dates yet. Add the first one below." : "No dates yet."}</p>
        ) : (
          [...weeks.entries()].map(([key, week]) => (
            <Section key={key} id={`w-${key}`} icon={CalendarDays} title={week.label}>
              <div className="section-body">
                <ul className="timing-list">
                  {week.items.map((t) => (
                    <li key={t.id} className={`timing${isPast(t) ? " past" : ""}`}>
                      <div className="timing-main">
                        <span className={`tag kind-${t.kind}`}>{TIMING_KIND_LABELS[t.kind]}</span>
                        <div className="timing-text">
                          <strong>{t.title}</strong>
                          <span className="muted small">{formatWhen(t.starts_at, t.ends_at, t.all_day)}</span>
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
                        <Accordion icon={PencilLine} title="Change or remove" summary={t.sequence ? `Changed ${t.sequence}×` : undefined}>
                          <TimingForm jobId={job.id} defaults={defaultsFor(t)} team={team} />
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
        )}

        {editable && (
          <Section id="add" icon={Plus} title="Add a date" description="Meetings, reviews, deadlines, shoot days and deliveries.">
            <div className="section-body padded">
              <TimingForm jobId={job.id} team={team} />
            </div>
          </Section>
        )}

        {editable && timings.some((t) => t.attendees.length) && (
          <p className="faint small">
            Send invite downloads a calendar invitation with the people already filled in. Open it and press Send in Outlook or your calendar,
            so it goes out from you. After a change, send it again and calendars update the same meeting.
          </p>
        )}
      </div>
    </AppShell>
  );
}
