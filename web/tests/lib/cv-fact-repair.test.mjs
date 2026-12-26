// A tailored CV the fact gate would block is repaired instead of failing the run:
// first the AI rewords the flagged claim, then anything still flagged is dropped.
// Run: node --test tests/lib/cv-fact-repair.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { materializeTailoredCv } from "../../src/lib/cv-from-json.mjs";
import { dropFlagged } from "../../src/lib/cv-fact-repair.mjs";

const CORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

const CV_MD = `## Experience

### Globex -- Remote

**Analyst**
2020 - 2024

- Built CI/CD pipelines in GitHub Actions for the reporting service
`;

const payload = () => ({
  lang: "en",
  page_format: "letter",
  candidate: { name: "Jane Doe", email: "jane.example", location: "Example City" },
  summary: "Analyst who builds CI/CD pipelines.",
  competencies: ["GitHub Actions", "Zorbflow Orchestration"],
  experience: [{ company: "Globex", role: "Analyst", location: "Remote", dates: "2020 - 2024", bullets: ["Built CI/CD pipelines in GitHub Actions for the reporting service"] }],
  skills: [{ category: "Tools", items: "GitHub Actions, Zorbflow" }],
});

async function build(askAi) {
  const dir = mkdtempSync(path.join(tmpdir(), "cv-repair-"));
  try {
    mkdirSync(path.join(dir, "config"), { recursive: true });
    writeFileSync(path.join(dir, "config", "profile.yml"), "name: Jane Doe\n");
    writeFileSync(path.join(dir, "cv.md"), CV_MD);
    const result = await materializeTailoredCv({
      envelope: { ok: true, kind: "json", format: "letter", payload: payload(), warnings: [] },
      coreRoot: CORE,
      dataRoot: dir,
      htmlPath: path.join(dir, ".career-ops-web", "pdf-tmp", "cv-web-001.html"),
      finalPdf: path.join(dir, "output", "cv.pdf"),
      askAi,
    });
    const { verifyFacts } = await import(pathToFileURL(path.join(CORE, "verify-cv-facts.mjs")).href);
    const verdict = verifyFacts(result.html, { sourcePaths: [path.join(dir, "cv.md")], configPath: path.join(dir, "config", "cv-facts.json") }).verdict;
    return { result, verdict };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("with no AI, the flagged tool is dropped and the CV passes the gate", async () => {
  const { result, verdict } = await build(null);
  assert.equal(result.ok, true, result.error);
  assert.notEqual(verdict, "block");
  assert.doesNotMatch(result.html, /Zorbflow/);
  assert.match(result.html, /GitHub Actions/);
  assert.ok(result.warnings.some((w) => /removed text cv\.md does not support/.test(w)));
});

test("an AI rewording that fixes the claim is used, and nothing is dropped", async () => {
  let prompt = "";
  const { result, verdict } = await build(async (p) => {
    prompt = p;
    const fixed = payload();
    fixed.competencies = ["GitHub Actions", "CI/CD pipelines"];
    fixed.skills = [{ category: "Tools", items: "GitHub Actions" }];
    return JSON.stringify(fixed);
  });
  assert.match(prompt, /zorbflow/i);
  assert.notEqual(verdict, "block");
  assert.match(result.html, /CI\/CD pipelines/);
  assert.ok(result.warnings.some((w) => /reworded/.test(w)));
  assert.ok(!result.warnings.some((w) => /removed text/.test(w)));
});

test("an AI reply that is not JSON falls through to dropping", async () => {
  const { result, verdict } = await build(async () => "sorry, I cannot");
  assert.notEqual(verdict, "block");
  assert.doesNotMatch(result.html, /Zorbflow/);
});

test("dropFlagged removes only the grouped item, not its siblings", () => {
  const p = { competencies: [], skills: [{ category: "Backends", items: "Python Backends (FastAPI, Django), Zorbflow" }] };
  dropFlagged(null, p, [{ kind: "tool", value: "zorbflow" }]);
  assert.equal(p.skills[0].items, "Python Backends (FastAPI, Django)");
});
