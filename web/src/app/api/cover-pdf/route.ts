import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { autoFillApplyNow } from "@/lib/apply/apply-now";
import { uploadNameForCv } from "@/lib/apply/cv";
import { resolveTailoredCover } from "@/lib/apply/cover";
import { companySlug } from "@/lib/company-slug.mjs";
import { inlineDisposition } from "@/lib/content-disposition.mjs";
import os from "node:os";
import { spawn } from "node:child_process";
import { loadYaml } from "@/lib/core/yaml-document.mjs";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { NextResponse } from "next/server";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot, findApplication, readReport } from "@/lib/career-ops";
import { reportNumberFor } from "@/lib/apply-checklist.mjs";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { runRewrite } from "@/lib/cv-studio/rewrite-run";
import { buildCoverPayload, extractLetter, letterExtractPrompt, normalizeLetter } from "@/lib/cover-pdf.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Serve the tailored cover letter the `cover` mode wrote to output/ for a given
// offer. Inline so it opens in the browser. Local-first: reads the user's own
// output/ dir.
//
// "application" is a TRACKER ROW number and is the preferred key: it resolves
// the cover for THAT application rather than the company's newest (#2599's rule,
// applied to covers). "company" is the fallback for a caller with no tracker row.
//
// Every part of "which file is the cover" lives in resolveTailoredCover — the
// normalization, the matching, the scan and the newest-first pick — per web/'s
// rule 1 (orchestrate the core, never reimplement it). An earlier revision of
// this route carried its own copy of all four, which is precisely how the
// "View cover" link and the check that decides whether to render it start
// disagreeing about which file exists (CodeRabbit, 2026-09-03).
export async function GET(req: NextRequest) {
  const company = (req.nextUrl.searchParams.get("company") ?? "").trim();
  const application = (req.nextUrl.searchParams.get("application") ?? "").trim();

  // With no application to resolve through, a company is required — and a
  // company that is all punctuation ("!!!") slugs to nothing, which is a bad
  // request rather than a miss. resolveTailoredCover returns null for both, so
  // the distinction has to be drawn here to keep the 400.
  if (!application && !companySlug(company)) return new Response("company required", { status: 400 });

  const file = await resolveTailoredCover(company, application);
  if (!file) return new Response("no tailored cover letter found for this offer", { status: 404 });

  try {
    const buf = fs.readFileSync(file);
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": inlineDisposition(uploadNameForCv({ application, kind: "cover" })),
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("could not read the PDF", { status: 500 });
  }
}

// Render a cover-letter draft from the run log to PDF (cover.md Step 9) with
// generate-cover-letter.mjs, which keeps its fact gate. The PDF lands in
// output/ and is linked to the report, so GET above and "View cover" find it.
export async function POST(req: Request) {
  const body = await readJsonObject<{ n?: unknown; draft?: unknown; letter?: unknown; prepare?: unknown; brief?: unknown; cliId?: unknown }>(req);
  if (!body || typeof body.n !== "string" || (body.letter === undefined && typeof body.draft !== "string")) {
    return NextResponse.json({ error: "An application and a cover letter or draft are required." }, { status: 400 });
  }
  const n = body.n.trim();
  const app = findApplication(n);
  if (!app) return NextResponse.json({ error: "Application not found." }, { status: 404 });

  let letter = body.letter === undefined ? extractLetter(body.draft) : normalizeLetter(body.letter);
  if (!letter && body.letter === undefined && typeof body.draft === "string") {
    // A draft from before the JSON block: one read-only AI pass copies the letter out.
    if (typeof body.cliId !== "string") return NextResponse.json({ error: "No AI CLI is set up. Choose one in Config." }, { status: 400 });
    const run = await runRewrite(body.cliId, letterExtractPrompt(body.draft.slice(0, 40_000)), 180_000);
    if (!run.ok) return NextResponse.json({ error: "The AI CLI could not read the letter out of this draft. Try again, or draft the cover letter again." }, { status: 502 });
    letter = extractLetter(run.reply);
    if (!letter) return NextResponse.json({ error: "No complete letter was found in this draft. Draft the cover letter again." }, { status: 422 });
  }
  if (!letter) return NextResponse.json({ error: "Fill in the role title, opening and profile introduction." }, { status: 422 });
  if (body.prepare === true) return NextResponse.json({ letter });

  const root = careerOpsRoot();
  let profile: unknown = null;
  try {
    profile = loadYaml(fs.readFileSync(getProfilePath(root), "utf8"));
  } catch {
    return NextResponse.json({ error: "config/profile.yml could not be read, so the letter has no name or contact line." }, { status: 500 });
  }
  const brief = body.brief && typeof body.brief === "object" ? (body.brief as Record<string, string>) : undefined;
  const payload = buildCoverPayload({ profile: profile as { candidate?: Record<string, unknown> }, letter, brief });
  if (!payload.candidate.name) return NextResponse.json({ error: "config/profile.yml has no candidate full_name." }, { status: 400 });

  const report = reportNumberFor(n, app, readReport(n)?.file ?? null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cover-pdf-"));
  const payloadFile = path.join(dir, "payload.json");
  fs.writeFileSync(payloadFile, JSON.stringify(payload));
  const codeRoot = resolveCodeRoot(process.cwd(), process.env);
  const render = (skipFacts: boolean) =>
    new Promise<{ code: number | null; out: string }>((resolve) => {
      const args = [path.join(codeRoot, "generate-cover-letter.mjs"), "--payload", payloadFile, ...(report != null ? ["--report", String(report)] : []), ...(skipFacts ? ["--skip-fact-check"] : [])];
      const child = spawn(process.execPath, args, { cwd: codeRoot, windowsHide: true, env: { ...process.env, CAREER_OPS_ROOT: root } });
      let out = "";
      child.stdout.on("data", (d: Buffer) => (out += d.toString()));
      child.stderr.on("data", (d: Buffer) => (out += d.toString()));
      child.on("close", (code) => resolve({ code, out }));
      child.on("error", (e) => resolve({ code: 1, out: e.message }));
    });
  let result = await render(false);
  // User decision (2026-12-11): an unverified claim does not stop their own
  // letter. It renders without the gate and the flagged claims come back as a
  // warning to check before sending.
  let factWarning: string | null = null;
  const blocked = result.code !== 0 && result.out.match(/Fact check failed for cover letter: ([^\n]+)/);
  if (blocked) {
    factWarning = blocked[1].split(". ")[0];
    result = await render(true);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  if (result.code !== 0) {
    console.error(`cover-pdf failed: ${result.out}`);
    return NextResponse.json({ error: "The PDF was not written.", detail: result.out.trim().split("\n").slice(-12).join("\n") }, { status: 422 });
  }
  // Over the one-page budget the script exits 0 but writes only a sibling
  // .overflow.pdf draft, so the indexed file is still the previous cover.
  if (/over its page budget|Overflow draft:/i.test(result.out)) {
    return NextResponse.json({ error: "This letter runs past one page, so the PDF was not saved. Shorten the draft (fewer bullets or a shorter middle section) or draft it again with the Founder-direct tone, then save again." }, { status: 422 });
  }
  if (report != null) await autoFillApplyNow(report);
  return NextResponse.json({ url: `/api/cover-pdf?application=${encodeURIComponent(n)}&t=${Date.now()}`, warning: factWarning });
}
