import path from "node:path";
import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, findReportFile, pdfPathStatusForReport } from "@/lib/career-ops";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { missingDataFolderMessage } from "@/lib/cv-studio/server";
import { tailoredCvForKeywordMatch } from "@/lib/keyword-match-cv.mjs";
import { buildEmailPrompt, MAX_INSTRUCTIONS, parseEmailDraft } from "@/lib/email-draft.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MESSAGES = {
  "no-cli": "No AI CLI is set up. Choose one in Config.",
  unfenced: "This AI CLI cannot be limited to read-only access, so the draft did not run. Choose Claude, Codex or Grok in Config.",
  refused: "The AI CLI could not be started with read-only access, so nothing ran.",
  failed: "The AI CLI did not finish. Check that it is signed in, then try again.",
} as const;

// Draft only, read-only CLI: the report is resolved by findReportFile, never
// from a client path, and nothing is written or sent.
export async function POST(req: Request) {
  const body = await readJsonObject<{ n?: unknown; instructions?: unknown; to?: unknown; cliId?: unknown }>(req);
  if (!body || typeof body.n !== "string" || typeof body.cliId !== "string") return NextResponse.json({ error: "n and cliId required" }, { status: 400 });
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });
  const report = findReportFile(body.n);
  if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  const root = careerOpsRoot();
  const rel = (p: string) => path.relative(root, p).split(path.sep).join("/");
  const pdf = await pdfPathStatusForReport(body.n);
  // The indexed HTML can sit outside output/ (web renders); the PDF's sibling is the fallback.
  const html = ("html" in pdf && pdf.html) || (pdf.status === "found" ? tailoredCvForKeywordMatch(pdf.path) : null);
  const instructions = typeof body.instructions === "string" ? body.instructions.trim().slice(0, MAX_INSTRUCTIONS) : "";
  const to = typeof body.to === "string" ? body.to.trim().slice(0, 200) : "";

  const run = await runRewrite(body.cliId, buildEmailPrompt({ reportFile: rel(report), tailoredCv: html ? rel(html) : null, instructions, to }), 240_000);
  if (!run.ok) {
    if (run.detail) console.error(`email-draft ${run.reason}: ${run.detail}`);
    return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  }
  const draft = parseEmailDraft(run.reply);
  if (!draft) return NextResponse.json({ error: "The AI CLI replied without a usable draft. Try again or change the instructions." }, { status: 422 });
  return NextResponse.json({ ...draft, warning: run.warning });
}
