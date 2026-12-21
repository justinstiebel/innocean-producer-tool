"use client";

import { useActionState } from "react";
import { PrimaryButton } from "@/components/PrimaryButton";
import { sendMagicLink, signInWithMicrosoft, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, {});

  if (state.sent) {
    return (
      <p className="notice ok" role="status">
        If {state.sent} has access, a sign-in link is on its way. It works once and expires after an hour.
      </p>
    );
  }

  return (
    <div className="stack">
      <form action={signInWithMicrosoft}>
        <input type="hidden" name="next" value={next} />
        <PrimaryButton label="Sign in with Microsoft" win="Welcome back" pendingLabel="Opening Microsoft…" />
      </form>

      <div className="or">or get a link by email</div>

      <form action={action} className="stack">
        <input type="hidden" name="next" value={next} />
        <label>
          Work email
          <input name="email" type="email" autoComplete="email" required placeholder="name@innocean.eu" />
        </label>
        {state.error && <p className="notice error" role="alert">{state.error}</p>}
        <button type="submit" disabled={pending}>
          {pending ? "Sending…" : "Email me a sign-in link"}
        </button>
      </form>
    </div>
  );
}
