import { spawn } from "node:child_process";
import { NextRequest } from "next/server";
import { shortNamedCv, uploadNameForCv } from "@/lib/apply/cv";
import { careerOpsRoot } from "@/lib/career-ops";
import { locateTailoredPdf, type CvPdfSelectors } from "@/lib/cv-pdf-file";
import { revealCvRequest } from "@/lib/cv-reveal.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const result = await revealCvRequest({
    searchParams: req.nextUrl.searchParams,
    locate: async (query: CvPdfSelectors) => {
      const located = await locateTailoredPdf(query);
      if (!("file" in located)) return located;
      return { file: shortNamedCv(located.file, uploadNameForCv({ report: query.n, application: query.application, kind: query.kind })) };
    },
    platform: process.platform,
    spawn,
    root: careerOpsRoot(),
  });
  return new Response(result.body || null, {
    status: result.status,
    headers: { "Cache-Control": "no-store" },
  });
}
