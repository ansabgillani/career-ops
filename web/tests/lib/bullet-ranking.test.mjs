import { test } from "node:test";
import assert from "node:assert/strict";
import { applyRanking, bulletList, rankingRows } from "../../src/lib/bullet-ranking.mjs";

const base = {
  summary: null,
  entries: [
    { company: "Globex GmbH", bullets: [
      "Integrated LLM agents with a rules engine, raising answer quality by 12%.",
      "Built a booking assistant that staff configure in plain language.",
      "Reduced CI run time from 30 to 10 minutes by running tests in parallel.",
    ] },
    { company: "Initech (Acme Group)", bullets: ["Reduced checkout latency by 20% with a queue.", "Trained new starters."] },
  ],
};
const score = (id, n, extra = {}) => ({ id, score: n, need: "LLM agents", why: "shows it", ...extra });
const run = (bullets, scores) => applyRanking({ bullet_scores: scores, experience: [{ company: "Globex GmbH", bullets }] }, base);

test("the list gives every cv.md bullet an id", () => {
  const list = bulletList(base);
  assert.match(list, /^R1\.1 \[Globex GmbH\] Integrated LLM agents/m);
  assert.match(list, /^R2\.2 \[Initech \(Acme Group\)\] Trained new starters\.$/m);
  assert.equal(list.split("\n").length, 5);
});

test("a measured CI bullet loses its place to a more relevant bullet without a number", () => {
  const { payload, warnings } = run(
    [{ from: "R1.3", text: "Cut CI time from 30 to 10 minutes." }, { from: "R1.1", text: "Raised answer quality by 12%." }],
    [score("R1.1", 95), score("R1.2", 80), score("R1.3", 20)],
  );
  assert.deepEqual(payload.experience[0].bullets, ["Raised answer quality by 12%.", base.entries[0].bullets[1]]);
  assert.equal(payload.bullet_scores, undefined);
  assert.match(warnings.join("\n"), /20.*80/s);
});

test("bullets are printed in score order", () => {
  const { payload } = run([{ from: "R1.2", text: "b" }, { from: "R1.1", text: "a" }], [score("R1.1", 95), score("R1.2", 80), score("R1.3", 20)]);
  assert.deepEqual(payload.experience[0].bullets, ["a", "b"]);
});

test("a close score does not force a swap, and a repeat of a project result can be left out", () => {
  const near = run([{ from: "R1.2", text: "b" }], [score("R1.1", 84), score("R1.2", 80)]);
  assert.deepEqual(near.payload.experience[0].bullets, ["b"]);
  const repeat = run([{ from: "R1.2", text: "b" }], [score("R1.1", 95, { skip: "told in the project" }), score("R1.2", 80)]);
  assert.deepEqual(repeat.payload.experience[0].bullets, ["b"]);
});

test("a score that names no job requirement is capped", () => {
  const { payload, rows } = run([{ from: "R1.3", text: "ci" }], [score("R1.3", 90, { need: "" }), score("R1.2", 60)]);
  assert.deepEqual(payload.experience[0].bullets, [base.entries[0].bullets[1]]);
  assert.equal(rows.find((r) => r.text === base.entries[0].bullets[2]).score, 40);
});

test("plain string bullets are matched to cv.md by wording", () => {
  const { payload } = run(
    ["Reduced CI run time from 30 to 10 minutes by running tests in parallel", "Built a booking assistant that staff configure in plain language"],
    [score("R1.1", 50), score("R1.2", 80), score("R1.3", 47)],
  );
  assert.match(payload.experience[0].bullets[0], /^Built a booking assistant/);
});

test("without scores the bullets stay and the run says so", () => {
  const { payload, rows, warnings } = run([{ from: "R1.2", text: "b" }, "a"], undefined);
  assert.deepEqual(payload.experience[0].bullets, ["b", "a"]);
  assert.deepEqual(rows, []);
  assert.match(warnings[0], /not ranked/i);
});

test("junk ids, scores and bullets do not break the CV", () => {
  const { payload } = run([{ from: "R9.9", text: "x" }, null, { from: "R1.1" }, { from: "R1.1", text: "a" }], [null, { id: "R9.9", score: 5 }, score("R1.1", "abc"), score("R1.2", 500)]);
  assert.ok(payload.experience[0].bullets.every((b) => typeof b === "string" && b));
});

test("rows say which bullets were used, best first inside a role", () => {
  const { rows } = run([{ from: "R1.1", text: "a" }], [score("R1.3", 20), score("R1.1", 95)]);
  assert.deepEqual(rows.map((r) => [r.score, r.used]), [[95, true], [20, false]]);
  assert.deepEqual(rankingRows({ v: 1, rows: [...rows, { text: 3 }, null] }).length, 2);
  assert.deepEqual(rankingRows("junk"), []);
});

// The parts around the ranking: the prompt that asks for it, the build that applies it, the Studio that shows it.
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPrompt } from "../../src/lib/run-prompts.mjs";
import { materializeTailoredCv } from "../../src/lib/cv-from-json.mjs";
import { buildStudioDoc, restoredBullet } from "../../src/lib/cv-studio/studio.mjs";
import { parseBaseCv } from "../../src/lib/cv-studio/base-cv.mjs";
import * as cvMarkdown from "../../../lib/cv-markdown.mjs";

const CORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

test("the pdf prompt lists the bullets to score and no longer prefers measured ones", () => {
  const prompt = buildPrompt({ kind: "pdf", input: "12", memory: "", today: "2026-12-28", rankableBullets: bulletList(base) });
  assert.match(prompt, /^R1\.3 \[Globex GmbH\] Reduced CI/m);
  assert.match(prompt, /bullet_scores/);
  assert.match(prompt, /score 40 at most/);
  assert.doesNotMatch(prompt, /state a measured result first/);
  assert.doesNotMatch(buildPrompt({ kind: "pdf", input: "12", memory: "", today: "2026-12-28" }), /bullet_scores/);
});

test("the built CV follows the scores and returns them", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "rank-"));
  try {
    writeFileSync(path.join(root, "cv.md"), "## Experience\n\n### Globex -- Remote\n\n**Analyst**\n2020 - 2024\n\n- Reduced CI time by 60%\n- Built search\n  for learners\n");
    const built = await materializeTailoredCv({
      envelope: { kind: "json", format: "a4", payload: {
        bullet_scores: [{ id: "R1.1", need: "CI", score: 25, why: "tooling" }, { id: "R1.2", need: "Search", score: 90, why: "main duty" }],
        lang: "en", candidate: { name: "Jane Doe", email: "jane.example" }, summary: "Analyst.",
        experience: [{ company: "Globex", role: "Analyst", dates: "2020 - 2024", bullets: [{ from: "R1.1", text: "Reduced CI time by 60%" }] }],
      } },
      coreRoot: CORE, dataRoot: root, htmlPath: path.join(root, "cv.html"), finalPdf: path.join(root, "cv.pdf"),
    });
    assert.equal(built.ok, true, built.error);
    assert.match(built.html, /Built search for learners/);
    assert.doesNotMatch(built.html, /Reduced CI time|bullet_scores|R1\.1/);
    assert.deepEqual(built.ranking.map((r) => [r.score, r.used]), [[90, true], [25, false]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the Studio carries a score on used and left-out bullets", () => {
  const item = { id: "s0i0", kind: "entry", label: "Globex", bullets: [{ id: "s0i0b0", text: "Built search for learners" }] };
  const doc = buildStudioDoc({
    tree: { sections: [{ id: "s0", title: "Experience", kind: "experience", items: [item] }] },
    base: parseBaseCv("## Experience\n\n### Globex\n\n- Reduced CI time by 60%\n- Built search\n  for learners\n", cvMarkdown),
    keywords: [], sourceHash: "x", keywordsIn: () => [], itemText: () => "", fixedText: "",
    rankOf: (company, text) => (company === "Globex" ? { score: /search/.test(text) ? 90 : 25, need: "", why: "" } : undefined),
  });
  const [got] = doc.sections[0].items;
  assert.equal(got.bullets[0].rank.score, 90);
  assert.equal(got.restorable[0].rank.score, 25);
  assert.equal(restoredBullet(got, 0).rank.score, 25);
});
