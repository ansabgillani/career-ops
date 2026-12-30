// One Skills section: competencies fold into it, and an added keyword is sorted
// into the row it fits, shown there, movable, and undone in one step.
import test from "node:test";
import assert from "node:assert/strict";
import { htmlText, parseBlocks, renderBlocks } from "../../src/lib/cv-studio/html-blocks.mjs";
import { buildStudioDoc, emptyEdits, parseEdits, placeKeyword, resolveStudio, studioReducer } from "../../src/lib/cv-studio/studio.mjs";
import { foldCompetencies, pickRow } from "../../src/lib/cv-studio/skill-rows.mjs";

const ROWS = [
  { id: "lang", label: "Languages", items: ["Python", "TypeScript", "SQL"] },
  { id: "ai", label: "AI & LLMs", items: ["RAG", "LangGraph", "OpenAI API"] },
  { id: "back", label: "Backend & Databases", items: ["FastAPI", "PostgreSQL", "Redis"] },
  { id: "cloud", label: "Cloud & Delivery", items: ["AWS", "Docker", "Kubernetes"] },
  { id: "spoken", label: "", items: ["English (Fluent, C2)", "Spanish (Basic / B1)"] },
];

test("a keyword goes to the row it fits", () => {
  const want = { Go: "lang", "Prompt engineering": "ai", "Secure tool calling": "ai", MySQL: "back", "Event-driven architecture": "back", Terraform: "cloud", "CI/CD": "cloud", French: "spoken" };
  for (const [k, id] of Object.entries(want)) assert.deepEqual(pickRow(k, ROWS), { id, row: null }, k);
});

test("a kind of skill the CV has no row for opens one, until the section has six", () => {
  assert.deepEqual(pickRow("Technical leadership", ROWS), { id: null, row: "Engineering Practices" });
  assert.deepEqual(pickRow("Production monitoring", ROWS), { id: null, row: "Testing & Observability" });
  const six = [...ROWS, { id: "a", label: "Frontend", items: ["React"] }, { id: "b", label: "Testing", items: ["pytest"] }];
  assert.equal(pickRow("Technical leadership", six).id, "b");
  // A full section never parks a stray keyword among the coding tools.
  const tools = [...six.slice(0, 6), { id: "tools", label: "AI coding tools", items: ["Cursor", "Claude Code"] }];
  assert.notEqual(pickRow("PII detection", tools).id, "tools");
  assert.equal(pickRow("Codex", tools).id, "tools");
});

test("competencies fold into skills without repeating or losing one", () => {
  const p = { competencies: ["Docker & Kubernetes", "LLM and RAG", "Semantic search", "Fluent English"], languages: ["English (C2)"], skills: [{ category: "AI & LLMs", items: "RAG, LangGraph" }, { category: "Cloud", items: ["Docker", "Kubernetes"] }] };
  foldCompetencies(p);
  assert.deepEqual(p.skills, [{ category: "AI & LLMs", items: ["RAG", "LangGraph", "Semantic search"] }, { category: "Cloud", items: ["Docker", "Kubernetes"] }]);
  assert.equal("competencies" in p, false);
});

const HTML = `<html><body>
<div class="section"><div class="section-title">Core Competencies</div><div class="competencies-grid"><span class="competency-tag">Python</span> <span class="competency-tag">Terraform</span></div></div>
<div class="section"><div class="section-title">Skills</div><div class="skills-grid">
  <div class="skill-item"><span class="skill-category">Languages: </span>Python, SQL</div>
  <div class="skill-item"><span class="skill-category">Cloud: </span>AWS (S3, EC2)</div>
</div></div>
<div class="section"><div class="section-title">Languages</div><div class="skills-grid"><div class="skill-item">English (Fluent, C2) &bull; Spanish (A2)</div></div></div>
</body></html>`;
const KEYWORDS = ["Python", "Terraform", "Kubernetes", "Scrum"];

function setup() {
  const tree = parseBlocks(HTML);
  const items = new Map(tree.sections.flatMap((s) => s.items.map((i) => [i.id, i])));
  const doc = buildStudioDoc({ tree, base: { summary: null, entries: [] }, keywords: KEYWORDS, sourceHash: "h", keywordsIn: (t) => KEYWORDS.filter((k) => t.includes(k)), itemText: (id) => htmlText(HTML.slice(items.get(id).start, items.get(id).end)), fixedText: "" });
  const add = (edits, text) => studioReducer(edits, { type: "add", ...placeKeyword(doc, edits, text), text, keywords: [text] }, doc);
  const show = (edits) => { const r = resolveStudio(doc, edits); return { r, html: renderBlocks(tree, r.view, { added: r.added, tags: r.tags }) }; };
  return { doc, add, show };
}

test("the Studio lists a row's entries without markup", () => {
  assert.deepEqual(setup().doc.sections[2].items[0].skills, ["English (Fluent, C2)", "Spanish (A2)"]);
});

test("added keywords print in their rows, new rows included, and survive a reload", () => {
  const { doc, add, show } = setup();
  let edits = ["Kubernetes", "Scrum", "Code reviews", "French (B1)"].reduce(add, emptyEdits("h"));
  edits = parseEdits(JSON.parse(JSON.stringify(edits)), "h").edits;
  const { r, html } = show(edits);
  assert.match(html, /Cloud: <\/span>AWS \(S3, EC2\), Kubernetes<\/div>/);
  assert.match(html, /<div class="skill-item"><span class="skill-category">Engineering Practices:<\/span> Scrum, Code reviews<\/div>/);
  assert.match(html, /Spanish \(A2\) &bull; French \(B1\)<\/div>/);
  assert.ok(r.coverage.present.includes("Kubernetes") && r.coverage.present.includes("Scrum"));

  // Moved by hand to another row, then removed.
  const section = doc.sections.find((s) => s.title === "Skills");
  const moved = studioReducer(edits, { type: "refile", parent: section.id, index: 0, to: { parent: section.items[1].id } }, doc);
  assert.match(show(moved).html, /AWS \(S3, EC2\), Kubernetes, Scrum<\/div>/);
});

test("merging Core Competencies hides the grid and keeps what Skills did not say", () => {
  const { doc, show } = setup();
  const grid = doc.sections[0];
  const edits = studioReducer(emptyEdits("h"), { type: "merge-tags", section: grid.id }, doc);
  const { r, html } = show(edits);
  assert.doesNotMatch(html, /Core Competencies|competency-tag/);
  assert.match(html, /AWS \(S3, EC2\), Terraform<\/div>/);
  assert.equal(html.match(/Python/g).length, 1);
  assert.deepEqual(r.coverage.present, ["Python", "Terraform"]);
  assert.equal(studioReducer(edits, { type: "merge-tags", section: grid.id }, doc), edits, "a second merge does nothing");
});
