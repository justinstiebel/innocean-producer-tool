"use client";

import { useActionState, useMemo, useRef, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { createBid, updateBid } from "@/app/jobs/work-actions";
import type { FormState } from "@/lib/action-helpers";
import { BID_STATUSES, BID_STATUS_LABELS, COST_CATEGORIES, COST_CATEGORY_LABELS, ON_TOP } from "@/lib/costs";
import { sheetSection, subOf } from "@/lib/sheet";
import { MAX_FILE_BYTES, formatBytes, formatMoney, parseAmount } from "@/lib/domain";
import { uploadJobFile } from "@/lib/upload-client";
import type { BidLineStatus, BidLineUnit, BidRow, BidSubLine, CostCategory } from "@/lib/database.types";
import { PrimaryButton } from "./PrimaryButton";

type FileOption = { id: string; name: string };

const BID_FILE_TYPES = ".pdf,.xlsx,.xls,.csv,.doc,.docx";

// Uploads the chosen bid file first, then sends the form with its id.
function useBidUpload(jobId: string, action: (fd: FormData) => void) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setUploadError(null);
    const fd = new FormData(e.currentTarget);
    fd.delete("bid_file");
    const file = fileInput.current?.files?.[0];
    if (file) {
      if (file.size > MAX_FILE_BYTES) return setUploadError(`${file.name} is over ${formatBytes(MAX_FILE_BYTES)}.`);
      setUploading(true);
      const result = await uploadJobFile(jobId, "bid", file);
      setUploading(false);
      if ("error" in result) return setUploadError(result.error);
      fd.set("file_id", result.id);
      if (fileInput.current) fileInput.current.value = "";
    }
    startTransition(() => action(fd));
  }
  return { submit, uploading, uploadError, fileInput };
}

// Main bid, or a follow-up that adds to one (extra shoot day, more usage).
function KindFields({ mainBids, kind, follows }: { mainBids: FileOption[]; kind: string; follows: string }) {
  const [current, setCurrent] = useState(kind);
  if (!mainBids.length) return <input type="hidden" name="kind" value="main" />;
  return (
    <>
      <label style={{ flex: "1 1 150px" }}>
        Type
        <select name="kind" value={current} onChange={(e) => setCurrent(e.target.value)}>
          <option value="main">Main bid</option>
          <option value="follow_up">Follow-up bid</option>
        </select>
      </label>
      {current === "follow_up" && (
        <label style={{ flex: "2 1 200px" }}>
          Follows up
          <select name="follows_bid_id" defaultValue={follows || mainBids[0]?.id} required>
            {mainBids.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
      )}
    </>
  );
}

function Messages({ state }: { state: FormState }) {
  return (
    <>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </>
  );
}

export function NewBidForm({ jobId, currency, mainBids = [] }: { jobId: string; currency: string; mainBids?: FileOption[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createBid, {});
  const { submit, uploading, uploadError, fileInput } = useBidUpload(jobId, action);
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  return (
    <form onSubmit={submit} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="currency" value={currency} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 200px" }}>
          Production company
          <input name="vendor" required maxLength={120} placeholder="e.g. North Films" defaultValue={v("vendor")} />
        </label>
        <label style={{ flex: "2 1 180px" }}>
          Director
          <input name="director" maxLength={120} defaultValue={v("director")} />
        </label>
        <label style={{ flex: "2 1 180px" }}>
          Executive producer
          <input name="executive_producer" maxLength={120} defaultValue={v("executive_producer")} />
        </label>
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <KindFields mainBids={mainBids} kind={v("kind", "main")} follows={v("follows_bid_id")} />
        <label style={{ flex: "1 1 150px" }}>
          Received
          <input name="received_on" type="date" defaultValue={v("received_on")} />
        </label>
        <label style={{ flex: "2 1 240px" }}>
          Bid file (optional)
          <input ref={fileInput} name="bid_file" type="file" accept={BID_FILE_TYPES} />
        </label>
        <button type="submit" disabled={uploading || pending}>
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          {uploading ? "Uploading…" : pending ? "Adding…" : "Add bid"}
        </button>
      </div>
      {uploadError && <p className="notice error" role="alert">{uploadError}</p>}
      <Messages state={state} />
    </form>
  );
}

type Line = { amount: number; note: string | null; unit?: BidLineUnit; quantity?: number | null; line_status?: BidLineStatus; detail?: BidSubLine[] | null };
type DraftSub = { label: string; qty: string; rate: string; sub?: string; code?: string };
const subAmount = (d: DraftSub) => {
  const q = parseAmount(d.qty || "1");
  const r = parseAmount(d.rate);
  return q == null || r == null || Number.isNaN(q) || Number.isNaN(r) ? 0 : q * r;
};
const filled = (rows: DraftSub[] | undefined) => (rows ?? []).filter((d) => d.label.trim());

const UNIT_OPTIONS: { value: BidLineUnit; label: string }[] = [
  { value: "flat", label: "flat" },
  { value: "day", label: "days" },
  { value: "week", label: "weeks" },
  { value: "hour", label: "hours" },
  { value: "item", label: "items" },
];

export function BidEditForm({
  bid,
  lines,
  files,
  readOnly,
  mainBids = [],
}: {
  mainBids?: FileOption[];
  bid: BidRow;
  lines: Partial<Record<CostCategory, Line>>;
  files: FileOption[];
  readOnly: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(updateBid, {});
  const { submit, uploading, uploadError, fileInput } = useBidUpload(bid.job_id, action);
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  const initial = useMemo(() => {
    const out: Record<string, string> = {};
    for (const c of COST_CATEGORIES) out[c] = lines[c] != null ? String(lines[c]!.amount) : "";
    return out;
  }, [lines]);
  const [amounts, setAmounts] = useState<Record<string, string>>(initial);
  // Detail lines inside a section, as SCoPE budgets list them. When a section has
  // any, its amount is their sum.
  const [subs, setSubs] = useState<Partial<Record<CostCategory, DraftSub[]>>>(() => {
    const out: Partial<Record<CostCategory, DraftSub[]>> = {};
    for (const c of COST_CATEGORIES) {
      const d = lines[c]?.detail;
      if (d?.length) out[c] = d.map((x) => ({ label: x.label, qty: String(x.qty), rate: String(x.rate), sub: x.sub ?? subOf(c, x) ?? undefined, code: x.code }));
    }
    return out;
  });
  const setSub = (c: CostCategory, i: number, patch: Partial<DraftSub>) =>
    setSubs((s) => ({ ...s, [c]: (s[c] ?? []).map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  const addSub = (c: CostCategory) => setSubs((s) => ({ ...s, [c]: [...(s[c] ?? []), { label: "", qty: "1", rate: "", sub: sheetSection(c)?.subs[0]?.key }] }));
  const dropSub = (c: CostCategory, i: number) => setSubs((s) => ({ ...s, [c]: (s[c] ?? []).filter((_, j) => j !== i) }));
  const subSum = (c: CostCategory) => Math.round(filled(subs[c]).reduce((a, d) => a + subAmount(d), 0) * 100) / 100;
  const value = (c: CostCategory) => {
    if (filled(subs[c]).length) return subSum(c);
    const n = parseAmount(amounts[c] ?? "");
    return n == null || Number.isNaN(n) ? 0 : n;
  };
  const direct = COST_CATEGORIES.filter((c) => !ON_TOP.includes(c)).reduce((a, c) => a + value(c), 0);
  const total = COST_CATEGORIES.reduce((a, c) => a + value(c), 0) - Number(bid.discount_net ?? 0);

  return (
    <form onSubmit={submit} className="stack">
      <input type="hidden" name="job_id" value={bid.job_id} />
      <input type="hidden" name="bid_id" value={bid.id} />
      <fieldset disabled={readOnly} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "2 1 200px" }}>
            Production company
            <input name="vendor" required maxLength={120} defaultValue={v("vendor", bid.vendor)} />
          </label>
          <label style={{ flex: "2 1 180px" }}>
            Director
            <input name="director" maxLength={120} defaultValue={v("director", bid.director ?? "")} />
          </label>
          <label style={{ flex: "2 1 180px" }}>
            Executive producer
            <input name="executive_producer" maxLength={120} defaultValue={v("executive_producer", bid.executive_producer ?? "")} />
          </label>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "1 1 150px" }}>
            Status
            <select name="status" defaultValue={v("status", bid.status)}>
              {BID_STATUSES.map((s) => (
                <option key={s} value={s}>{BID_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </label>
          <label style={{ flex: "1 1 150px" }}>
            Received
            <input name="received_on" type="date" defaultValue={v("received_on", bid.received_on ?? "")} />
          </label>
          <KindFields mainBids={mainBids} kind={v("kind", bid.kind)} follows={v("follows_bid_id", bid.follows_bid_id ?? "")} />
          <label style={{ flex: "0 1 110px" }}>
            Currency
            <input name="currency" maxLength={3} defaultValue={v("currency", bid.currency)} />
          </label>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "2 1 160px" }}>
            Shoot city
            <input name="shoot_city" maxLength={60} placeholder="e.g. Barcelona" defaultValue={v("shoot_city", bid.shoot_city ?? "")} />
          </label>
          <label style={{ flex: "2 1 160px" }}>
            Shoot country
            <input name="shoot_country" maxLength={60} placeholder="e.g. Spain" defaultValue={v("shoot_country", bid.shoot_country ?? "")} />
          </label>
          <label style={{ flex: "1 1 120px" }}>
            Shoot days
            <input name="shoot_days" inputMode="decimal" placeholder="0" defaultValue={v("shoot_days", bid.shoot_days != null ? String(bid.shoot_days) : "")} />
          </label>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label style={{ flex: "2 1 160px" }}>
            DOP
            <input name="dop" maxLength={120} placeholder="TBD" defaultValue={v("dop", bid.dop ?? "")} />
          </label>
          <label style={{ flex: "2 1 160px" }}>
            Shoot dates
            <input name="shoot_dates" maxLength={80} placeholder="e.g. 11 to 14 Feb" defaultValue={v("shoot_dates", bid.shoot_dates ?? "")} />
          </label>
          <label style={{ flex: "1 1 120px" }}>
            Format
            <input name="shoot_format" maxLength={80} placeholder="e.g. Digital / 4K" defaultValue={v("shoot_format", bid.shoot_format ?? "")} />
          </label>
        </div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          {!readOnly && (
            <label style={{ flex: "2 1 240px" }}>
              {files.length ? "Upload a new bid file" : "Bid file"}
              <input ref={fileInput} name="bid_file" type="file" accept={BID_FILE_TYPES} />
            </label>
          )}
          {files.length > 0 && (
            <label style={{ flex: "2 1 220px" }}>
              {readOnly ? "Bid file" : "Or pick an uploaded one"}
              <select name="file_id" defaultValue={v("file_id", bid.file_id ?? "")}>
                <option value="">None</option>
                {files.map((f) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="stack-sm">
          <h3 className="small" style={{ margin: 0 }}>Costs, net</h3>
          <p className="faint small" style={{ margin: 0 }}>
            The line total as quoted. Add how it’s counted (days, items) so later jobs compare like for like.
          </p>
          <div className="cost-grid">
            {COST_CATEGORIES.map((c) => (
              <div key={c} className="cost-block">
              <div className="cost-line">
                <span className="cost-name">
                  <label htmlFor={`line_${c}`} style={{ fontWeight: ON_TOP.includes(c) ? 500 : 400 }}>
                    {sheetSection(c) ? `${sheetSection(c)!.no}. ` : ""}{COST_CATEGORY_LABELS[c]}
                  </label>
                  {!readOnly && !subs[c]?.length && (
                    <button type="button" className="quiet sub-button" onClick={() => addSub(c)} aria-label={`Break down ${COST_CATEGORY_LABELS[c]} into lines`}>
                      Break down
                    </button>
                  )}
                </span>
                <input
                  id={`line_${c}`}
                  name={`line_${c}`}
                  inputMode="decimal"
                  placeholder="0"
                  value={filled(subs[c]).length ? String(subSum(c)) : amounts[c] ?? ""}
                  readOnly={filled(subs[c]).length > 0}
                  onChange={(e) => setAmounts((a) => ({ ...a, [c]: e.target.value }))}
                  aria-label={`${COST_CATEGORY_LABELS[c]} amount`}
                />
                <span className="cost-count">
                  <input
                    name={`qty_${c}`}
                    inputMode="decimal"
                    placeholder="×"
                    defaultValue={v(`qty_${c}`, lines[c]?.quantity != null ? String(lines[c]!.quantity) : "")}
                    aria-label={`${COST_CATEGORY_LABELS[c]} how many`}
                  />
                  <select
                    name={`unit_${c}`}
                    defaultValue={v(`unit_${c}`, lines[c]?.line_status && lines[c]!.line_status !== "quoted" ? lines[c]!.line_status! : lines[c]?.unit ?? "flat")}
                    aria-label={`${COST_CATEGORY_LABELS[c]} counted in`}
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u.value} value={u.value}>{u.label}</option>
                    ))}
                    <option value="excluded">excluded</option>
                    <option value="separate">quoted separately</option>
                  </select>
                </span>
                <input
                  className="note"
                  name={`note_${c}`}
                  maxLength={300}
                  placeholder="Note"
                  defaultValue={v(`note_${c}`, lines[c]?.note ?? "")}
                  aria-label={`${COST_CATEGORY_LABELS[c]} note`}
                />
              </div>
              <input type="hidden" name={`detail_${c}`} value={filled(subs[c]).length ? JSON.stringify(filled(subs[c]).map((d) => ({ label: d.label.trim(), qty: parseAmount(d.qty || "1") ?? 0, rate: parseAmount(d.rate) ?? 0, ...(d.sub ? { sub: d.sub } : {}), ...(d.code ? { code: d.code } : {}) }))) : ""} />
              {Boolean(subs[c]?.length) && (
                <details className="sub-fold" open={subs[c]!.length <= 12}>
                <summary>{subs[c]!.length} {subs[c]!.length === 1 ? "line" : "lines"}</summary>
                <div className="sub-lines" aria-label={`${COST_CATEGORY_LABELS[c]} lines`}>
                  {subs[c]!.map((d, i) => (
                    <div key={i} className={`sub-line${sheetSection(c)?.subs.length ? " lettered" : ""}`}>
                      {Boolean(sheetSection(c)?.subs.length) && (
                        <select value={d.sub ?? ""} disabled={readOnly} onChange={(e) => setSub(c, i, { sub: e.target.value })} aria-label="Row on the bid sheet">
                          {sheetSection(c)!.subs.map((r) => <option key={r.key} value={r.key}>{r.key}) {r.label}</option>)}
                        </select>
                      )}
                      <input value={d.label} maxLength={120} placeholder="e.g. Director" readOnly={readOnly} onChange={(e) => setSub(c, i, { label: e.target.value })} aria-label="Line" />
                      <input value={d.qty} inputMode="decimal" placeholder="1" readOnly={readOnly} onChange={(e) => setSub(c, i, { qty: e.target.value })} aria-label="How many" />
                      <input value={d.rate} inputMode="decimal" placeholder="Rate" readOnly={readOnly} onChange={(e) => setSub(c, i, { rate: e.target.value })} aria-label="Rate" />
                      <span className="money small">{formatMoney(Math.round(subAmount(d) * 100) / 100, bid.currency)}</span>
                      {!readOnly && (
                        <button type="button" className="quiet sub-button" onClick={() => dropSub(c, i)} aria-label="Remove line">Remove</button>
                      )}
                    </div>
                  ))}
                  {!readOnly && (
                    <button type="button" className="quiet sub-button" onClick={() => addSub(c)}>Add a line</button>
                  )}
                </div>
                </details>
              )}
              </div>
            ))}
            <div className="cost-line total">
              <span>Direct costs</span>
              <span className="money">{formatMoney(Math.round(direct * 100) / 100, bid.currency)}</span>
              <span />
              <span />
            </div>
            <div className="cost-line total" style={{ borderTop: 0, paddingTop: 0 }}>
              <span>{bid.discount_net ? "Total after discount" : "Total with fee and contingency"}</span>
              <span className="money">{formatMoney(Math.round(total * 100) / 100, bid.currency)}</span>
              <span />
              <span />
            </div>
          </div>
        </div>

        <details className="bid-terms" open={Boolean(bid.offer_valid_until || bid.discount_net || bid.weather_day_net || bid.payment_terms || bid.exclusions)}>
          <summary>Terms from the bid letter</summary>
          <div className="stack-sm">
            <div className="row" style={{ alignItems: "flex-end" }}>
              <label style={{ flex: "1 1 150px" }}>
                Offer valid until
                <input name="offer_valid_until" type="date" defaultValue={v("offer_valid_until", bid.offer_valid_until ?? "")} />
              </label>
              <label style={{ flex: "1 1 150px" }}>
                Discount, net
                <input name="discount_net" inputMode="decimal" placeholder="0" defaultValue={v("discount_net", bid.discount_net != null ? String(bid.discount_net) : "")} />
              </label>
              <label style={{ flex: "1 1 150px" }}>
                Weather day, net
                <input name="weather_day_net" inputMode="decimal" placeholder="Not quoted" defaultValue={v("weather_day_net", bid.weather_day_net != null ? String(bid.weather_day_net) : "")} />
              </label>
            </div>
            <label>
              2nd year buyouts and usage rights, optional, net
              <input name="second_year_net" inputMode="decimal" placeholder="Not quoted" defaultValue={v("second_year_net", bid.second_year_net != null ? String(bid.second_year_net) : "")} />
            </label>
            <label>
              Payment terms
              <input name="payment_terms" maxLength={1000} placeholder="e.g. 50 % on award, 50 % on delivery" defaultValue={v("payment_terms", bid.payment_terms ?? "")} />
            </label>
            <label>
              Not included
              <textarea name="exclusions" rows={2} maxLength={4000} placeholder="What the bid letter leaves out" defaultValue={v("exclusions", bid.exclusions ?? "")} />
            </label>
          </div>
        </details>

        <label>
          Notes
          <textarea name="notes" rows={3} maxLength={4000} defaultValue={v("notes", bid.notes ?? "")} />
        </label>

        {!readOnly && (
          <div className="row">
            <PrimaryButton label="Save bid" win="Numbers in" pendingLabel={uploading ? "Uploading…" : "Saving…"} pending={uploading || pending} />
          </div>
        )}
      </fieldset>
      {uploadError && <p className="notice error" role="alert">{uploadError}</p>}
      <Messages state={state} />
    </form>
  );
}
