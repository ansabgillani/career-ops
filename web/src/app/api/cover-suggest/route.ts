import path from "node:path";
import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, findReportFile } from "@/lib/career-ops";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { missingDataFolderMessage } from "@/lib/cv-studio/server";
import { COVER_QUESTIONS } from "@/lib/cover-answers.mjs";
import { buildCoverAnswerPrompt, parseCoverAnswer } from "@/lib/email-draft.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 200;

const MESSAGES = {
  "no-cli": "No AI CLI is set up. Choose one in Config.",
  unfenced: "This AI CLI cannot be limited to read-only access, so nothing ran. Choose Claude, Codex or Grok in Config.",
  refused: "The AI CLI could not be started with read-only access, so nothing ran.",
  failed: "The AI CLI did not finish. Check that it is signed in, then try again.",
} as const;

// "Add with AI" for one cover-letter question: read-only, suggests text only.
export async function POST(req: Request) {
  const body = await readJsonObject<{ n?: unknown; question?: unknown; answered?: unknown; cliId?: unknown }>(req);
  if (!body || typeof body.n !== "string" || typeof body.cliId !== "string") return NextResponse.json({ error: "n and cliId required" }, { status: 400 });
  const q = COVER_QUESTIONS.find((x) => x.name === body.question);
  if (!q) return NextResponse.json({ error: "unknown question" }, { status: 400 });
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });
  const report = findReportFile(body.n);
  if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
  const raw = body.answered && typeof body.answered === "object" && !Array.isArray(body.answered) ? (body.answered as Record<string, unknown>) : {};
  const answered = Object.fromEntries(
    COVER_QUESTIONS.filter((x) => x.name !== q.name && typeof raw[x.name] === "string" && (raw[x.name] as string).trim()).map((x) => [x.label, (raw[x.name] as string).slice(0, 1000)]),
  );
  const reportFile = path.relative(careerOpsRoot(), report).split(path.sep).join("/");
  const run = await runRewrite(body.cliId, buildCoverAnswerPrompt({ reportFile, label: q.label, hint: q.hint, answered }), 180_000);
  if (!run.ok) return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  const answer = parseCoverAnswer(run.reply);
  if (!answer) return NextResponse.json({ error: "The AI CLI replied without a usable answer. Try again." }, { status: 422 });
  return NextResponse.json({ answer, warning: run.warning });
}
