"use client";

import { useActionState, useState } from "react";
import { FileSearch } from "lucide-react";
import { saveBudgetLines } from "@/app/jobs/work-actions";
import type { FormState } from "@/lib/action-helpers";
import { formatMoney } from "@/lib/domain";
import { readScopeBudget, type ScopeBudget } from "@/lib/scope-budget";

// Fills a bid from the vendor's budget PDF. Reading changes nothing; the
// producer sees what was found and then takes it over.
export function ReadBudget({ jobId, bidId, href, currency, entered }: { jobId: string; bidId: string; href: string; currency: string; entered: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveBudgetLines, {});
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<ScopeBudget | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function read() {
    setReading(true);
    setMessage(null);
    try {
      const { openPdf, pdfWords } = await import("@/lib/pdf-client");
      const doc = await openPdf(href);
      const budget = readScopeBudget(await pdfWords(doc));
      void doc.loadingTask.destroy();
      if (budget) setFound(budget);
      else setMessage("No SCoPE budget in this PDF. Pick the budget file, or enter the figures by hand.");
    } catch {
      setMessage("This PDF couldn’t be read. Try again, or enter the figures by hand.");
    }
    setReading(false);
  }

  if (state.ok) return <p className="notice ok" role="status">{state.ok}</p>;
  if (!found) {
    return (
      <div className="read-budget">
        <button type="button" className={entered > 0 ? "secondary" : undefined} onClick={read} disabled={reading}>
          <FileSearch size={16} strokeWidth={1.75} aria-hidden="true" /> {reading ? "Reading…" : "Read the lines from the PDF"}
        </button>
        {message && <p className="notice" role="status">{message}</p>}
      </div>
    );
  }
  return (
    <form action={action} className="read-budget found">
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="bid_id" value={bidId} />
      <input
        type="hidden"
        name="budget"
        value={JSON.stringify({ sections: found.sections, markup: found.markup, discount: found.discount, validUntil: found.validUntil })}
      />
      <dl className="wi-tiles">
        <div className="wi-tile"><dt>Total in the PDF</dt><dd><strong>{formatMoney(found.total, currency)}</strong></dd></div>
        <div className="wi-tile"><dt>Lines read</dt><dd><strong>{found.lineCount}</strong>{found.unread.length > 0 && <span>{found.unread.length} {found.unread.length === 1 ? "row" : "rows"} as a sum only</span>}</dd></div>
        {entered > 0 && <div className="wi-tile"><dt>Entered now</dt><dd><strong>{formatMoney(entered, currency)}</strong><span>will be replaced</span></dd></div>}
      </dl>
      <div className="row">
        <button type="submit" disabled={pending}>{pending ? "Saving…" : "Use these lines"}</button>
        <button type="button" className="secondary" onClick={() => setFound(null)}>Cancel</button>
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
    </form>
  );
}
