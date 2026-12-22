"use client";

import { upsertVendor } from "@/app/jobs/vendor-actions";
import { CONTENT_LABELS, CONTENT_TYPES, VENDOR_STATUSES, VENDOR_STATUS_LABELS, type ContentType } from "@/lib/vendors";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowUp, Check, ChevronDown, Copy, Mail, Sparkles, UserPlus } from "lucide-react";
import { savePerson } from "@/app/admin/actions";
import { addFreelancer } from "@/app/overview/revenue-actions";
import { saveTiming } from "@/app/jobs/timing-actions";
import { saveAgencyLine } from "@/app/jobs/work-actions";
import { setJobStatus } from "@/app/jobs/actions";
import { STATUS_LABELS, STATUSES } from "@/lib/domain";
import { TIMING_KINDS, TIMING_KIND_LABELS } from "@/lib/timings";
import { cardNote, type Card, type CardInput } from "@/lib/studio";
import type { JobStatus } from "@/lib/database.types";

type CardState = "open" | "done" | "skipped";
type Turn = { role: "user" | "assistant"; text: string; cards: Card[]; states: Record<string, CardState> };

const AGENCY_KIND_LABELS = { markup: "Markup", fee: "Agency fee", cost: "Pass-through" } as const;

// A studio: the conversation is where the work happens. The assistant talks,
// shows key figures as tiles and proposes cards; a tap confirms each one.
// The job studio sits on every job page; the overview and the team page
// have their own.
export function Studio({
  jobId = "",
  status = "bidding",
  currency = "EUR",
  endpoint,
  greeting = "What's happening on this job?",
  placeholder = "Tell the job what's happening…",
  label = "Job studio",
  starters,
  next,
  ndaMissing = [],
  compact = false,
  bar = false,
  children,
}: {
  bar?: boolean;
  jobId?: string;
  status?: JobStatus;
  currency?: string;
  endpoint?: string;
  greeting?: string;
  placeholder?: string;
  label?: string;
  starters: string[];
  next?: React.ReactNode;
  ndaMissing?: string[];
  compact?: boolean;
  children?: React.ReactNode;
}) {
  const url = endpoint ?? `/jobs/${jobId}/studio`;
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const feedRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const started = turns.length > 0;
  const [open, setOpen] = useState(!bar);
  useEffect(() => {
    if (!bar || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bar, open]);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    const feed = feedRef.current;
    if (started && feed) feed.scrollTo({ top: feed.scrollHeight, behavior: "smooth" });
  }, [turns, started, open]);

  // What the assistant sees: its own text plus a note per card and what
  // happened to it.
  function toMessages(list: Turn[]) {
    return list.map((t) => {
      if (t.role === "user") return { role: "user" as const, content: t.text };
      const notes = t.cards.map((c) => cardNote(c, t.states[c.id] === "done" ? "done" : t.states[c.id] === "skipped" ? "skipped" : "proposed")).filter(Boolean);
      return { role: "assistant" as const, content: [t.text.trim(), ...notes].filter(Boolean).join("\n") || "[No answer]" };
    });
  }

  async function send(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setOpen(true);
    const history: Turn[] = [...turns, { role: "user", text: q, cards: [], states: {} }];
    let reply: Turn = { role: "assistant", text: "", cards: [], states: {} };
    setTurns([...history, reply]);
    setInput("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: toMessages(history) }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        reply = { ...reply, text: (await res.text().catch(() => "")) || "The assistant didn't answer. Try again." };
        setTurns([...history, reply]);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const l of lines) {
          if (!l.trim()) continue;
          try {
            const e = JSON.parse(l) as { type: "text"; text: string } | { type: "card"; card: Card };
            if (e.type === "text") reply = { ...reply, text: reply.text + e.text };
            else reply = { ...reply, cards: [...reply.cards, e.card], states: { ...reply.states, [e.card.id]: "open" } };
          } catch {
            // ignore a broken line
          }
        }
        setTurns([...history, reply]);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setTurns([...history, { ...reply, text: reply.text || "The connection dropped. Try again." }]);
    } finally {
      setBusy(false);
    }
  }

  function settle(turnIndex: number, cardId: string, state: CardState) {
    setTurns((list) => list.map((t, i) => (i === turnIndex ? { ...t, states: { ...t.states, [cardId]: state } } : t)));
    if (state === "done") router.refresh();
  }

  const lastAssistant = turns.length ? turns[turns.length - 1] : null;
  const replies =
    lastAssistant?.role === "assistant"
      ? (lastAssistant.cards.find((c) => c.name === "suggest_replies")?.input as CardInput<"suggest_replies"> | undefined)?.options ?? []
      : [];
  const chips = busy ? [] : started ? replies : starters;

  return (
    <section className={`studio${bar ? " chatbar" : ""}${compact ? " is-compact" : ""}${started ? " is-started" : ""}${open ? " is-open" : ""}`} aria-label={label}>
      {bar && open && (
        <button type="button" className="chatbar-min" onClick={() => setOpen(false)} aria-label="Minimise the chat">
          <ChevronDown size={18} aria-hidden="true" />
        </button>
      )}
      {open && !started && (
        <p className="studio-greeting">
          <span className="studio-mark" aria-hidden="true"><Sparkles size={14} strokeWidth={2} /></span>
          {greeting}
        </p>
      )}

      {open && (
      <div className="studio-feed" aria-live="polite" ref={feedRef}>
        {children}
        {turns.map((t, i) =>
          t.role === "user" ? (
            <p key={i} className="studio-you">{t.text}</p>
          ) : (
            <div key={i} className="studio-ai">
              {t.text ? <p className="studio-text">{t.text.trim()}</p> : !t.cards.length && <span className="typing" aria-label="Thinking"><i /><i /><i /></span>}
              {t.cards
                .filter((c) => c.name !== "suggest_replies")
                .map((c) => (
                  <StudioCard key={c.id} card={c} state={t.states[c.id] ?? "open"} jobId={jobId} status={status} currency={currency} ndaMissing={ndaMissing} onSettle={(s) => settle(i, c.id, s)} />
                ))}
            </div>
          ),
        )}
      </div>
      )}

      <div className="studio-dock">
        {!started && next}
        {chips.length > 0 && open && (
          <div className="studio-chips" role="list">
            {chips.map((s) => (
              <button key={s} type="button" role="listitem" className="studio-chip" onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          className="studio-compose"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          {bar && !open && started && (
            <button type="button" className="chatbar-reopen" onClick={() => setOpen(true)}>{(() => { const n = turns.filter((t) => t.role === "assistant").length; return `${n} ${n === 1 ? "reply" : "replies"}`; })()}</button>
          )}
          <textarea
            onFocus={() => setOpen(true)}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder={placeholder}
            aria-label="Message the studio"
          />
          <button type="submit" className="studio-send" disabled={busy || !input.trim()} aria-label="Send">
            <ArrowUp size={18} strokeWidth={2.25} aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
}

type CardProps = { card: Card; state: CardState; jobId: string; status: JobStatus; currency: string; ndaMissing: string[]; onSettle: (s: CardState) => void };

function StudioCard(props: CardProps) {
  const { card } = props;
  switch (card.name) {
    case "add_date":
      return <DateCard {...props} input={card.input} />;
    case "add_cost_line":
      return <CostCard {...props} input={card.input} />;
    case "move_stage":
      return <StageCard {...props} input={card.input} />;
    case "draft_message":
      return <DraftCard {...props} input={card.input} />;
    case "show_facts":
      return <FactsCard input={card.input} />;
    case "add_person":
      return <PersonCard {...props} input={card.input} />;
    case "add_freelancer":
      return <FreelancerCard {...props} input={card.input} />;
    case "add_vendor":
      return <VendorCard {...props} input={card.input} />;
    default:
      return null;
  }
}

function Shell({
  kind,
  state,
  why,
  children,
  action,
  onSkip,
  error,
  pending,
}: {
  kind: string;
  state: CardState;
  why?: string;
  children: React.ReactNode;
  action: string;
  onSkip: () => void;
  error?: string;
  pending: boolean;
}) {
  return (
    <div className={`scard is-${state}`}>
      <div className="scard-top">
        <span className="notation">{kind}</span>
        {state === "done" && <span className="scard-done notation"><Check size={12} strokeWidth={2.5} aria-hidden="true" /> Done</span>}
        {state === "skipped" && <span className="notation faint">Skipped</span>}
      </div>
      <fieldset disabled={state !== "open" || pending} className="scard-body">{children}</fieldset>
      {why && <p className="scard-why">{why}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      {state === "open" && (
        <div className="scard-actions">
          <button type="submit" className="primary" disabled={pending}>
            {pending ? "Saving…" : action}
          </button>
          <button type="button" className="quiet" onClick={onSkip} disabled={pending}>Not now</button>
        </div>
      )}
    </div>
  );
}

function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  async function run(fn: () => Promise<{ error?: string } | void>, onDone: () => void) {
    setPending(true);
    setError(undefined);
    try {
      const r = await fn();
      if (r && "error" in r && r.error) setError(r.error);
      else onDone();
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setPending(false);
    }
  }
  return { pending, error, run };
}

function DateCard({ input, state, jobId, onSettle }: CardProps & { input: CardInput<"add_date"> }) {
  const [v, setV] = useState({
    kind: input.kind,
    title: input.title,
    date: input.date,
    end_date: input.end_date ?? "",
    start_time: input.start_time ?? "",
    end_time: input.end_time ?? "",
  });
  const { pending, error, run } = useAction();
  const d = new Date(`${v.date}T12:00:00`);
  const valid = !Number.isNaN(d.getTime());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("job_id", jobId);
        fd.set("kind", v.kind);
        fd.set("title", v.title);
        fd.set("date", v.date);
        if (v.end_date) fd.set("end_date", v.end_date);
        if (v.start_time) {
          fd.set("start_time", v.start_time);
          if (v.end_time) fd.set("end_time", v.end_time);
        } else fd.set("all_day", "on");
        if (input.location) fd.set("location", input.location);
        if (input.why) fd.set("notes", input.why);
        run(() => saveTiming({}, fd), () => onSettle("done"));
      }}
    >
      <Shell kind="Add a date" state={state} why={input.why} action="Add to timings" onSkip={() => onSettle("skipped")} error={error} pending={pending}>
        <div className="scard-date">
          <div className="date-block" aria-hidden="true">
            <span className="notation">{valid ? d.toLocaleDateString("en-GB", { month: "short" }) : "–"}</span>
            <strong>{valid ? d.getDate() : "?"}</strong>
            <span className="notation faint">{valid ? d.toLocaleDateString("en-GB", { weekday: "short" }) : ""}</span>
          </div>
          <div className="scard-fields">
            <input aria-label="Title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={160} />
            <div className="scard-row">
              <select aria-label="Kind" value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as typeof v.kind })}>
                {TIMING_KINDS.map((k) => <option key={k} value={k}>{TIMING_KIND_LABELS[k]}</option>)}
              </select>
              <input aria-label="Date" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} />
            </div>
            <div className="scard-row">
              <input aria-label="Start time" type="time" value={v.start_time} onChange={(e) => setV({ ...v, start_time: e.target.value })} />
              <input aria-label="End time" type="time" value={v.end_time} onChange={(e) => setV({ ...v, end_time: e.target.value })} />
            </div>
            {v.end_date && (
              <label className="scard-inline">Until <input type="date" value={v.end_date} onChange={(e) => setV({ ...v, end_date: e.target.value })} /></label>
            )}
          </div>
        </div>
      </Shell>
    </form>
  );
}

function CostCard({ input, state, jobId, currency, onSettle }: CardProps & { input: CardInput<"add_cost_line"> }) {
  const [v, setV] = useState({ label: input.label, quantity: String(input.quantity), unit: input.unit, rate: String(input.rate) });
  const { pending, error, run } = useAction();
  const amount = (Number(v.quantity) || 0) * (Number(v.rate) || 0);
  const fmt = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("job_id", jobId);
        fd.set("label", v.label);
        fd.set("kind", input.kind);
        fd.set("unit", v.unit);
        fd.set("quantity", v.quantity);
        fd.set("rate", v.rate);
        fd.set("amount", String(amount));
        fd.set("position", "999");
        run(() => saveAgencyLine(fd), () => onSettle("done"));
      }}
    >
      <Shell kind={AGENCY_KIND_LABELS[input.kind]} state={state} why={input.why} action="Add to bottom line" onSkip={() => onSettle("skipped")} error={error} pending={pending}>
        <input aria-label="Line" value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} maxLength={200} />
        <div className="scard-sum">
          <input aria-label="Quantity" inputMode="decimal" value={v.quantity} onChange={(e) => setV({ ...v, quantity: e.target.value })} />
          <select aria-label="Unit" value={v.unit} onChange={(e) => setV({ ...v, unit: e.target.value as typeof v.unit })}>
            <option value="flat">flat</option>
            <option value="day">days</option>
            <option value="hour">hours</option>
            <option value="item">items</option>
          </select>
          <span aria-hidden="true">×</span>
          <input aria-label="Rate" inputMode="decimal" value={v.rate} onChange={(e) => setV({ ...v, rate: e.target.value })} />
          <strong className="scard-amount money">{fmt(amount)}</strong>
        </div>
      </Shell>
    </form>
  );
}

function StageCard({ input, state, jobId, status, onSettle }: CardProps & { input: CardInput<"move_stage"> }) {
  const { pending, error, run } = useAction();
  const from = STATUSES.indexOf(status);
  const to = STATUSES.indexOf(input.to);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("id", jobId);
        fd.set("status", input.to);
        run(() => setJobStatus(fd), () => onSettle("done"));
      }}
    >
      <Shell kind="Move the job" state={state} why={input.why} action={`Move to ${STATUS_LABELS[input.to]}`} onSkip={() => onSettle("skipped")} error={error} pending={pending}>
        <ol className="scard-track" aria-label={`${STATUS_LABELS[status]} to ${STATUS_LABELS[input.to]}`}>
          {STATUSES.map((s, i) => (
            <li key={s} className={i === to ? "to" : i === from ? "from" : i < Math.max(from, to) ? "past" : undefined}>
              <span />
              <em className="notation">{STATUS_LABELS[s]}</em>
            </li>
          ))}
        </ol>
      </Shell>
    </form>
  );
}

function DraftCard({ input, state, ndaMissing, onSettle }: CardProps & { input: CardInput<"draft_message"> }) {
  const noNda = ndaMissing.find((v) => input.to.toLowerCase().includes(v.toLowerCase()));
  const [body, setBody] = useState(input.body);
  const [copied, setCopied] = useState(false);
  const mailto = `mailto:?subject=${encodeURIComponent(input.subject ?? "")}&body=${encodeURIComponent(body)}`;
  return (
    <div className={`scard is-${state}`}>
      <div className="scard-top">
        <span className="notation">Draft to {input.to}</span>
        {state === "done" && <span className="scard-done notation"><Check size={12} strokeWidth={2.5} aria-hidden="true" /> Taken</span>}
      </div>
      {noNda && <p className="notice error" role="alert">No signed NDA from {noNda} yet. Get it signed before anything about the job goes out.</p>}
      {input.subject && <p className="scard-subject">{input.subject}</p>}
      <textarea className="scard-draft" aria-label="Draft" value={body} onChange={(e) => setBody(e.target.value)} rows={Math.min(10, body.split("\n").length + 1)} />
      <div className="scard-actions">
        <button
          type="button"
          className="primary"
          onClick={async () => {
            await navigator.clipboard?.writeText(input.subject ? `${input.subject}\n\n${body}` : body).catch(() => undefined);
            setCopied(true);
            onSettle("done");
          }}
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />} {copied ? "Copied" : "Copy"}
        </button>
        <a className="button" href={mailto} onClick={() => onSettle("done")}>
          <Mail size={16} aria-hidden="true" /> Open in mail
        </a>
      </div>
    </div>
  );
}

// Key figures as tiles: no confirm, just a glance (and a link where useful).
function FactsCard({ input }: { input: CardInput<"show_facts"> }) {
  return (
    <div className="sfacts">
      {input.title && <p className="notation faint">{input.title}</p>}
      <ul>
        {input.facts.map((f, i) => {
          const body = (
            <>
              <strong>{f.value}</strong>
              <span>{f.label}</span>
            </>
          );
          return (
            <li key={i} className={`sfact tone-${f.tone}`}>
              {f.href ? <Link href={f.href}>{body}</Link> : body}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

function VendorCard({ input, state, jobId, onSettle }: CardProps & { input: CardInput<"add_vendor"> }) {
  const [v, setV] = useState({
    company: input.company,
    content_type: input.content_type as ContentType,
    status: input.status ?? "",
    contact_name: input.contact_name ?? "",
    contact_email: input.contact_email ?? "",
  });
  const [leads, setLeads] = useState(input.leads);
  const { pending, error, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(
          () =>
            upsertVendor(jobId, {
              company: v.company,
              content_type: v.content_type,
              status: v.status || undefined,
              contact_name: v.contact_name || undefined,
              contact_email: v.contact_email || undefined,
              leads: leads.filter((l) => l.name.trim()),
            }),
          () => onSettle("done"),
        );
      }}
    >
      <Shell kind="Vendor" state={state} why={input.why} action="Save vendor" onSkip={() => onSettle("skipped")} error={error} pending={pending}>
        <div className="scard-fields">
          <div className="scard-row">
            <input aria-label="Company" value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} maxLength={120} />
            <select aria-label="For" value={v.content_type} onChange={(e) => setV({ ...v, content_type: e.target.value as ContentType })}>
              {CONTENT_TYPES.map((c) => <option key={c} value={c}>{CONTENT_LABELS[c]}</option>)}
            </select>
          </div>
          <select aria-label="Status" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
            <option value="">Keep the status</option>
            {VENDOR_STATUSES.map((s) => <option key={s} value={s}>{VENDOR_STATUS_LABELS[s]}</option>)}
          </select>
          <div className="scard-row">
            <input aria-label="Contact" placeholder="Contact" value={v.contact_name} onChange={(e) => setV({ ...v, contact_name: e.target.value })} maxLength={120} />
            <input aria-label="Contact email" type="email" placeholder="Email" value={v.contact_email} onChange={(e) => setV({ ...v, contact_email: e.target.value })} maxLength={254} />
          </div>
          {leads.map((l, i) => (
            <div key={i} className="scard-row">
              <input aria-label="Lead role" value={l.role} onChange={(e) => setLeads(leads.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} maxLength={60} />
              <input aria-label="Lead name" value={l.name} onChange={(e) => setLeads(leads.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} maxLength={120} />
            </div>
          ))}
        </div>
      </Shell>
    </form>
  );
}

function PersonCard({ input, state, onSettle }: CardProps & { input: CardInput<"add_person"> }) {
  const [v, setV] = useState({ full_name: input.full_name, email: input.email, title: input.title ?? "", company: input.company ?? "", may: input.may_sign_in });
  const { pending, error, run } = useAction();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("full_name", v.full_name);
        fd.set("email", v.email);
        fd.set("title", v.title);
        fd.set("company", v.company);
        fd.set("phone", "");
        if (v.may) fd.set("may_sign_in", "on");
        run(() => savePerson({}, fd), () => onSettle("done"));
      }}
    >
      <Shell kind="Add to the team" state={state} why={input.why} action="Add person" onSkip={() => onSettle("skipped")} error={error} pending={pending}>
        <div className="scard-person">
          <span className="avatar big" aria-hidden="true">{initials(v.full_name) || <UserPlus size={18} />}</span>
          <div className="scard-fields">
            <input aria-label="Name" value={v.full_name} onChange={(e) => setV({ ...v, full_name: e.target.value })} maxLength={200} />
            <input aria-label="Email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} maxLength={254} />
            <div className="scard-row">
              <input aria-label="Job title" placeholder="Job title" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={120} />
              <input aria-label="Company" placeholder="Company" value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} maxLength={120} />
            </div>
            <label className="scard-inline check">
              <input type="checkbox" checked={v.may} onChange={(e) => setV({ ...v, may: e.target.checked })} /> May sign in
            </label>
          </div>
        </div>
      </Shell>
    </form>
  );
}

function FreelancerCard({ input, state, onSettle }: CardProps & { input: CardInput<"add_freelancer"> }) {
  const [v, setV] = useState({ name: input.name, email: input.email ?? "", buy: String(input.buy_rate), sell: String(input.sell_rate) });
  const { pending, error, run } = useAction();
  const margin = (Number(v.sell) || 0) - (Number(v.buy) || 0);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData();
        fd.set("name", v.name);
        fd.set("email", v.email);
        fd.set("buy_rate", v.buy);
        fd.set("sell_rate", v.sell);
        run(() => addFreelancer({}, fd), () => onSettle("done"));
      }}
    >
      <Shell kind="Add a freelancer" state={state} why={input.why} action="Add freelancer" onSkip={() => onSettle("skipped")} error={error} pending={pending}>
        <div className="scard-person">
          <span className="avatar big" aria-hidden="true">{initials(v.name) || "F"}</span>
          <div className="scard-fields">
            <input aria-label="Name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={200} />
            <input aria-label="Email" type="email" placeholder="Email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} maxLength={254} />
            <div className="scard-rates">
              <label>Buy / day<input inputMode="decimal" value={v.buy} onChange={(e) => setV({ ...v, buy: e.target.value })} /></label>
              <label>Sell / day<input inputMode="decimal" value={v.sell} onChange={(e) => setV({ ...v, sell: e.target.value })} /></label>
              <span className={`scard-margin ${margin > 0 ? "tone-good" : "tone-bad"}`}><strong>{margin.toLocaleString("de-DE")} €</strong><span className="notation">margin / day</span></span>
            </div>
          </div>
        </div>
      </Shell>
    </form>
  );
}
