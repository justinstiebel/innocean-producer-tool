"use client";

import { useActionState } from "react";
import { Sparkles } from "lucide-react";
import { refreshJobSummaries } from "@/app/overview/actions";
import type { FormState } from "@/lib/action-helpers";

export function RefreshSummaries({ hasAny }: { hasAny: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(refreshJobSummaries, {});
  return (
    <form action={action} className="stack-sm" style={{ alignItems: "flex-end" }}>
      <button type="submit" disabled={pending}>
        <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />
        {pending ? "Reading every job…" : hasAny ? "Refresh AI summaries" : "Write AI summaries"}
      </button>
      {state.error && <p className="notice error small" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok small" role="status">{state.ok}</p>}
    </form>
  );
}
