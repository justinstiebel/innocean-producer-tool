"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { UserPlus } from "lucide-react";
import { addMember, type FormState } from "@/app/jobs/actions";
import { ROLES, ROLE_HINTS, ROLE_LABELS } from "@/lib/domain";

export function AddMemberForm({ jobId }: { jobId: string }) {
  const [state, action] = useActionState<FormState, FormData>(addMember, {});
  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 220px" }}>
          Email
          <input name="email" type="email" required placeholder="name@innocean.eu" />
        </label>
        <label style={{ flex: "1 1 150px" }}>
          Role
          <select name="role" defaultValue="account">
            {ROLES.map((r) => (
              <option key={r} value={r} title={ROLE_HINTS[r]}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </label>
        <AddButton />
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}

function AddButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      <UserPlus size={16} strokeWidth={1.75} aria-hidden="true" />
      {pending ? "Adding…" : "Add"}
    </button>
  );
}
