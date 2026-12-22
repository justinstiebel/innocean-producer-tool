"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Check, Copy, Mail, Sparkles } from "lucide-react";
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

// The job studio: the conversation is where the producer runs the job.
// The assistant answers briefly and proposes cards; a tap confirms each one.
export function Studio({
  jobId,
  status,
  currency,
  starters,
  next,
  ndaMissing = [],
  children,
}: {
  jobId: string;
  status: JobStatus;
  currency: string;
  starters: string[];
  next?: React.ReactNode;
  ndaMissing?: string[];
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const started = turns.length > 0;

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (started) endRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [turns, started]);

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
    const history: Turn[] = [...turns, { role: "user", text: q, cards: [], states: {} }];
    let reply: Turn = { role: "assistant", text: "", cards: [], states: {} };
    setTurns([...history, reply]);
    setInput("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch(`/jobs/${jobId}/studio`, {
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
    <section className="studio" aria-label="Job studio">
      <header className="studio-head">
        <span className="studio-mark" aria-hidden="true"><Sparkles size={14} strokeWidth={2} /></span>
        <div>
          <h2>Studio</h2>
          <p className="notation faint">Producer · cost controller · production architect</p>
        </div>
      </header>

      <div className="studio-feed" aria-live="polite">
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
        <div ref={endRef} />
      </div>

      <div className="studio-dock">
        {!started && next}
        {chips.length > 0 && (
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
          <textarea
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
            placeholder="Tell the job what's happening…"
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
