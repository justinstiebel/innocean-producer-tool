"use client";

import { useActionState, useState } from "react";
import { saveTiming } from "@/app/jobs/timing-actions";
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
};

export function TimingForm({
  jobId,
  defaults = {},
  team = [],
}: {
  jobId: string;
  defaults?: TimingDefaults;
  team?: { email: string; name: string }[];
}) {
  const [state, action] = useActionState<FormState, FormData>(saveTiming, {});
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
