"use client";

import { useActionState } from "react";
import { allowSignIn, savePerson } from "@/app/admin/actions";
import type { FormState } from "@/lib/action-helpers";
import { PrimaryButton } from "./PrimaryButton";

export type PersonDefaults = { id?: string; full_name?: string; title?: string; company?: string; phone?: string };

export function PersonForm({ defaults = {} }: { defaults?: PersonDefaults }) {
  const [state, action] = useActionState<FormState, FormData>(savePerson, {});
  const v = (k: keyof PersonDefaults) => state.values?.[k] ?? defaults[k] ?? "";
  const editing = Boolean(defaults.id);
  return (
    <form action={action} className="stack-sm">
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}
      <div className="row" style={{ alignItems: "flex-end" }}>
        {!editing && (
          <label style={{ flex: "2 1 220px" }}>
            Email
            <input name="email" type="email" required placeholder="name@innocean.eu" defaultValue={state.values?.email ?? ""} />
          </label>
        )}
        <label style={{ flex: "2 1 200px" }}>
          Name
          <input name="full_name" maxLength={200} defaultValue={v("full_name")} />
        </label>
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 180px" }}>
          Job title
          <input name="title" maxLength={120} placeholder="e.g. Executive Producer" defaultValue={v("title")} />
        </label>
        <label style={{ flex: "1 1 180px" }}>
          Company
          <input name="company" maxLength={120} placeholder="e.g. INNOCEAN, or the production company" defaultValue={v("company")} />
        </label>
        <label style={{ flex: "1 1 140px" }}>
          Phone
          <input name="phone" maxLength={40} defaultValue={v("phone")} />
        </label>
      </div>
      {!editing && (
        <label className="check" htmlFor="new-person-sign-in">
          <input id="new-person-sign-in" name="may_sign_in" type="checkbox" />
          Let this address sign in (needed for anyone outside innocean.eu)
        </label>
      )}
      <div className="row">
        <PrimaryButton label={editing ? "Save changes" : "Save person"} win="Saved" pendingLabel="Saving…" />
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}

export function AllowForm() {
  const [state, action] = useActionState<FormState, FormData>(allowSignIn, {});
  return (
    <form action={action} className="stack-sm">
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 240px" }}>
          Email address or domain
          <input name="value" required maxLength={254} placeholder="e.g. freelancer@gmail.com or innocean.de" defaultValue={state.values?.value ?? ""} />
        </label>
        <label style={{ flex: "1 1 180px" }}>
          Note
          <input name="note" maxLength={200} placeholder="e.g. Freelance producer" defaultValue={state.values?.note ?? ""} />
        </label>
        <PrimaryButton label="Allow" win="Let in" pendingLabel="Saving…" />
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
