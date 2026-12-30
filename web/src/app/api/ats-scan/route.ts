import { NextResponse } from "next/server";
import { pipelineSummary } from "@/lib/career-ops";
import { reportNumberFromCell } from "@/lib/apply/cv-selection.mjs";
import { scanSummary, type AtsSummary } from "@/lib/ats-scan/server";
import { missingDataFolderMessage } from "@/lib/cv-studio/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The scan result of every tailored CV, by tracker row. The list asks for it
// after it has painted, because the first run reads each PDF once.
export async function GET() {
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });
  const rows: Record<string, AtsSummary> = {};
  for (const a of pipelineSummary().applications) {
    const report = reportNumberFromCell(a.report);
    if (!report) continue;
    try {
      const summary = await scanSummary(String(report));
      if (summary) rows[a.n] = summary;
    } catch (err) {
      // One damaged PDF must not hide the results of the others.
      console.warn(`ats-scan: report ${report}: ${err instanceof Error ? err.message : err}`);
    }
  }
  return NextResponse.json({ rows });
}
