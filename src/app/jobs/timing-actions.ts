"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { TIMING_KINDS, parseAttendees, zonedToUtc } from "@/lib/timings";
import type { TimingKind } from "@/lib/database.types";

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

  revalidatePath(`/jobs/${parsed.data.job_id}/timings`);
  revalidatePath(`/jobs/${parsed.data.job_id}`);
  return { ok: id ? "Saved. Send the invite again so calendars update." : "Added to the timings." };
}

export async function deleteTiming(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  const jobId = uuid.safeParse(str(form, "job_id"));
  const id = uuid.safeParse(str(form, "id"));
  if (limited || !jobId.success || !id.success) redirect("/jobs");
  const { error } = await supabase.from("timings").delete().eq("id", id.data);
  if (error) dbError(error.message, { action: "deleteTiming", user: profile.id });
  revalidatePath(`/jobs/${jobId.data}/timings`);
  redirect(`/jobs/${jobId.data}/timings`);
}
