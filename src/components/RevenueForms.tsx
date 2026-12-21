"use client";

import { useActionState } from "react";
import { Plus } from "lucide-react";
import { addBooking, addFreelancer, setDaysWorked } from "@/app/overview/revenue-actions";
import type { FormState } from "@/lib/action-helpers";

export function AddFreelancerForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addFreelancer, {});
  const v = (k: string) => (state.error ? state.values?.[k] ?? "" : "");
  return (
    <form id="add-freelancer" action={action} className="stack-sm" key={state.ok ?? "form"}>
      <div className="form-grid">
        <label className="span-4">
          Name
          <input name="name" required maxLength={200} defaultValue={v("name")} placeholder="e.g. Jana Weber" />
        </label>
        <label className="span-4">
          Email <span className="faint">(optional)</span>
          <input name="email" type="email" maxLength={320} defaultValue={v("email")} />
        </label>
        <label className="span-2">
          Buy rate / day
          <input name="buy_rate" required inputMode="decimal" defaultValue={v("buy_rate")} placeholder="700" />
        </label>
        <label className="span-2">
          Sell rate / day
          <input name="sell_rate" required inputMode="decimal" defaultValue={v("sell_rate")} placeholder="850" />
        </label>
      </div>
      <div className="row">
        <button type="submit" disabled={pending}>
          <Plus size={16} aria-hidden="true" /> {pending ? "Adding…" : "Add freelancer"}
        </button>
        {state.error && <p className="notice error small" role="alert">{state.error}</p>}
        {state.ok && <p className="notice ok small" role="status">{state.ok}</p>}
      </div>
    </form>
  );
}

export function AddBookingForm({ freelancers, jobs }: { freelancers: { id: string; name: string; buy: number; sell: number }[]; jobs: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addBooking, {});
  const v = (k: string) => (state.error ? state.values?.[k] ?? "" : "");
  return (
    <form id="add-booking" action={action} className="stack-sm" key={state.ok ?? "form"}>
      <div className="form-grid">
        <label className="span-4">
          Freelancer
          <select name="freelancer_id" required defaultValue={v("freelancer_id")}>
            <option value="">Choose…</option>
            {freelancers.map((f) => (
              <option key={f.id} value={f.id}>{f.name} ({f.buy} / {f.sell})</option>
            ))}
          </select>
        </label>
        <label className="span-4">
          Job
          <select name="job_id" required defaultValue={v("job_id")}>
            <option value="">Choose…</option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>{j.label}</option>
            ))}
          </select>
        </label>
        <label className="span-2">
          Days sold
          <input name="days_sold" required inputMode="decimal" defaultValue={v("days_sold")} placeholder="10" />
        </label>
        <label className="span-2">
          From
          <input name="starts_on" type="date" defaultValue={v("starts_on")} />
        </label>
        <label className="span-2">
          To
          <input name="ends_on" type="date" defaultValue={v("ends_on")} />
        </label>
        <label className="span-2">
          Buy rate <span className="faint">(if different)</span>
          <input name="buy_rate" inputMode="decimal" defaultValue={v("buy_rate")} />
        </label>
        <label className="span-2">
          Sell rate <span className="faint">(if different)</span>
          <input name="sell_rate" inputMode="decimal" defaultValue={v("sell_rate")} />
        </label>
      </div>
      <div className="row">
        <button type="submit" disabled={pending || !freelancers.length}>
          <Plus size={16} aria-hidden="true" /> {pending ? "Booking…" : "Book on the job"}
        </button>
        {state.error && <p className="notice error small" role="alert">{state.error}</p>}
        {state.ok && <p className="notice ok small" role="status">{state.ok}</p>}
      </div>
    </form>
  );
}

export function DaysWorkedForm({ id, value, label }: { id: string; value: number | null; label: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(setDaysWorked, {});
  return (
    <form action={action} className="days-worked">
      <input type="hidden" name="id" value={id} />
      <input name="days_worked" inputMode="decimal" defaultValue={value ?? ""} aria-label={`Days worked: ${label}`} placeholder="–" />
      <button type="submit" className="quiet" disabled={pending}>{pending ? "…" : "Save"}</button>
      {state.error && <span className="bad-text small" role="alert">{state.error}</span>}
    </form>
  );
}
