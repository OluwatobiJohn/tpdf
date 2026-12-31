import { NextRequest, NextResponse } from "next/server";
import { ConverterUnavailableError, OFFICE_EXTENSIONS, convertOfficeToPdf, getConverterStatus } from "@/lib/server/officeConvert";

/**
 * GET  /api/convert -> which server-side converter (if any) is available.
 * POST /api/convert -> multipart "file" (docx/doc/odt/rtf/pptx/xlsx...) -> application/pdf
 *
 * See lib/server/officeConvert.ts for engine setup (LibreOffice or Gotenberg).
 * Without one, the client converts .docx in the browser instead.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_BYTES = 50 * 1024 * 1024;

export async function GET() {
  return NextResponse.json(await getConverterStatus(), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  let file: File | null = null;
  try {
    const formData = await req.formData();
    const value = formData.get("file");
    file = value instanceof File ? value : null;
  } catch {
    return NextResponse.json({ error: "Expected multipart form data with a 'file' field." }, { status: 400 });
  }
  if (!file) return NextResponse.json({ error: "No file provided." }, { status: 400 });
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: `File is too large (max ${MAX_BYTES / 1024 / 1024} MB).` }, { status: 413 });
  }

  const ext = (file.name.split(".").pop() ?? "").toLowerCase();
  if (!OFFICE_EXTENSIONS.includes(ext)) {
    return NextResponse.json({ error: `Unsupported file type ".${ext}".` }, { status: 415 });
  }

  try {
    const { pdf, engine } = await convertOfficeToPdf(Buffer.from(await file.arrayBuffer()), ext);
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Cache-Control": "no-store",
        "X-Converter": engine,
      },
    });
  } catch (err) {
    if (err instanceof ConverterUnavailableError) {
      return NextResponse.json({ error: err.message, code: "NO_CONVERTER" }, { status: 501 });
    }
    console.error("[convert]", err);
    return NextResponse.json({ error: (err as Error).message || "Conversion failed." }, { status: 500 });
  }
}
