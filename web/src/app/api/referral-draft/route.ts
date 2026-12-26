import path from "node:path";
import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, findReportFile, pdfPathStatusForReport } from "@/lib/career-ops";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { missingDataFolderMessage } from "@/lib/cv-studio/server";
import { tailoredCvForKeywordMatch } from "@/lib/keyword-match-cv.mjs";
import { buildReferralPrompt, MAX_PROFILE_TEXT, MAX_RELATION, normalizeLinkedinUrl, parseReferralDraft } from "@/lib/referral-draft.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MESSAGES = {
  "no-cli": "No AI CLI is set up. Choose one in Config.",
  unfenced: "This AI CLI cannot be limited to read-only web search, so the draft did not run. Choose Claude or Codex in Config.",
  refused: "The AI CLI could not be started with read-only access, so nothing ran.",
  failed: "The AI CLI did not finish. Check that it is signed in, then try again.",
} as const;

// Draft only. The worker may search the web but never fetch a url, so the
// LinkedIn profile itself is never opened; the report comes from findReportFile.
export async function POST(req: Request) {
  const body = await readJsonObject<{ n?: unknown; profileUrl?: unknown; profileText?: unknown; relation?: unknown; limit?: unknown; cliId?: unknown }>(req);
  if (!body || typeof body.n !== "string" || typeof body.cliId !== "string") return NextResponse.json({ error: "n and cliId required" }, { status: 400 });
  const profileUrl = normalizeLinkedinUrl(body.profileUrl);
  if (!profileUrl) return NextResponse.json({ error: "Paste a LinkedIn profile link, like https://www.linkedin.com/in/jane-doe." }, { status: 400 });
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });
  const report = findReportFile(body.n);
  if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  const root = careerOpsRoot();
  const rel = (p: string) => path.relative(root, p).split(path.sep).join("/");
  const pdf = await pdfPathStatusForReport(body.n);
  const html = ("html" in pdf && pdf.html) || (pdf.status === "found" ? tailoredCvForKeywordMatch(pdf.path) : null);
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

  const prompt = buildReferralPrompt({
    reportFile: rel(report),
    tailoredCv: html ? rel(html) : null,
    profileUrl,
    profileText: text(body.profileText, MAX_PROFILE_TEXT),
    relation: text(body.relation, MAX_RELATION),
    limit: body.limit === 300 ? 300 : 200,
  });
  const run = await runRewrite(body.cliId, prompt, 280_000, { webSearch: true });
  if (!run.ok) {
    if (run.detail) console.error(`referral-draft ${run.reason}: ${run.detail}`);
    return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  }
  const draft = parseReferralDraft(run.reply);
  if (!draft) return NextResponse.json({ error: "The AI CLI replied without a usable draft. Try again, or paste more of the profile." }, { status: 422 });
  return NextResponse.json({ ...draft, warning: run.warning });
}
