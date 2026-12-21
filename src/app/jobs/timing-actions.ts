"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { TIMING_KINDS, parseAttendees, zonedToUtc } from "@/lib/timings";
import { MAX_ICS_BYTES, MAX_IMPORTED_EVENTS, parseIcs } from "@/lib/ics-import";
import type { TimingKind, TimingRow } from "@/lib/database.types";

function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

const base = z.object({
  job_id: uuid,
  kind: z.enum(TIMING_KINDS as [TimingKind, ...TimingKind[]]),
  title: z.string().min(1, "Give it a name, e.g. Pre-production meeting.").max(160, "Keep the name under 160 characters."),
  location: z.string().max(200, "Keep the place under 200 characters."),
  notes: z.string().max(2000, "Keep the notes under 2,000 characters."),
  source: z.string().max(120, "Keep the name under 120 characters."),
});

// Reads the date and time fields into UTC start and end.
function readWhen(form: FormData): { starts_at: string; ends_at: string | null; all_day: boolean } | { error: string } {
  const date = str(form, "date");
  const endDate = str(form, "end_date");
  const allDay = form.get("all_day") === "on";
  const start = str(form, "start_time");
  const end = str(form, "end_time");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: "Pick a date." };
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) return { error: "The end date isn't a date." };
  const time = /^\d{2}:\d{2}$/;

  let startsAt: string | null;
  let endsAt: string | null = null;
  if (allDay) {
    startsAt = zonedToUtc(date);
    if (endDate) endsAt = zonedToUtc(endDate);
  } else {
    if (!time.test(start)) return { error: "Add a start time, or tick All day." };
    if (end && !time.test(end)) return { error: "The end time isn't a time." };
    startsAt = zonedToUtc(`${date}T${start}`);
    if (end) endsAt = zonedToUtc(`${endDate || date}T${end}`);
    else if (endDate) return { error: "Add an end time for the end date." };
  }
  if (!startsAt) return { error: "That date doesn't exist." };
  if (endsAt && endsAt < startsAt) return { error: "It ends before it starts." };
  return { starts_at: startsAt, ends_at: endsAt, all_day: allDay };
}

export async function saveTiming(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };

  const parsed = base.safeParse({
    job_id: str(form, "job_id"),
    kind: str(form, "kind") || "meeting",
    title: str(form, "title"),
    location: str(form, "location"),
    notes: str(form, "notes"),
    source: str(form, "source"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form.", values: typed(form) };
  const when = readWhen(form);
  if ("error" in when) return { error: when.error, values: typed(form) };
  const { emails, invalid } = parseAttendees(str(form, "attendees"));
  if (invalid.length) return { error: `These aren't email addresses: ${invalid.slice(0, 3).join(", ")}`, values: typed(form) };
  if (emails.length > 40) return { error: "Invite at most 40 people per date.", values: typed(form) };

  const row = {
    kind: parsed.data.kind,
    title: parsed.data.title,
    location: parsed.data.location || null,
    notes: parsed.data.notes || null,
    source: parsed.data.source || null,
    attendees: emails,
    ...when,
  };

  const id = str(form, "id");
  if (id) {
    if (!uuid.safeParse(id).success) return { error: "Unknown date.", values: typed(form) };
    const { error } = await supabase.from("timings").update(row).eq("id", id).eq("job_id", parsed.data.job_id);
    if (error) return { error: dbError(error.message, { action: "updateTiming", user: profile.id }), values: typed(form) };
  } else {
    const { error } = await supabase.from("timings").insert({ job_id: parsed.data.job_id, ...row });
    if (error) return { error: dbError(error.message, { action: "addTiming", user: profile.id }), values: typed(form) };
  }

  revalidatePath(`/jobs/${parsed.data.job_id}`, "layout");
  return { ok: id ? "Saved. Send the invite again so calendars update." : "Added to the timings." };
}

export async function deleteTiming(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) redirect("/jobs");
  const { error } = await supabase.from("timings").delete().eq("id", id.data);
  if (error) dbError(error.message, { action: "deleteTiming", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}`, "layout");
  // Back to the view it was removed from, if that was this job's timings.
  const back = str(form, "back") ?? "";
  redirect(back.startsWith(`/jobs/${jobId.data}/timings`) && !back.includes("//") ? back : `/jobs/${jobId.data}/timings?view=list`);
}

// A vendor's calendar file, read into the job's timings under the vendor's
// name. Uploading a newer file from the same vendor updates their dates and
// removes the ones they took out; the agency's own dates are never touched.
export async function importCalendar(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!jobId.success) return { error: "Unknown job." };
  const source = str(form, "source").slice(0, 120);
  if (!source) return { error: "Say whose calendar this is, e.g. North Films.", values: typed(form) };
  const file = form.get("calendar");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the calendar file (.ics).", values: typed(form) };
  if (file.size > MAX_ICS_BYTES) return { error: "That calendar file is too big. Export just this job's dates.", values: typed(form) };
  const text = await file.text();
  if (!/BEGIN:VCALENDAR/i.test(text)) return { error: "That isn't a calendar file. Export it as .ics from Outlook, Google or Apple Calendar.", values: typed(form) };

  const parsed = parseIcs(text);
  if (!parsed.events.length) {
    return {
      error: parsed.skippedRepeating
        ? "The file only has repeating events. Add the dates one by one instead."
        : "No dates found in that file.",
      values: typed(form),
    };
  }
  if (parsed.events.length > MAX_IMPORTED_EVENTS) return { error: `That's more than ${MAX_IMPORTED_EVENTS} dates. Export just this job's dates.`, values: typed(form) };

  const ctx = { action: "importCalendar", user: profile.id };
  const { data: existingData, error: readError } = await supabase
    .from("timings")
    .select("*")
    .eq("job_id", jobId.data)
    .eq("source", source)
    .not("external_uid", "is", null);
  if (readError) return { error: dbError(readError.message, ctx), values: typed(form) };
  const existing = new Map(((existingData ?? []) as TimingRow[]).map((t) => [t.external_uid!, t]));

  let added = 0;
  let changed = 0;
  const inserts = [];
  for (const e of parsed.events) {
    const row = { title: e.title, starts_at: e.startsAt, ends_at: e.endsAt, all_day: e.allDay, location: e.location, notes: e.notes };
    const old = existing.get(e.uid);
    if (!old) {
      inserts.push({ ...row, job_id: jobId.data, kind: e.kind, source, external_uid: e.uid });
      continue;
    }
    existing.delete(e.uid);
    const same =
      old.title === row.title &&
      new Date(old.starts_at).getTime() === new Date(row.starts_at).getTime() &&
      (old.ends_at ? new Date(old.ends_at).getTime() : null) === (row.ends_at ? new Date(row.ends_at).getTime() : null) &&
      old.all_day === row.all_day &&
      old.location === row.location &&
      old.notes === row.notes;
    if (same) continue;
    const { error } = await supabase.from("timings").update(row).eq("id", old.id);
    if (error) return { error: dbError(error.message, ctx), values: typed(form) };
    changed++;
  }
  if (inserts.length) {
    const { error } = await supabase.from("timings").insert(inserts);
    if (error) return { error: dbError(error.message, ctx), values: typed(form) };
    added = inserts.length;
  }
  const gone = [...existing.values()].map((t) => t.id);
  if (gone.length) {
    const { error } = await supabase.from("timings").delete().in("id", gone);
    if (error) return { error: dbError(error.message, ctx), values: typed(form) };
  }

  revalidatePath(`/jobs/${jobId.data}`, "layout");
  const parts = [
    added && `${added} added`,
    changed && `${changed} updated`,
    gone.length && `${gone.length} removed`,
  ].filter(Boolean);
  const skipped = parsed.skippedRepeating ? ` ${parsed.skippedRepeating} repeating ${parsed.skippedRepeating === 1 ? "event was" : "events were"} left out.` : "";
  return { ok: `From ${source}: ${parts.length ? parts.join(", ") : "nothing changed"}.${skipped}` };
}
