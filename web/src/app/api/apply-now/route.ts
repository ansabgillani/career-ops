import { NextResponse, type NextRequest } from "next/server";
import { fillApplyNow, readApplyNow } from "@/lib/apply/apply-now";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const report = Number(req.nextUrl.searchParams.get("report"));
  return NextResponse.json({ state: Number.isInteger(report) && report > 0 ? await readApplyNow(report) : null });
}

export async function POST(req: Request) {
  const body = await readJsonObject<{ report?: unknown }>(req);
  const report = body?.report;
  if (typeof report !== "number" || !Number.isInteger(report) || report < 1) return NextResponse.json({ error: "A report number is required." }, { status: 400 });
  const result = await fillApplyNow(report);
  return result.ok ? NextResponse.json({ state: result.state }) : NextResponse.json({ error: result.error }, { status: 422 });
}
