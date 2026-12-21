import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/env";
import { buildIcs, icsFileName } from "@/lib/timings";
import type { JobRow, TimingRow } from "@/lib/database.types";

const UUID = /^[0-9a-f-]{36}$/i;

// Calendar files for a job's timings, read with the person's own rights.
//   ?event=<id>&invite=1  one date as an invite with its attendees
//                         (producers only; it goes out from their calendar)
//   no event              the whole schedule, to add to a calendar
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new NextResponse("Not found", { status: 404 });

  const { data: jobData } = await supabase.from("jobs").select("*").eq("id", id).maybeSingle();
  if (!jobData) return new NextResponse("Not found", { status: 404 });
  const job = jobData as JobRow;

  const eventId = request.nextUrl.searchParams.get("event");
  let query = supabase.from("timings").select("*").eq("job_id", id).order("starts_at");
  if (eventId) {
    if (!UUID.test(eventId)) return new NextResponse("Not found", { status: 404 });
    query = query.eq("id", eventId);
  } else {
    // ?who=agency or ?who=<vendor>: only those dates.
    const who = request.nextUrl.searchParams.get("who");
    if (who === "agency") query = query.is("source", null);
    else if (who) query = query.eq("source", who.slice(0, 120));
  }
  const { data } = await query;
  const timings = (data ?? []) as TimingRow[];
  if (eventId && !timings.length) return new NextResponse("Not found", { status: 404 });

  const wantsInvite = Boolean(eventId) && request.nextUrl.searchParams.get("invite") === "1";
  const { data: canEdit } = wantsInvite ? await supabase.rpc("can_edit_job", { p_job_id: id }) : { data: false };
  const invite = wantsInvite && Boolean(canEdit);

  const { data: me } = await supabase.from("profiles").select("email, full_name").eq("id", auth.user.id).maybeSingle();
  const host = new URL(siteUrl()).host;
  const prefix = job.job_number ? `${job.job_number} ` : "";
  const link = `${siteUrl()}/jobs/${job.id}/timings`;

  const ics = buildIcs(
    timings.map((t) => ({
      id: t.id,
      title: `${prefix}${t.source ? `${t.source}: ` : ""}${t.title}`,
      startsAt: t.starts_at,
      endsAt: t.ends_at,
      allDay: t.all_day,
      location: t.location,
      description: [t.notes, `${job.title}: ${link}`].filter(Boolean).join("\n\n"),
      attendees: t.attendees,
      sequence: t.sequence,
      updatedAt: t.updated_at,
    })),
    {
      host,
      method: invite ? "REQUEST" : "PUBLISH",
      organizer: invite && me ? { email: me.email, name: me.full_name ?? undefined } : null,
    },
  );

  const name = icsFileName(eventId ? `${prefix}${timings[0].title}` : `${prefix}timings`);
  return new NextResponse(ics, {
    headers: {
      "Content-Type": `text/calendar; charset=utf-8${invite ? "; method=REQUEST" : ""}`,
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
