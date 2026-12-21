"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, X } from "lucide-react";
import { deleteTiming } from "@/app/jobs/timing-actions";
import { TimingForm, type TimingDefaults } from "./TimingForm";

type Props = {
  jobId: string;
  editable: boolean;
  team: { email: string; name: string }[];
  vendors: string[];
  existing: Record<string, TimingDefaults>;
  back: string;
  children: React.ReactNode;
};

// Makes the month and week views work like a calendar app: click a day, or
// drag across several, and a window opens to fill in the date; click a date
// to change it. Cells carry data-day, pills data-timing.
export function CalendarCreate({ jobId, editable, team, vendors, existing, back, children }: Props) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [form, setForm] = useState<{ key: string; defaults: TimingDefaults } | null>(null);
  const drag = useRef<{ from: string; to: string; moved: boolean } | null>(null);
  const [range, setRange] = useState<[string, string] | null>(null);

  const open = useCallback((defaults: TimingDefaults) => {
    setForm({ key: `${defaults.id ?? "new"}-${defaults.date}-${defaults.end_date}-${Date.now()}`, defaults });
  }, []);
  useEffect(() => {
    if (form && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [form]);
  const close = useCallback(() => {
    dialog.current?.close();
    setForm(null);
  }, []);

  const dayAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>("[data-day]")?.dataset.day ?? null : null);

  useEffect(() => {
    const up = () => {
      const d = drag.current;
      drag.current = null;
      setRange(null);
      if (!d) return;
      const [a, b] = d.from <= d.to ? [d.from, d.to] : [d.to, d.from];
      open({ date: a, end_date: b !== a ? b : "", all_day: b !== a, kind: b !== a ? "shoot" : "meeting" });
    };
    const cancel = () => {
      drag.current = null;
      setRange(null);
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
  }, [open]);

  if (!editable) return <>{children}</>;

  return (
    <>
      <div
        className={`cal-interactive${range ? " selecting" : ""}`}
        onClickCapture={(e) => {
          const pill = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-timing]") : null;
          if (pill && existing[pill.dataset.timing!]) {
            e.preventDefault();
            e.stopPropagation();
            open(existing[pill.dataset.timing!]);
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const el = e.target as Element;
          if (el.closest("a, button, [data-timing]")) return;
          const day = dayAt(e.target);
          if (!day) return;
          drag.current = { from: day, to: day, moved: false };
          setRange([day, day]);
        }}
        onPointerOver={(e) => {
          if (!drag.current) return;
          const day = dayAt(e.target);
          if (day && day !== drag.current.to) {
            drag.current.to = day;
            drag.current.moved = true;
            setRange([drag.current.from, day]);
          }
        }}
        data-range-from={range ? (range[0] <= range[1] ? range[0] : range[1]) : undefined}
        data-range-to={range ? (range[0] <= range[1] ? range[1] : range[0]) : undefined}
      >
        <RangeHighlight range={range} />
        {children}
      </div>
      <dialog ref={dialog} className="cal-dialog" aria-label={form?.defaults.id ? "Change this date" : "New date"} onClose={() => setForm(null)}>
        {form && (
          <div className="cal-dialog-body">
            <header>
              <strong>{form.defaults.id ? "Change this date" : "New date"}</strong>
              <button type="button" className="quiet icon-only" onClick={close} aria-label="Close">
                <X size={16} aria-hidden="true" />
              </button>
            </header>
            <TimingForm
              key={form.key}
              jobId={jobId}
              defaults={form.defaults}
              team={team}
              vendors={vendors}
              onDone={() => {
                close();
                router.refresh();
              }}
            />
            {form.defaults.id && (
              <form action={deleteTiming} className="row cal-dialog-remove">
                <input type="hidden" name="job_id" value={jobId} />
                <input type="hidden" name="id" value={form.defaults.id} />
                <input type="hidden" name="back" value={back} />
                <button type="submit" className="quiet danger">
                  <Trash2 size={14} aria-hidden="true" /> Remove this date
                </button>
              </form>
            )}
          </div>
        )}
      </dialog>
    </>
  );
}

// Marks the days being dragged over, through a style rule on data-day.
function RangeHighlight({ range }: { range: [string, string] | null }) {
  if (!range) return null;
  const [a, b] = range[0] <= range[1] ? range : [range[1], range[0]];
  const days: string[] = [];
  for (let t = Date.parse(`${a}T12:00:00Z`); t <= Date.parse(`${b}T12:00:00Z`) && days.length < 62; t += 86_400_000) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return <style>{days.map((d) => `[data-day="${d}"]`).join(",")}{"{background:color-mix(in srgb,var(--info) 14%,var(--raised))!important}"}</style>;
}
