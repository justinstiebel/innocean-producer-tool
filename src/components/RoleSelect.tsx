"use client";

import { ROLES, ROLE_LABELS } from "@/lib/domain";
import type { JobRole } from "@/lib/database.types";

// Changing the role saves straight away; no separate Save button.
export function RoleSelect({ role, label }: { role: JobRole; label: string }) {
  return (
    <select
      name="role"
      defaultValue={role}
      aria-label={label}
      onChange={(e) => e.currentTarget.form?.requestSubmit()}
    >
      {ROLES.map((r) => (
        <option key={r} value={r}>{ROLE_LABELS[r]}</option>
      ))}
    </select>
  );
}
