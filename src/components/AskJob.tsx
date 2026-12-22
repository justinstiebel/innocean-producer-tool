"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUp, MessageSquareText, Sparkles, X } from "lucide-react";

type Turn = { role: "user" | "assistant"; content: string };

const JOB_STARTERS = [
  "What could go wrong in the next two weeks?",
  "Where are the bids furthest apart, and why?",
  "Is the shoot plan safe if it rains?",
  "Draft a note to the production company with our open questions.",
];

const PORTFOLIO_STARTERS = [
  "What needs me this week?",
  "What could slip in six weeks?",
  "Who has room next month?",
  "Any shoot clashes?",
];

// "Ask this job": a panel that answers from the job's own file, streamed.
export function AskJob({ jobId }: { jobId: string }) {
  // On the job's home the studio is the conversation, so no floating button.
  const path = usePathname();
  if (path === `/jobs/${jobId}`) return null;
  return (
    <AskPanel
      endpoint={`/jobs/${jobId}/assistant`}
      label="Ask this job"
      subtitle="Answers from this job’s own file"
      intro="Producer, cost controller and production architect in one. Ask about the briefs, bids, treatments, timing or buyouts, or ask for a draft."
      starters={JOB_STARTERS}
    />
  );
}

// The overview chat: the same conversation, over every job and the team,
// set in the middle of the page rather than behind a button.
export function AskPortfolio() {
  return (
    <AskPanel
      inline
      endpoint="/overview/assistant"
      label="Ask about all jobs"
      subtitle="Answers from every active job and the team’s load"
      intro="Ask what needs you, what could go wrong in the coming weeks, or who has room. Only heads of production and admins can use this."
      starters={PORTFOLIO_STARTERS}
    />
  );
}

// The conversation lives only in this tab.
function AskPanel({ endpoint, label, subtitle, intro, starters, inline = false }: { endpoint: string; label: string; subtitle: string; intro: string; starters: string[]; inline?: boolean }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (inline) return;
    if (open) inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, inline]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns]);

  useEffect(() => () => abortRef.current?.abort(), []);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Turn[] = [...turns, { role: "user", content: q }];
    setTurns([...next, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
        signal: ctrl.signal,
      });
      if (!res.ok || !res.body) {
        const text = (await res.text().catch(() => "")) || "The assistant didn't answer. Try again.";
        setTurns([...next, { role: "assistant", content: text }]);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setTurns([...next, { role: "assistant", content: answer }]);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setTurns([...next, { role: "assistant", content: "The connection dropped. Try again." }]);
    } finally {
      setBusy(false);
    }
  }

  if (inline) {
    return (
      <section id="ask-panel" className="studio inline-ask" aria-label={label}>
        <header className="studio-head">
          <span className="studio-mark" aria-hidden="true"><Sparkles size={14} strokeWidth={2} /></span>
          <div>
            <h2>{label}</h2>
            <p className="notation faint">{subtitle}</p>
          </div>
        </header>
        {turns.length > 0 && (
          <div className="studio-feed" aria-live="polite">
            {turns.map((t, i) =>
              t.role === "user" ? (
                <p key={i} className="studio-you">{t.content}</p>
              ) : (
                <div key={i} className="studio-ai">
                  <p className="studio-text ask-turn assistant">{t.content || <span className="typing" aria-label="Writing"><i /><i /><i /></span>}</p>
                </div>
              ),
            )}
          </div>
        )}
        <div className="studio-dock">
          {!busy && (
            <div className="studio-chips" role="list">
              {starters.map((s) => (
                <button key={s} type="button" role="listitem" className="studio-chip" onClick={() => ask(s)}>{s}</button>
              ))}
            </div>
          )}
          <form
            className="studio-compose"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              rows={1}
              maxLength={4000}
              placeholder="Ask about any job or anyone…"
              aria-label="Your question"
            />
            <button type="submit" className="studio-send" disabled={busy || !input.trim()} aria-label="Send">
              <ArrowUp size={18} strokeWidth={2.25} aria-hidden="true" />
            </button>
          </form>
        </div>
      </section>
    );
  }

  return (
    <>
      <button type="button" className="ask-fab no-print" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="ask-panel">
        <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
        <span>{label}</span>
      </button>
      {open && <div className="ask-scrim no-print" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside id="ask-panel" className={`ask-panel no-print${open ? " open" : ""}`} aria-label={label} hidden={!open}>
        <header className="ask-head">
          <div>
            <strong>{label}</strong>
            <span className="faint small">{subtitle}</span>
          </div>
          <button type="button" className="quiet icon-only" onClick={() => setOpen(false)} aria-label="Close">
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="ask-list" ref={listRef} aria-live="polite">
          {turns.length === 0 ? (
            <div className="ask-empty">
              <MessageSquareText size={20} aria-hidden="true" />
              <p>{intro}</p>
              <div className="ask-starters">
                {starters.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => ask(s)}>{s}</button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((t, i) => (
              <div key={i} className={`ask-turn ${t.role}`}>
                {t.content || <span className="typing" aria-label="Writing"><i /><i /><i /></span>}
              </div>
            ))
          )}
        </div>
        <form
          className="ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={1}
            maxLength={4000}
            placeholder="Ask a question…"
            aria-label="Your question"
          />
          <button type="submit" className="cta-round" disabled={busy || !input.trim()} aria-label="Send">
            <ArrowUp size={16} strokeWidth={2.25} aria-hidden="true" />
          </button>
        </form>
      </aside>
    </>
  );
}
