"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" className="no-print" onClick={() => window.print()}>
      <Printer size={16} strokeWidth={1.75} aria-hidden="true" />
      Print or save as PDF
    </button>
  );
}
