"use client";

import { useActionState } from "react";
import { addMember, type FormState } from "@/app/jobs/actions";
import { ROLES, ROLE_HINTS, ROLE_LABELS } from "@/lib/domain";

export function AddMemberForm({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addMember, {});
  return (
    <form action={action} className="stack">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 220px" }}>
          Email
          <input name="email" type="email" required placeholder="name@innocean.eu" />
        </label>
        <label style={{ flex: "1 1 160px" }}>
          Role
          <select name="role" defaultValue="account">
            {ROLES.map((r) => (
              <option key={r} value={r} title={ROLE_HINTS[r]}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={pending}>{pending ? "Adding…" : "Add"}</button>
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
