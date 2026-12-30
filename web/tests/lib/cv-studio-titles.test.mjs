// CV Studio title edits: headline, section, job role, project and degree titles.
// Run (from web/):  node --test tests/lib/cv-studio-titles.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBlocks, renderBlocks } from "../../src/lib/cv-studio/html-blocks.mjs";

const HTML = `<div class="header-title">Software Engineer</div>
<div class="section"><div class="section-title">Work Experience</div>
<div class="job"><div class="job-header"><span class="job-company">Acme</span></div><div class="job-role">AI Engineer</div><ul><li>Built X</li><li>Built Y</li></ul></div></div>
<div class="section"><div class="section-title">Education</div>
<div class="edu-item"><div class="edu-title">MSc. in Data Science <span class="edu-org">State University</span></div></div></div>`;
const view = (titles = {}) => ({ hidden: new Set(), order: {}, text: {}, titles });

test("titles are found in document order, with the job's company as context", () => {
  const { titles } = parseBlocks(HTML);
  assert.deepEqual(titles.map((t) => [t.kind, t.text]), [["headline", "Software Engineer"], ["section", "Work Experience"], ["role", "AI Engineer"], ["section", "Education"], ["education", "MSc. in Data Science"]]);
  assert.equal(titles.find((t) => t.kind === "role").context, "Acme");
});

test("edited titles render, everything else is byte for byte", () => {
  const tree = parseBlocks(HTML);
  assert.equal(renderBlocks(tree, view()), HTML);
  const id = (k) => tree.titles.find((t) => t.kind === k).id;
  const out = renderBlocks(tree, view({ [id("role")]: "AI & ML Engineer", [id("headline")]: "AI Engineer", [id("education")]: "MSc Data Science" }));
  assert.equal(out, HTML.replace(">Software Engineer<", ">AI Engineer<").replace(">AI Engineer</div><ul>", ">AI &amp; ML Engineer</div><ul>").replace("MSc. in Data Science <span", "MSc Data Science <span"));
});

test("a title edit survives reordering and hiding bullets", () => {
  const tree = parseBlocks(HTML);
  const role = tree.titles.find((t) => t.kind === "role");
  const item = tree.sections[0].items[0];
  const out = renderBlocks(tree, { hidden: new Set([item.bullets[0].id]), order: {}, text: {}, titles: { [role.id]: "Lead AI Engineer" } });
  assert.match(out, /job-role">Lead AI Engineer</);
  assert.doesNotMatch(out, /Built X/);
});

test("a typed title covers the job keyword it spells out, and only a whole one", async () => {
  const { buildStudioDoc, emptyEdits, resolveStudio } = await import("../../src/lib/cv-studio/studio.mjs");
  const tree = parseBlocks(HTML);
  const doc = buildStudioDoc({ tree, base: { entries: [], summary: null }, keywords: ["Data Engineer", "Lead"], sourceHash: "x", keywordsIn: () => [], itemText: () => "", fixedText: "" });
  const headline = tree.titles.find((t) => t.kind === "headline").id;
  const { coverage } = resolveStudio(doc, { ...emptyEdits("x"), titles: { [headline]: "Leading Data Engineer | Python" } });
  assert.deepEqual([coverage.present, coverage.missing], [["Data Engineer"], ["Lead"]]);
});
