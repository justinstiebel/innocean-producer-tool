"use client";

import { useActionState, useState } from "react";
import { saveVendor } from "@/app/jobs/vendor-actions";
import type { FormState } from "@/lib/action-helpers";
import {
  CONTENT_LABELS,
  CONTENT_TYPES,
  LEAD_ROLE,
  LEAD_STATUSES,
  LEAD_STATUS_LABELS,
  VENDOR_STATUSES,
  VENDOR_STATUS_LABELS,
  type ContentType,
  type JobVendorRow,
  type VendorLead,
} from "@/lib/vendors";
import { PrimaryButton } from "./PrimaryButton";

export function VendorForm({ jobId, vendor }: { jobId: string; vendor?: JobVendorRow }) {
  const [state, action] = useActionState<FormState, FormData>(saveVendor, {});
  const v = (k: string, d = "") => state.values?.[k] ?? d;
  const [type, setType] = useState<ContentType>((vendor?.content_type as ContentType) ?? "film");
  const [leads, setLeads] = useState<VendorLead[]>(vendor?.leads?.length ? vendor.leads : []);
  // A new vendor saved: start the next one blank.
  const [seenOk, setSeenOk] = useState(state.ok);
  if (state.ok !== seenOk) {
    setSeenOk(state.ok);
    if (!vendor && state.ok) {
      setLeads([]);
      setType("film");
    }
  }
  const set = (i: number, patch: Partial<VendorLead>) => setLeads((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <form action={action} className="stack-sm" key={vendor ? undefined : state.ok ?? "new"}>
      <input type="hidden" name="job_id" value={jobId} />
      {vendor && <input type="hidden" name="id" value={vendor.id} />}
      <input type="hidden" name="leads" value={JSON.stringify(leads.filter((l) => l.name.trim()))} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 200px" }}>
          Company
          <input name="company" required maxLength={120} placeholder="Production company, studio or agency" defaultValue={v("company", vendor?.company ?? "")} />
        </label>
        <label style={{ flex: "1 1 140px" }}>
          For
          <select name="content_type" value={type} onChange={(e) => setType(e.target.value as ContentType)}>
            {CONTENT_TYPES.map((c) => <option key={c} value={c}>{CONTENT_LABELS[c]}</option>)}
          </select>
        </label>
        <label style={{ flex: "1 1 160px" }}>
          Status
          <select name="status" defaultValue={v("status", vendor?.status ?? "considering")}>
            {VENDOR_STATUSES.map((s) => <option key={s} value={s}>{VENDOR_STATUS_LABELS[s]}</option>)}
          </select>
        </label>
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 160px" }}>
          Contact
          <input name="contact_name" maxLength={120} placeholder="Name" defaultValue={v("contact_name", vendor?.contact_name ?? "")} />
        </label>
        <label style={{ flex: "1 1 200px" }}>
          Email
          <input name="contact_email" type="email" maxLength={254} defaultValue={v("contact_email", vendor?.contact_email ?? "")} />
        </label>
        <label style={{ flex: "1 1 140px" }}>
          Phone
          <input name="contact_phone" maxLength={60} defaultValue={v("contact_phone", vendor?.contact_phone ?? "")} />
        </label>
      </div>
      <div className="stack-sm">
        <span className="small" style={{ fontWeight: 500 }}>Creative leads they put forward</span>
        {leads.map((l, i) => (
          <div key={i} className="lead-edit">
            <input aria-label="Lead name" value={l.name} maxLength={120} placeholder="Name" onChange={(e) => set(i, { name: e.target.value })} />
            <input aria-label="Lead role" value={l.role} maxLength={60} onChange={(e) => set(i, { role: e.target.value })} />
            <select aria-label="Lead status" value={l.status} onChange={(e) => set(i, { status: e.target.value as VendorLead["status"] })}>
              {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>)}
            </select>
            <button type="button" className="quiet" onClick={() => setLeads((ls) => ls.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        <div>
          <button type="button" className="quiet" onClick={() => setLeads((ls) => [...ls, { name: "", role: LEAD_ROLE[type], status: "proposed" }])}>
            Add a {LEAD_ROLE[type].toLowerCase()}
          </button>
        </div>
      </div>
      <label>
        Notes
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={v("notes", vendor?.notes ?? "")} />
      </label>
      <div className="row">
        <PrimaryButton label={vendor ? "Save vendor" : "Add vendor"} win="Noted" pendingLabel="Saving…" />
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
