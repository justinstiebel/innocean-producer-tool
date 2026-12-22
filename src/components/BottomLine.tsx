"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { removeAgencyLine, saveAgencyLine } from "@/app/jobs/work-actions";
import { AGENCY_LINE_LABELS, type AgencyLineKind } from "@/lib/revenue";
import { formatMoney, parseAmount } from "@/lib/domain";

type Option = { id: string; vendor: string; total: number; followUps?: number; awarded: boolean; lowest: boolean };
type Unit = "flat" | "day" | "hour" | "item" | "percent";
type Cost = { id: string; label: string; amount: number; kind: AgencyLineKind; quantity: number; unit: Unit; rate: number | null; bidId?: string | null };

const UNIT_LABELS: Record<Unit, string> = { flat: "Flat", day: "Days", hour: "Hours", item: "Items", percent: "% of production" };
const UNITS = Object.keys(UNIT_LABELS) as Unit[];
const KINDS: AgencyLineKind[] = ["markup", "fee", "cost"];

// Quick starts for the sheet: a click adds the line, ready to fill in.
const PRESETS: { label: string; kind: AgencyLineKind; unit: Unit; quantity: string }[] = [
  { label: "Agency producer", kind: "fee", unit: "day", quantity: "" },
  { label: "Production markup", kind: "markup", unit: "percent", quantity: "10" },
  { label: "Travel to the shoot", kind: "cost", unit: "flat", quantity: "1" },
  { label: "Edit suite", kind: "cost", unit: "hour", quantity: "" },
  { label: "Casting sessions", kind: "cost", unit: "day", quantity: "" },
  { label: "Usage and legal checks", kind: "fee", unit: "flat", quantity: "1" },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

function num(text: string): number | null {
  const n = parseAmount(text);
  return n == null || Number.isNaN(n) || n < 0 ? null : n;
}

type Row = {
  key: string;
  id?: string;
  label: string;
  kind: AgencyLineKind;
  unit: Unit;
  quantity: string;
  rate: string;
  amount: string; // for flat lines without a rate (older lines)
  bidId: string; // "" = counts for every bid; else one vendor's own line (their buyouts)
  state: "saved" | "dirty" | "saving" | "error";
  error?: string;
};

const rowFrom = (c: Cost): Row => ({
  key: c.id,
  id: c.id,
  label: c.label,
  kind: c.kind,
  unit: c.unit,
  quantity: String(c.quantity),
  rate: c.rate == null ? "" : String(c.rate),
  amount: String(c.amount),
  bidId: c.bidId ?? "",
  state: "saved",
});

function lineTotal(r: Row, production: number): number {
  const q = num(r.quantity) ?? (r.unit === "flat" ? 1 : 0);
  if (r.unit === "percent") return round2((production * q) / 100);
  const rate = num(r.rate);
  if (rate == null) return num(r.amount) ?? 0;
  return round2(q * rate);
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
  const [rows, setRows] = useState<Row[]>(() => costs.map(rowFrom));
  const money = (n: number | null) => formatMoney(n, currency);

  const production = basis?.total ?? 0;
  const counts = (r: Row) => !r.bidId || r.bidId === basis?.id;
  const agency = round2(rows.filter(counts).reduce((a, r) => a + lineTotal(r, production), 0));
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
          <div><span>Agency lines</span><span className="money">{money(agency)}</span></div>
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

      <CostSheet jobId={jobId} rows={rows} setRows={setRows} production={production} money={money} editable={editable} options={options} counts={counts} basisName={basis?.vendor} />
    </div>
  );
}

function CostSheet({
  jobId,
  rows,
  setRows,
  production,
  money,
  editable,
  options,
  counts,
  basisName,
}: {
  jobId: string;
  rows: Row[];
  setRows: React.Dispatch<React.SetStateAction<Row[]>>;
  production: number;
  money: (n: number | null) => string;
  editable: boolean;
  options: Option[];
  counts: (r: Row) => boolean;
  basisName?: string;
}) {
  const vendorName = (id: string) => (id ? options.find((o) => o.id === id)?.vendor ?? "Another bid" : "Every bid");
  const perVendor = rows.some((r) => r.bidId);
  const latest = useRef(rows);
  useEffect(() => {
    latest.current = rows;
  }, [rows]);
  const focusNew = useRef<string | null>(null);

  const patch = (key: string, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...p } : r)));

  const save = async (key: string) => {
    const r = latest.current.find((x) => x.key === key);
    if (!r || r.state === "saved" || r.state === "saving") return;
    if (!r.label.trim()) {
      if (!r.id) return; // a blank new line waits until it has a name
      patch(key, { state: "error", error: "Say what the line is for." });
      return;
    }
    patch(key, { state: "saving", error: undefined });
    const fd = new FormData();
    fd.set("job_id", jobId);
    if (r.id) fd.set("id", r.id);
    fd.set("label", r.label);
    fd.set("kind", r.kind);
    fd.set("unit", r.unit);
    fd.set("quantity", r.quantity || "1");
    fd.set("rate", r.unit === "percent" ? "" : r.rate);
    fd.set("amount", String(lineTotal(r, production)));
    fd.set("position", String(latest.current.findIndex((x) => x.key === key)));
    fd.set("bid_id", r.bidId);
    const res = await saveAgencyLine(fd);
    const now = latest.current.find((x) => x.key === key);
    if (res.error) patch(key, { state: "error", error: res.error });
    // If it was edited again while saving, keep it dirty so it saves again.
    else patch(key, { id: res.id, state: now && now.state === "dirty" ? "dirty" : "saved" });
  };

  const remove = async (r: Row) => {
    if (!r.id) {
      setRows((rs) => rs.filter((x) => x.key !== r.key));
      return;
    }
    patch(r.key, { state: "saving" });
    const fd = new FormData();
    fd.set("job_id", jobId);
    fd.set("id", r.id);
    const res = await removeAgencyLine(fd);
    if (res.error) patch(r.key, { state: "error", error: res.error });
    else setRows((rs) => rs.filter((x) => x.key !== r.key));
  };

  const add = (p?: (typeof PRESETS)[number]) => {
    const key = `new-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    focusNew.current = key;
    setRows((rs) => [
      ...rs,
      { key, label: p?.label ?? "", kind: p?.kind ?? "fee", unit: p?.unit ?? "flat", quantity: p?.quantity ?? "1", rate: "", amount: "", bidId: "", state: "dirty" },
    ]);
  };

  useEffect(() => {
    if (!focusNew.current) return;
    const key = focusNew.current;
    focusNew.current = null;
    const row = document.querySelector<HTMLTableRowElement>(`tr[data-row="${key}"]`);
    const target = row?.querySelector<HTMLInputElement>(rows.find((r) => r.key === key)?.label ? 'input[name="quantity"], input[name="rate"]' : 'input[name="label"]');
    target?.focus();
  });

  const byKind = (k: AgencyLineKind) => round2(rows.filter((r) => r.kind === k && counts(r)).reduce((a, r) => a + lineTotal(r, production), 0));
  const total = round2(rows.filter(counts).reduce((a, r) => a + lineTotal(r, production), 0));
  const forCol = options.length > 1 || perVendor;
  const cols = 6 + (forCol ? 1 : 0) + (editable ? 1 : 0);

  return (
    <div className="stack-sm" id="agency-sheet">
      <div className="spread">
        <h3 className="small" style={{ margin: 0 }}>Agency lines</h3>
        {editable && <span className="faint small">Saves as you go. Enter moves down, Tab moves across.</span>}
      </div>
      <div className="table-wrap">
        <table className="sheet">
          <thead>
            <tr>
              <th className="col-item">Item</th>
              <th className="col-kind">Counts as</th>
              {forCol && <th className="col-for">For</th>}
              <th className="col-qty">Qty</th>
              <th className="col-unit">Unit</th>
              <th className="col-rate">Rate</th>
              <th className="col-amount">Amount</th>
              {editable && <th className="col-act" aria-label="Actions" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={cols} className="faint small sheet-empty">No agency lines yet. Add agency producer days, markup, travel or edit suite hours.</td>
              </tr>
            )}
            {rows.map((r, i) => {
              const amount = lineTotal(r, production);
              if (!editable) {
                return (
                  <tr key={r.key} className={counts(r) ? undefined : "faint"}>
                    <td>{r.label}</td>
                    <td className="faint">{AGENCY_LINE_LABELS[r.kind]}</td>
                    {forCol && <td className="faint">{vendorName(r.bidId)}</td>}
                    <td className="num">{r.unit === "flat" ? "" : r.quantity}</td>
                    <td className="faint">{r.unit === "flat" ? "" : UNIT_LABELS[r.unit]}</td>
                    <td className="num">{r.unit === "percent" || !r.rate ? "" : money(num(r.rate))}</td>
                    <td className="num strong">{money(amount)}</td>
                  </tr>
                );
              }
              const onKey = (e: React.KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                const name = (e.target as HTMLInputElement).name;
                const next = document.querySelector<HTMLInputElement>(`tr[data-row="${rows[i + 1]?.key}"] [name="${name}"]`);
                if (next) next.focus();
                else {
                  (e.target as HTMLElement).blur();
                  add();
                }
              };
              const set = (p: Partial<Row>) => patch(r.key, { ...p, state: "dirty" });
              return (
                <tr
                  key={r.key}
                  data-row={r.key}
                  className={`sheet-row ${r.state}${counts(r) ? "" : " not-counted"}`}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) void save(r.key);
                  }}
                >
                  <td>
                    <input name="label" value={r.label} onChange={(e) => set({ label: e.target.value })} onKeyDown={onKey} maxLength={200} placeholder="What is it?" aria-label={`Line ${i + 1}: item`} />
                  </td>
                  <td>
                    <select name="kind" value={r.kind} onChange={(e) => set({ kind: e.target.value as AgencyLineKind })} onKeyDown={onKey} aria-label={`${r.label || `Line ${i + 1}`}: counts as`}>
                      {KINDS.map((k) => <option key={k} value={k}>{AGENCY_LINE_LABELS[k]}</option>)}
                    </select>
                  </td>
                  {forCol && (
                    <td>
                      <select name="bid_id" value={r.bidId} onChange={(e) => set({ bidId: e.target.value })} onKeyDown={onKey} aria-label={`${r.label || `Line ${i + 1}`}: for which bid`}>
                        <option value="">Every bid</option>
                        {options.map((o) => <option key={o.id} value={o.id}>{o.vendor}</option>)}
                      </select>
                    </td>
                  )}
                  <td>
                    <input name="quantity" className="num" inputMode="decimal" value={r.unit === "flat" && r.quantity === "1" ? "" : r.quantity} placeholder={r.unit === "flat" ? "1" : r.unit === "percent" ? "%" : "0"} onChange={(e) => set({ quantity: e.target.value })} onKeyDown={onKey} aria-label={`${r.label || `Line ${i + 1}`}: quantity`} />
                  </td>
                  <td>
                    <select name="unit" value={r.unit} onChange={(e) => set({ unit: e.target.value as Unit })} onKeyDown={onKey} aria-label={`${r.label || `Line ${i + 1}`}: unit`}>
                      {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
                    </select>
                  </td>
                  <td>
                    {r.unit === "percent" ? (
                      <span className="faint small">of {money(production)}</span>
                    ) : (
                      <input name="rate" className="num" inputMode="decimal" value={r.rate} placeholder={r.unit === "flat" && !r.rate && r.amount ? r.amount : "0"} onChange={(e) => set({ rate: e.target.value })} onKeyDown={onKey} aria-label={`${r.label || `Line ${i + 1}`}: rate`} />
                    )}
                  </td>
                  <td className="num strong">
                    {money(amount)}
                    <span className="sheet-state small" aria-live="polite">{r.state === "saving" ? "Saving…" : r.state === "error" ? r.error : r.state === "dirty" ? "" : ""}</span>
                  </td>
                  <td>
                    <button type="button" className="quiet danger icon-only" onClick={() => void remove(r)} aria-label={`Remove ${r.label || `line ${i + 1}`}`}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={forCol ? 6 : 5}>
                <span className="faint small">
                  {perVendor && basisName ? `Counted for ${basisName}: ` : ""}Markup {money(byKind("markup"))} · Fees {money(byKind("fee"))} · Pass-through {money(byKind("cost"))}
                </span>
              </td>
              <td className="num strong">{money(total)}</td>
              {editable && <td />}
            </tr>
          </tfoot>
        </table>
      </div>
      {editable && (
        <div className="row sheet-add">
          <button type="button" onClick={() => add()}>
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" /> Add a line
          </button>
          <div className="chips" role="group" aria-label="Quick add">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" className="chip" onClick={() => add(p)}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
