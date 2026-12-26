import { coreProfileEnv } from "@/lib/core/profile-path.mjs";
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot, rootScript, findReportFile, pdfPathStatusForReport } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { tailoredCvForKeywordMatch } from "@/lib/keyword-match-cv.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ATS keyword coverage for one report, from the core's keyword-match.mjs.
//
// The report is resolved through findReportFile(), never from the query string:
// it parses the id as an integer and containment-checks the result against the
// data root, so `?report=../../etc/passwd` cannot become an argv. The only value
// this route passes to the script is a path the core itself vouched for.
//
// Diagnostic only, like the script — it reads a CV and a report and reports
// coverage. It never edits either, which is the project rule keyword-match.mjs
// states in its own header: "Keywords get reformulated, never fabricated".
export async function GET(req: Request) {
  const id = (new URL(req.url).searchParams.get("report") ?? "").trim();
  if (!id) return Response.json({ available: false, reason: "no-report", result: null });

  const file = findReportFile(id);
  if (!file) return Response.json({ available: false, reason: "no-report", result: null });

  const script = rootScript("keyword-match");
  if (!fs.existsSync(script)) return Response.json({ available: false, reason: "no-script", result: null });

  const indexed = await pdfPathStatusForReport(id);
  const cvPath = indexed.status === "found" ? tailoredCvForKeywordMatch(indexed.path) : null;
  const run = (cv: string | null) => matchJson([script, file, "--json", ...(cv ? ["--cv", cv] : [])]);

  // With a tailored CV, cv.md is scored too, so the panel can show what
  // tailoring added and what it dropped. Without one, cv.md is all there is.
  const [main, base] = await Promise.all([run(cvPath), cvPath ? run(null) : Promise.resolve(null)]);
  if (!main.json) {
    // The common miss is a report with no `## Keywords extracted` block — older
    // reports and any written before that block existed. The script says so on
    // stderr and exits nonzero, and it is a fact about the REPORT rather than a
    // failure, so it gets its own reason instead of a generic error.
    const noKeywords = /keywords extracted/i.test(main.stderr);
    return Response.json({
      available: false,
      reason: noKeywords ? "no-keywords" : main.failed ? "failed" : "unparseable",
      result: null,
    });
  }
  return Response.json({
    available: true,
    reason: null,
    result: main.json,
    cv: { kind: cvPath ? "tailored" : "base", file: cvPath ? path.basename(cvPath) : "cv.md" },
    base: base?.json ?? null,
  });
}

async function matchJson(args: string[]): Promise<{ json: Record<string, unknown> | null; stderr: string; failed: boolean }> {
  const { stdout, stderr, failed } = await new Promise<{ stdout: string; stderr: string; failed: boolean }>((resolve) => {
    // process.execPath + windowsHide: see api/doctor/route.ts. A stale inherited
    // console kills every child with 0xC0000142 on Windows. Never inherit one.
    execFile(
      process.execPath,
      args,
      { cwd: resolveCodeRoot(process.cwd(), process.env), env: coreProfileEnv(careerOpsRoot()), timeout: 20_000, maxBuffer: 4 << 20, windowsHide: true },
      (err, out, errOut) => resolve({ stdout: out || "", stderr: errOut || "", failed: Boolean(err) }),
    );
  });
  try {
    const start = stdout.indexOf("{");
    if (start < 0) throw new Error("no JSON");
    return { json: JSON.parse(stdout.slice(start)), stderr, failed };
  } catch {
    return { json: null, stderr, failed };
  }
}
