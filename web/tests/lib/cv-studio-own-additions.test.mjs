// The user's own bullets and keywords: added in the Studio, shown in the
// preview HTML, counted by the coverage meter, and kept stable on removal.

import test from "node:test";
import assert from "node:assert/strict";
import { parseBlocks, renderBlocks } from "../../src/lib/cv-studio/html-blocks.mjs";
import { buildStudioDoc, emptyEdits, extraId, parseEdits, resolveStudio, studioReducer } from "../../src/lib/cv-studio/studio.mjs";

const HTML = `<html><body>
<div class="section"><div class="section-title">Core Competencies</div><div class="competencies-grid"><span class="competency-tag">Python</span> <span class="competency-tag">AWS</span></div></div>
<div class="section"><div class="section-title">Work Experience</div><div class="job"><div class="job-header"><span class="job-company">Acme</span></div><ul>
  <li>Built the data pipeline</li>
</ul></div></div>
</body></html>`;

const KEYWORDS = ["Python", "AWS", "CI/CD", "on-call"];

function setup() {
  const tree = parseBlocks(HTML);
  const keywordsIn = (t) => KEYWORDS.filter((k) => t.toLowerCase().includes(k.toLowerCase()));
  const doc = buildStudioDoc({ tree, base: { summary: null, entries: [] }, keywords: KEYWORDS, sourceHash: "h", keywordsIn, itemText: () => "", fixedText: "" });
  return { tree, doc };
}

test("added keyword and bullet render, count toward coverage, and survive a save round-trip", () => {
  const { tree, doc } = setup();
  const comp = doc.sections.find((s) => s.kind === "competencies");
  const job = doc.sections.find((s) => s.kind === "experience").items[0];
  let edits = emptyEdits("h");
  edits = studioReducer(edits, { type: "add", parent: comp.id, text: "CI/CD", keywords: ["CI/CD"] }, doc);
  edits = studioReducer(edits, { type: "add", parent: job.id, text: "Carried the on-call pager & fixed alerts", keywords: ["on-call"] }, doc);

  const r = resolveStudio(doc, edits);
  assert.ok(r.coverage.present.includes("CI/CD") && r.coverage.present.includes("on-call"), JSON.stringify(r.coverage));
  const html = renderBlocks(tree, r.view, { added: r.added, tags: r.tags });
  assert.match(html, /<span class="competency-tag">AWS<\/span> <span class="competency-tag">CI\/CD<\/span>/);
  assert.match(html, /<li>Carried the on-call pager &amp; fixed alerts<\/li>/);

  const parsed = parseEdits(JSON.parse(JSON.stringify(edits)), "h");
  assert.deepEqual(parsed.edits.extra, edits.extra);
});

test("removing an addition keeps later ids stable and drops it from the HTML", () => {
  const { tree, doc } = setup();
  const job = doc.sections.find((s) => s.kind === "experience").items[0];
  let edits = emptyEdits("h");
  edits = studioReducer(edits, { type: "add", parent: job.id, text: "First", keywords: [] }, doc);
  edits = studioReducer(edits, { type: "add", parent: job.id, text: "Second", keywords: [] }, doc);
  edits = studioReducer(edits, { type: "remove", parent: job.id, index: 0 }, doc);
  const r = resolveStudio(doc, edits);
  assert.deepEqual(r.added[job.id].map((a) => a.id), [extraId(job.id, 1)]);
  const html = renderBlocks(tree, r.view, { added: r.added, tags: r.tags });
  assert.doesNotMatch(html, /First/);
  assert.match(html, /<li>Second<\/li>/);
  // Blank text is ignored, and a removed-only state counts as untouched for Reset.
  assert.equal(studioReducer(edits, { type: "add", parent: job.id, text: "   ", keywords: [] }, doc), edits);
});

test("set replaces the text of a live addition only", () => {
  const { doc } = setup();
  const job = doc.sections.find((s) => s.kind === "experience").items[0];
  let edits = studioReducer(emptyEdits("h"), { type: "add", parent: job.id, text: "did on-call", keywords: ["on-call"] }, doc);
  edits = studioReducer(edits, { type: "set", parent: job.id, index: 0, text: "Handled on-call rotation", keywords: ["on-call"] }, doc);
  assert.equal(edits.extra[job.id][0].text, "Handled on-call rotation");
  const removed = studioReducer(edits, { type: "remove", parent: job.id, index: 0 }, doc);
  assert.equal(studioReducer(removed, { type: "set", parent: job.id, index: 0, text: "back", keywords: [] }, doc), removed);
});
