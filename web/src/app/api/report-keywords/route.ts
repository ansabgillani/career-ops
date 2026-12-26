import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, findReportFile } from "@/lib/career-ops";
import { atomicWrite } from "@/lib/core/safe-write";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { coreModule, missingDataFolderMessage } from "@/lib/cv-studio/server";
import { buildKeywordsPrompt, parseKeywordList, withKeywordsSection } from "@/lib/report-keywords.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

type KeywordMatch = { extractKeywords: (report: string) => string[]; archivedJdText: (report: string, root: string) => string };

const MESSAGES = {
  "no-cli": "No AI CLI is set up. Choose one in Config.",
  unfenced: "This AI CLI cannot be limited to read-only access, so nothing ran. Choose Claude or Codex in Config.",
  refused: "The AI CLI could not be started with read-only access, so nothing ran.",
  failed: "The AI CLI did not finish. Check that it is signed in, then try again.",
} as const;

// The worker only reads; this route writes the one new section into the report.
export async function POST(req: Request) {
  const body = await readJsonObject<{ n?: unknown; cliId?: unknown }>(req);
  if (!body || typeof body.n !== "string" || typeof body.cliId !== "string") return NextResponse.json({ error: "n and cliId required" }, { status: 400 });
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });
  const file = findReportFile(body.n);
  if (!file) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  const root = careerOpsRoot();
  const km = await coreModule<KeywordMatch>("keyword-match");
  const before = fs.readFileSync(file, "utf8");
  if (km.extractKeywords(before).length) return NextResponse.json({ ok: true, already: true });
  if (!km.archivedJdText(before, root).trim()) return NextResponse.json({ error: "This report has no archived job description to extract keywords from." }, { status: 422 });

  const run = await runRewrite(body.cliId, buildKeywordsPrompt({ reportFile: path.relative(root, file).split(path.sep).join("/") }), 280_000);
  if (!run.ok) {
    if (run.detail) console.error(`report-keywords ${run.reason}: ${run.detail}`);
    return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  }
  const keywords = parseKeywordList(run.reply);
  if (!keywords) return NextResponse.json({ error: "The AI CLI replied without a usable keyword list. Try again." }, { status: 422 });
  // Re-read: the report may have changed during the run.
  const now = fs.readFileSync(file, "utf8");
  if (km.extractKeywords(now).length) return NextResponse.json({ ok: true, already: true });
  atomicWrite(file, withKeywordsSection(now, keywords));
  return NextResponse.json({ ok: true, count: keywords.length });
}
