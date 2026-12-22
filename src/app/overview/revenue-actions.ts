"use server";

import { revalidatePath } from "next/cache";
import { TOO_FAST, dbError, signedInWriter, typed, uuid, type FormState } from "@/lib/action-helpers";
import { parseAmount, seesAllJobs } from "@/lib/domain";

// Freelance producers and their bookings. Heads of production and admins
// only; the database enforces the same.

const ONLY_HEADS = "Only the Head of Production and admins can do that.";

function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function amount(input: string, label: string, max: number): { value: number | null; error?: string } {
  const n = parseAmount(input);
  if (n == null) return { value: null };
  if (Number.isNaN(n) || n < 0) return { value: null, error: `${label}: enter a number like 700.` };
  if (n >= max) return { value: null, error: `${label}: that is too large.` };
  return { value: n };
}

const date = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);

export async function addFreelancer(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (!seesAllJobs(profile)) return { error: ONLY_HEADS };
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const name = str(form, "name");
  if (!name || name.length > 200) return { error: "Enter the freelancer's name.", values: typed(form) };
  const email = str(form, "email");
  if (email && (email.length > 320 || !email.includes("@"))) return { error: "Check the email address.", values: typed(form) };
  const buy = amount(str(form, "buy_rate"), "Buy rate", 100000);
  const sell = amount(str(form, "sell_rate"), "Sell rate", 100000);
  if (buy.error || sell.error) return { error: buy.error ?? sell.error, values: typed(form) };
  if (buy.value == null || sell.value == null) return { error: "Enter both day rates.", values: typed(form) };
  const { error } = await supabase.from("freelancers").insert({ name, email: email || null, buy_rate: buy.value, sell_rate: sell.value, notes: str(form, "notes").slice(0, 2000) || null });
  if (error) return { error: dbError(error.message, { action: "addFreelancer", user: profile.id }), values: typed(form) };
  revalidatePath("/overview/revenue");
  revalidatePath("/overview/team");
  return { ok: `${name} added.` };
}

export async function updateFreelancerRates(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (!seesAllJobs(profile)) return { error: ONLY_HEADS };
  if (limited) return { error: TOO_FAST };
  const id = uuid.safeParse(str(form, "id"));
  if (!id.success) return { error: "Unknown freelancer." };
  const buy = amount(str(form, "buy_rate"), "Buy rate", 100000);
  const sell = amount(str(form, "sell_rate"), "Sell rate", 100000);
  if (buy.error || sell.error || buy.value == null || sell.value == null) return { error: buy.error ?? sell.error ?? "Enter both day rates." };
  const { error } = await supabase.from("freelancers").update({ buy_rate: buy.value, sell_rate: sell.value, active: form.get("active") !== "off" }).eq("id", id.data);
  if (error) return { error: dbError(error.message, { action: "updateFreelancerRates", user: profile.id }) };
  revalidatePath("/overview/revenue");
  return { ok: "Saved. Existing bookings keep their rates." };
}

export async function addBooking(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (!seesAllJobs(profile)) return { error: ONLY_HEADS };
  if (limited) return { error: TOO_FAST, values: typed(form) };
  const freelancerId = uuid.safeParse(str(form, "freelancer_id"));
  const jobId = uuid.safeParse(str(form, "job_id"));
  if (!freelancerId.success) return { error: "Pick a freelancer.", values: typed(form) };
  if (!jobId.success) return { error: "Pick a job.", values: typed(form) };
  const days = amount(str(form, "days_sold"), "Days sold", 1000);
  if (days.error || days.value == null) return { error: days.error ?? "Enter the days sold to the client.", values: typed(form) };
  const { data: f } = await supabase.from("freelancers").select("buy_rate, sell_rate").eq("id", freelancerId.data).maybeSingle();
  if (!f) return { error: "Unknown freelancer.", values: typed(form) };
  // Rates are copied onto the booking, so a later rate change doesn't rewrite history.
  const buy = amount(str(form, "buy_rate"), "Buy rate", 100000);
  const sell = amount(str(form, "sell_rate"), "Sell rate", 100000);
  if (buy.error || sell.error) return { error: buy.error ?? sell.error, values: typed(form) };
  const starts = date(str(form, "starts_on"));
  const ends = date(str(form, "ends_on"));
  if (starts && ends && ends < starts) return { error: "The end date is before the start.", values: typed(form) };
  const { error } = await supabase.from("freelancer_bookings").insert({
    freelancer_id: freelancerId.data,
    job_id: jobId.data,
    days_sold: days.value,
    buy_rate: buy.value ?? Number(f.buy_rate),
    sell_rate: sell.value ?? Number(f.sell_rate),
    starts_on: starts,
    ends_on: ends,
  });
  if (error) return { error: dbError(error.message, { action: "addBooking", user: profile.id }), values: typed(form) };
  revalidatePath("/overview/revenue");
  return { ok: "Booked." };
}

export async function setDaysWorked(_prev: FormState, form: FormData): Promise<FormState> {
  const { supabase, profile, limited } = await signedInWriter();
  if (!seesAllJobs(profile)) return { error: ONLY_HEADS };
  if (limited) return { error: TOO_FAST };
  const id = uuid.safeParse(str(form, "id"));
  if (!id.success) return { error: "Unknown booking." };
  const days = amount(str(form, "days_worked"), "Days worked", 1000);
  if (days.error) return { error: days.error };
  const { error } = await supabase.from("freelancer_bookings").update({ days_worked: days.value }).eq("id", id.data);
  if (error) return { error: dbError(error.message, { action: "setDaysWorked", user: profile.id }) };
  revalidatePath("/overview/revenue");
  return { ok: "Saved." };
}

export async function deleteBooking(form: FormData): Promise<void> {
  const { supabase, profile, limited } = await signedInWriter();
  if (!seesAllJobs(profile) || limited) return;
  const id = uuid.safeParse(str(form, "id"));
  if (!id.success) return;
  await supabase.from("freelancer_bookings").delete().eq("id", id.data);
  revalidatePath("/overview/revenue");
}
