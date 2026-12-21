"use client";

import { Send } from "lucide-react";
import { useFormStatus } from "react-dom";

type Props = {
  label: string;
  // Shown on hover: a small win, e.g. "Lock it in".
  win: string;
  pendingLabel?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  // For buttons outside a <form action>, pass the pending state yourself.
  pending?: boolean;
};

// The one primary action on a screen. See DESIGN.md.
export function PrimaryButton({ label, win, pendingLabel, disabled, className, style, pending }: Props) {
  const status = useFormStatus();
  const busy = pending ?? status.pending;
  return (
    <button
      type="submit"
      className={`cta${busy ? " is-pending" : ""}${className ? ` ${className}` : ""}`}
      disabled={disabled || busy}
      aria-label={busy ? pendingLabel ?? label : label}
      style={style}
    >
      <span className="plane" aria-hidden="true">
        <Send size={16} strokeWidth={1.75} />
      </span>
      <span className="cta-labels" aria-hidden="true">
        <span className="cta-default">{busy ? pendingLabel ?? label : label}</span>
        <span className="cta-win">{busy ? pendingLabel ?? label : win}</span>
      </span>
    </button>
  );
}
