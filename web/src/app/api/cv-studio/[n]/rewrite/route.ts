import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { claimsAddedTo, keywordsInText, loadStudio, missingDataFolderMessage, unsupportedRewriteClaims } from "@/lib/cv-studio/server";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { buildPolishPrompt, buildRewritePrompt, buildSuggestPrompt, MAX_INSTRUCTION, parseRewrite, parseRewrites } from "@/lib/cv-studio/rewrite.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

type RouteContext = { params: Promise<{ n: string }> };

const MESSAGES = {
  "no-cli": "No AI CLI is set up. Choose one in Config, or edit the wording by hand.",
  unfenced: "This AI CLI cannot be limited to read-only access, so the rewrite did not run. Choose Claude, Codex or Grok in Config, or edit the wording by hand.",
  refused: "The AI CLI could not be started with read-only access, so nothing ran.",
  failed: "The AI CLI did not finish. Check that it is signed in, then try again.",
  "no-answer": "The AI CLI replied without a usable bullet. Try a different instruction.",
  unsupported: "The rewrite was discarded because it adds wording this bullet does not support:",
} as const;

const MAX_TEXT = 1000;

export async function POST(req: Request, { params }: RouteContext) {
  const n = (await params).n;
  const body = await readJsonObject<{ mode?: unknown; bulletId?: unknown; instruction?: unknown; cliId?: unknown; text?: unknown; itemId?: unknown; missing?: unknown }>(req);
  if (body?.mode === "polish" || body?.mode === "suggest") return extraMode(n, body);
  if (!body || typeof body.bulletId !== "string" || typeof body.instruction !== "string" || typeof body.cliId !== "string") {
    return NextResponse.json({ error: "bulletId, instruction and cliId required" }, { status: 400 });
  }
  const instruction = body.instruction.trim().slice(0, MAX_INSTRUCTION);
  if (!instruction) return NextResponse.json({ error: "Say how the bullet should change." }, { status: 400 });
  const missing = missingDataFolderMessage();
  if (missing) return NextResponse.json({ error: missing }, { status: 400 });

  const load = await loadStudio(n);
  if (!load.ok) return NextResponse.json({ error: load.reason }, { status: 404 });
  const bullet = load.doc.sections.flatMap((s) => s.items.flatMap((i) => i.bullets)).find((b) => b.id === body.bulletId);
  if (!bullet) return NextResponse.json({ error: "unknown bullet" }, { status: 404 });

  const run = await runRewrite(body.cliId, buildRewritePrompt({ instruction, base: bullet.base, tailored: bullet.tailored, keywords: load.doc.keywords }));
  if (!run.ok) {
    if (run.detail) console.error(`cv-studio rewrite ${run.reason}: ${run.detail}`);
    return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  }
  const text = parseRewrite(run.reply);
  if (!text) return NextResponse.json({ error: MESSAGES["no-answer"] }, { status: 422 });
  const check = await unsupportedRewriteClaims(text, [bullet.base, bullet.tailored].filter((t) => t !== null).join("\n"));
  if (check.claims.length) return NextResponse.json({ error: `${MESSAGES.unsupported} ${check.claims.join(", ")}.`, claims: check.claims }, { status: 422 });
  const warning = [run.warning, check.warning].filter((item) => item).join(" ") || null;
  return NextResponse.json({ text, keywords: (await keywordsInText(n, text)) ?? [], warning });
}

type ExtraBody = { mode?: unknown; cliId?: unknown; text?: unknown; itemId?: unknown; missing?: unknown };

// "polish": fix the format of a bullet the user wrote, adding no claim.
// "suggest": new bullets for one role that cover missing job keywords, each
// one checked against cv.md the same way a rewrite is; a flagged one is dropped.
async function extraMode(n: string, body: ExtraBody) {
  if (typeof body.cliId !== "string") return NextResponse.json({ error: "cliId required" }, { status: 400 });
  const missingRoot = missingDataFolderMessage();
  if (missingRoot) return NextResponse.json({ error: missingRoot }, { status: 400 });
  const load = await loadStudio(n);
  if (!load.ok) return NextResponse.json({ error: load.reason }, { status: 404 });
  const items = load.doc.sections.flatMap((s) => s.items);
  const allBullets = items.flatMap((i) => i.bullets.map((b) => b.tailored));

  if (body.mode === "polish") {
    const text = typeof body.text === "string" ? body.text.trim().slice(0, MAX_TEXT) : "";
    if (!text) return NextResponse.json({ error: "text required" }, { status: 400 });
    const run = await runRewrite(body.cliId, buildPolishPrompt({ text, examples: allBullets }));
    if (!run.ok) return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
    const fixed = parseRewrite(run.reply);
    if (!fixed) return NextResponse.json({ error: MESSAGES["no-answer"] }, { status: 422 });
    const added = await claimsAddedTo(fixed, text);
    if (added.length) return NextResponse.json({ error: `The fix was discarded because it adds ${added.join(", ")}, which your bullet does not say.` }, { status: 422 });
    return NextResponse.json({ text: fixed, keywords: (await keywordsInText(n, fixed)) ?? [], warning: run.warning });
  }

  const item = items.find((i) => i.id === body.itemId && i.kind === "entry");
  if (!item) return NextResponse.json({ error: "unknown entry" }, { status: 404 });
  // Only the report's own keywords, whatever the client sent.
  const asked = Array.isArray(body.missing) ? body.missing.filter((k): k is string => typeof k === "string") : [];
  const missing = load.doc.keywords.filter((k) => asked.includes(k));
  if (!missing.length) return NextResponse.json({ suggestions: [], warning: null });
  const evidence = [...item.bullets.map((b) => b.base ?? b.tailored), ...item.restorable.map((r) => r.text)];
  const run = await runRewrite(body.cliId, buildSuggestPrompt({ role: item.label, evidence, missing }));
  if (!run.ok) return NextResponse.json({ error: MESSAGES[run.reason] }, { status: 502 });
  const suggestions = [];
  let dropped = 0;
  for (const text of parseRewrites(run.reply).slice(0, 3)) {
    const check = await unsupportedRewriteClaims(text, evidence.join("\n"));
    if (check.claims.length) { dropped++; continue; }
    suggestions.push({ text, keywords: (await keywordsInText(n, text)) ?? [] });
  }
  const note = dropped ? `${dropped} suggestion${dropped === 1 ? " was" : "s were"} dropped for claims your CV does not support.` : null;
  return NextResponse.json({ suggestions, warning: [run.warning, note].filter(Boolean).join(" ") || null });
}
