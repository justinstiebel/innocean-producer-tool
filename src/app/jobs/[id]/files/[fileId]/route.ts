import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Opens a job file through a short-lived signed link. The file row is
// read with the person's own rights, so only people on the job get one.
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; fileId: string }> },
) {
  const { id, fileId } = await params;
  const supabase = await createClient();

  const { data: file } = await supabase
    .from("job_files")
    .select("storage_path, name")
    .eq("id", fileId)
    .eq("job_id", id)
    .maybeSingle();
  if (!file) return new NextResponse("Not found", { status: 404 });

  const { data, error } = await supabase.storage
    .from("job-files")
    .createSignedUrl(file.storage_path, 60, { download: file.name });
  if (error || !data) return new NextResponse("Not found", { status: 404 });

  return NextResponse.redirect(data.signedUrl, { headers: { "Cache-Control": "no-store" } });
}
