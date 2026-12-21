"use client";

import { useActionState, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { addAgencyCost, deleteAgencyCost, updateAgencyCost } from "@/app/jobs/work-actions";
import { AGENCY_LINE_LABELS, type AgencyLineKind } from "@/lib/revenue";
import type { FormState } from "@/lib/action-helpers";
import { formatMoney, parseAmount } from "@/lib/domain";

type Option = { id: string; vendor: string; total: number; followUps?: number; awarded: boolean; lowest: boolean };
type Cost = { id: string; label: string; amount: number; kind: AgencyLineKind };

// Suggestions for the agency's own costs; a click fills the description.
const PRESETS: [string, AgencyLineKind][] = [
  ["Agency producer", "fee"],
  ["Production markup", "markup"],
  ["Travel to the shoot", "cost"],
  ["Edit suite hours", "cost"],
  ["Casting sessions", "cost"],
  ["Music search", "fee"],
  ["Usage and legal checks", "fee"],
];
const KINDS: AgencyLineKind[] = ["markup", "fee", "cost"];

const round2 = (n: number) => Math.round(n * 100) / 100;

function amountOf(text: string): number {
  const n = parseAmount(text);
  return n == null || Number.isNaN(n) || n < 0 ? 0 : n;
}

// The bottom line, live: pick which bid to count, edit the agency's own
// costs in place, and see the total against the budget as you type.
export function BottomLine({
  jobId,
  currency,
  budget,
  options,
  costs,
  editable,
}: {
  jobId: string;
  currency: string;
  budget: number | null;
  options: Option[];
  costs: Cost[];
  editable: boolean;
}) {
  const fixed = options.find((o) => o.awarded) ?? options.find((o) => o.lowest) ?? options[0];
  const [basisId, setBasisId] = useState<string | undefined>(fixed?.id);
  const basis = options.find((o) => o.id === basisId) ?? fixed;
  const [typed, setTyped] = useState<Record<string, string>>({});
  const money = (n: number | null) => formatMoney(n, currency);

  const amounts = costs.map((c) => (typed[c.id] != null ? amountOf(typed[c.id]) : c.amount));
  const agency = round2(amounts.reduce((a, b) => a + b, 0));
  const production = basis?.total ?? 0;
  const total = round2(production + agency);
  const difference = budget != null ? round2(budget - total) : null;
  const scale = Math.max(total, budget ?? 0) || 1;
  const label = (o: Option) => `${o.vendor}${o.awarded ? " (awarded)" : o.lowest ? " (lowest bid so far)" : ""}`;

  return (
    <div className="stack">
      {options.length > 1 && (
        <fieldset className="basis-picker">
          <legend className="small muted">Count production as</legend>
          <div className="segmented">
            {options.map((o) => (
              <label key={o.id} className={o.id === basis?.id ? "on" : undefined}>
                <input type="radio" name="basis" value={o.id} checked={o.id === basis?.id} onChange={() => setBasisId(o.id)} />
                <span>{label(o)}</span>
                <span className="money small">{money(o.total)}</span>
              </label>
            ))}
          </div>
          {basis && fixed && basis.id !== fixed.id && (
            <p className="faint small" style={{ margin: "6px 0 0" }}>
              A what-if: the client view still counts {fixed.vendor}. Award a bid on its page to change that.
            </p>
          )}
        </fieldset>
      )}

      {(basis || costs.length > 0) ? (
        <div className="bottom-line">
          <div><span>Production · {basis ? label(basis) : "No bid yet"}{basis?.followUps ? <span className="faint"> incl. {money(basis.followUps)} in follow-ups</span> : null}</span><span className="money">{money(production)}</span></div>
          <div><span>Agency own costs</span><span className="money">{money(agency)}</span></div>
          <div className="grand"><span>Total</span><span className="money">{money(total)}</span></div>
          {difference != null && (
            <div>
              <span>Against budget target {money(budget)}</span>
              <span className={`money ${difference >= 0 ? "under" : "over"}`}>
                {difference >= 0 ? `${money(difference)} under` : `${money(-difference)} over`}
              </span>
            </div>
          )}
          {budget != null && (
            <div className="budget-bar" aria-hidden="true">
              <span className="seg production" style={{ width: `${(production / scale) * 100}%` }} />
              <span className="seg agency" style={{ width: `${(agency / scale) * 100}%` }} />
              <span className={`target${difference != null && difference < 0 ? " over" : ""}`} style={{ left: `${(budget / scale) * 100}%` }} />
            </div>
          )}
        </div>
      ) : (
        <p className="muted">Shows up once there is a bid with costs or an agency cost.</p>
      )}

      <div className="stack-sm">
        <h3 className="small" style={{ margin: 0 }}>Agency own costs</h3>
        {costs.length ? (
          <ul className="agency-costs">
            {costs.map((c) => (
              <CostRow
                key={c.id}
                jobId={jobId}
                cost={c}
                editable={editable}
                onAmount={(text) => setTyped((t) => ({ ...t, [c.id]: text }))}
                money={money}
                live={typed[c.id] != null ? amountOf(typed[c.id]) : c.amount}
              />
            ))}
          </ul>
        ) : (
          <p className="faint small">None yet. Add things like agency producer days, travel or edit suite hours.</p>
        )}
      </div>

      {editable && <AddCost jobId={jobId} />}
    </div>
  );
}

function CostRow({
  jobId,
  cost,
  editable,
  onAmount,
  money,
  live,
}: {
  jobId: string;
  cost: Cost;
  editable: boolean;
  onAmount: (text: string) => void;
  money: (n: number) => string;
  live: number;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateAgencyCost, {});
  const form = useRef<HTMLFormElement>(null);
  const saved = useRef({ label: cost.label, amount: String(cost.amount), kind: cost.kind });

  if (!editable) {
    return (
      <li className="agency-cost">
        <span>{cost.label} <span className="faint small">· {AGENCY_LINE_LABELS[cost.kind]}</span></span>
        <span className="money">{money(cost.amount)}</span>
      </li>
    );
  }

  // Saves when you leave a field, only if something changed.
  const saveIfChanged = () => {
    const f = form.current;
    if (!f) return;
    const data = new FormData(f);
    const now = { label: String(data.get("label") ?? ""), amount: String(data.get("amount") ?? ""), kind: String(data.get("kind") ?? "") as AgencyLineKind };
    if (now.label === saved.current.label && now.amount === saved.current.amount && now.kind === saved.current.kind) return;
    saved.current = now;
    f.requestSubmit();
  };

  return (
    <li className="agency-cost">
      <form ref={form} action={action} className="agency-cost-form" onBlur={saveIfChanged}>
        <input type="hidden" name="job_id" value={jobId} />
        <input type="hidden" name="id" value={cost.id} />
        <input name="label" defaultValue={cost.label} maxLength={200} aria-label="What the cost is for" required />
        <select name="kind" defaultValue={cost.kind} aria-label={`${cost.label} counts as`} onChange={saveIfChanged}>
          {KINDS.map((k) => (
            <option key={k} value={k}>{AGENCY_LINE_LABELS[k]}</option>
          ))}
        </select>
        <input
          name="amount"
          defaultValue={String(cost.amount)}
          inputMode="decimal"
          aria-label={`${cost.label} amount, net`}
          onChange={(e) => onAmount(e.target.value)}
          className="money"
          required
        />
        <span className="faint small save-state" aria-live="polite">
          {pending ? "Saving…" : state.error ? "" : state.ok ? `Saved · ${money(live)}` : ""}
        </span>
        <button type="submit" style={{ display: "none" }} tabIndex={-1}>Save</button>
      </form>
      <form action={deleteAgencyCost}>
        <input type="hidden" name="job_id" value={jobId} />
        <input type="hidden" name="id" value={cost.id} />
        <button type="submit" className="quiet danger icon-only" aria-label={`Remove ${cost.label}`}>
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </form>
      {state.error && <p className="notice error small" role="alert">{state.error}</p>}
    </li>
  );
}

function AddCost({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addAgencyCost, {});
  const labelInput = useRef<HTMLInputElement>(null);
  const kindSelect = useRef<HTMLSelectElement>(null);
  const v = (k: string) => (state.error ? state.values?.[k] ?? "" : "");
  return (
    <div className="inset">
      <form id="add-agency-cost" action={action} className="stack-sm">
        <input type="hidden" name="job_id" value={jobId} />
        <div className="chips" role="group" aria-label="Common agency costs">
          {PRESETS.map(([p, k]) => (
            <button
              key={p}
              type="button"
              className="chip"
              onClick={() => {
                if (labelInput.current) {
                  labelInput.current.value = p;
                  labelInput.current.focus();
                }
                if (kindSelect.current) kindSelect.current.value = k;
              }}
            >
              {p}
            </button>
          ))}
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "3 1 240px" }}>
            Agency cost
            <input ref={labelInput} name="label" required maxLength={200} placeholder="e.g. Agency producer travel to the shoot" defaultValue={v("label")} />
          </label>
          <label style={{ flex: "1 1 150px" }}>
            Counts as
            <select ref={kindSelect} name="kind" defaultValue={v("kind") || "fee"}>
              {KINDS.map((k) => (
                <option key={k} value={k}>{AGENCY_LINE_LABELS[k]}</option>
              ))}
            </select>
          </label>
          <label style={{ flex: "1 1 130px" }}>
            Amount, net
            <input name="amount" required inputMode="decimal" placeholder="0" defaultValue={v("amount")} />
          </label>
          <button type="submit" disabled={pending}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            {pending ? "Adding…" : "Add"}
          </button>
        </div>
        {state.error && <p className="notice error" role="alert">{state.error}</p>}
      </form>
    </div>
  );
}
