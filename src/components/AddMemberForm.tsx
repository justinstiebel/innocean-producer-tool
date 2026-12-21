"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { UserPlus } from "lucide-react";
import { addMember, type FormState } from "@/app/jobs/actions";
import { ROLES, ROLE_HINTS, ROLE_LABELS } from "@/lib/domain";

export type DirectoryPerson = { email: string; name: string | null; title: string | null; company: string | null };

// Pick someone you've worked with before, or type a new address.
export function AddMemberForm({ jobId, directory = [] }: { jobId: string; directory?: DirectoryPerson[] }) {
  const [state, action] = useActionState<FormState, FormData>(addMember, {});
  const [who, setWho] = useState(state.values?.email ?? "");
  // Clear the field after someone was added.
  const [seenOk, setSeenOk] = useState(state.ok);
  if (state.ok !== seenOk) {
    setSeenOk(state.ok);
    if (state.ok) setWho("");
  }
  const typedEmail = (/<([^>]+)>/.exec(who)?.[1] ?? who).trim().toLowerCase();
  const known = directory.some((p) => p.email === typedEmail);
  const isNew = typedEmail.includes("@") && !known;
  const listId = `people-${jobId.slice(0, 8)}`;

  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 240px" }}>
          Person
          <input
            name="email"
            required
            list={listId}
            autoComplete="off"
            placeholder="Start typing a name or email"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          />
          <datalist id={listId}>
            {directory.map((p) => (
              <option key={p.email} value={p.name ? `${p.name} <${p.email}>` : p.email}>
                {[p.title, p.company].filter(Boolean).join(" · ")}
              </option>
            ))}
          </datalist>
        </label>
        {isNew && (
          <label style={{ flex: "1 1 180px" }}>
            Their name
            <input name="full_name" maxLength={200} placeholder="New person" defaultValue={state.values?.full_name ?? ""} />
          </label>
        )}
        <label style={{ flex: "1 1 150px" }}>
          Role
          <select name="role" defaultValue={state.values?.role ?? "account"}>
            {ROLES.map((r) => (
              <option key={r} value={r} title={ROLE_HINTS[r]}>{ROLE_LABELS[r]}</option>
            ))}
          </select>
        </label>
        <AddButton />
      </div>
      {isNew && <p className="faint small">New people are saved, so you can pick them on any job next time.</p>}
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
