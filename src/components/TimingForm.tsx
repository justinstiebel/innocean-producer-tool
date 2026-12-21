"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { importCalendar, saveTiming } from "@/app/jobs/timing-actions";
import type { FormState } from "@/lib/action-helpers";
import { TIMING_KINDS, TIMING_KIND_LABELS } from "@/lib/timings";
import { PrimaryButton } from "./PrimaryButton";

export type TimingDefaults = {
  id?: string;
  kind?: string;
  title?: string;
  date?: string;
  end_date?: string;
  start_time?: string;
  end_time?: string;
  all_day?: boolean;
  location?: string;
  notes?: string;
  attendees?: string;
  source?: string;
};

export function TimingForm({
  jobId,
  defaults = {},
  team = [],
  vendors = [],
  onDone,
}: {
  jobId: string;
  defaults?: TimingDefaults;
  team?: { email: string; name: string }[];
  vendors?: string[];
  onDone?: () => void;
}) {
  const [state, action] = useActionState<FormState, FormData>(saveTiming, {});
  // In the calendar's pop-up: close once it has saved.
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    if (state.ok) done.current?.();
  }, [state]);
  const v = (k: keyof TimingDefaults, d = "") => state.values?.[k] ?? (defaults[k] as string | undefined) ?? d;
  const [allDay, setAllDay] = useState(Boolean(defaults.all_day));
  const [attendees, setAttendees] = useState(v("attendees"));
  const editing = Boolean(defaults.id);
  const prefix = defaults.id ? `t-${defaults.id.slice(0, 8)}-` : "new-";

  const addTeam = () => {
    const current = new Set(attendees.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean));
    const add = team.map((t) => t.email.toLowerCase()).filter((e) => !current.has(e));
    setAttendees([...current, ...add].join(", "));
  };

  return (
    <form action={action} className="stack-sm">
      <input type="hidden" name="job_id" value={jobId} />
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "3 1 240px" }}>
          What
          <input name="title" required maxLength={160} placeholder="e.g. Pre-production meeting" defaultValue={v("title")} />
        </label>
        <label style={{ flex: "1 1 160px" }}>
          Whose date
          <input name="source" maxLength={120} list={`${prefix}vendors`} placeholder="Agency" defaultValue={v("source")} />
          <datalist id={`${prefix}vendors`}>
            {vendors.map((name) => <option key={name} value={name} />)}
          </datalist>
        </label>
        <label style={{ flex: "1 1 140px" }}>
          Type
          <select name="kind" defaultValue={v("kind", "meeting")}>
            {TIMING_KINDS.map((k) => <option key={k} value={k}>{TIMING_KIND_LABELS[k]}</option>)}
          </select>
        </label>
      </div>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "1 1 150px" }}>
          Date
          <input name="date" type="date" required defaultValue={v("date")} />
        </label>
        {!allDay && (
          <>
            <label style={{ flex: "1 1 110px" }}>
              From
              <input name="start_time" type="time" required defaultValue={v("start_time", "10:00")} />
            </label>
            <label style={{ flex: "1 1 110px" }}>
              To
              <input name="end_time" type="time" defaultValue={v("end_time")} />
            </label>
          </>
        )}
        <label style={{ flex: "1 1 150px" }}>
          Until (several days)
          <input name="end_date" type="date" defaultValue={v("end_date")} />
        </label>
        <label className="check" htmlFor={`${prefix}all-day`} style={{ flex: "0 0 auto", alignSelf: "center" }}>
          <input id={`${prefix}all-day`} name="all_day" type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
          All day
        </label>
      </div>
      <label>
        Where
        <input name="location" maxLength={200} placeholder="Room, address or video link" defaultValue={v("location")} />
      </label>
      <label>
        Who to invite
        <textarea
          name="attendees"
          rows={2}
          placeholder="Email addresses, separated by commas"
          value={attendees}
          onChange={(e) => setAttendees(e.target.value)}
        />
      </label>
      {team.length > 0 && (
        <div>
          <button type="button" className="quiet" onClick={addTeam}>Add the job team</button>
        </div>
      )}
      <label>
        Notes
        <textarea name="notes" rows={2} maxLength={2000} defaultValue={v("notes")} />
      </label>
      <div className="row">
        <PrimaryButton label={editing ? "Save changes" : "Add to timings"} win={editing ? "Moved" : "On the calendar"} pendingLabel="Saving…" />
      </div>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}

// A vendor's calendar file (.ics): their dates come in under their name.
export function ImportCalendarForm({ jobId, vendors }: { jobId: string; vendors: string[] }) {
  const [state, action, pending] = useActionState<FormState, FormData>(importCalendar, {});
  return (
    <form action={action} className="stack-sm" id="import-calendar">
      <input type="hidden" name="job_id" value={jobId} />
      <div className="row" style={{ alignItems: "flex-end" }}>
        <label style={{ flex: "2 1 200px" }}>
          Whose calendar
          <input name="source" required maxLength={120} list="import-vendors" placeholder="e.g. North Films" defaultValue={state.error ? state.values?.source ?? "" : ""} />
          <datalist id="import-vendors">
            {vendors.map((name) => <option key={name} value={name} />)}
          </datalist>
        </label>
        <label style={{ flex: "3 1 240px" }}>
          Calendar file (.ics)
          <input name="calendar" type="file" required accept=".ics,text/calendar" />
        </label>
        <button type="submit" disabled={pending}>{pending ? "Reading…" : "Import dates"}</button>
      </div>
      <p className="faint small" style={{ margin: 0 }}>
        Export it from Outlook, Google or Apple Calendar. Upload a newer file from the same vendor and their dates update; your own dates stay as they are.
      </p>
      {state.error && <p className="notice error" role="alert">{state.error}</p>}
      {state.ok && <p className="notice ok" role="status">{state.ok}</p>}
    </form>
  );
}
