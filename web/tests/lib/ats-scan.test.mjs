// The ATS scan: jobs are found without blank lines, a misread or absent field
// is reported, and "missing" comes from the evaluation, not from every word.
import test from "node:test";
import assert from "node:assert/strict";
import { contactOf, dateRange, jobsOf, readCv, yearsWorked } from "../../src/lib/ats-scan/read-cv.mjs";
import { checkReading, linesOf, requirementsOf, scan, systemOf } from "../../src/lib/ats-scan/scan.mjs";

const LINES = [
  "Ada Example",
  "Senior Engineer | Python, TypeScript & AI",
  "+49 170 0000000 | ada@example.com | linkedin.com/in/ada-example | ada.example.com | Berlin, Germany",
  "PROFESSIONAL SUMMARY",
  "Engineer who worked with 3 teams in 2023-2024 on pricing.",
  "WORK EXPERIENCE",
  "Northwind GmbH\tJuly 2024-December 2026",
  "AI Engineer\tBerlin, DE",
  "Cut response time by 35% by moving the pricing calculations of the whole company into one",
  "event-driven service.",
  "Enabled 40 users to edit rules.",
  "Contoso\tJanuary 2023-June 2024",
  "Software Engineer",
  "Built the order ledger.",
  "EDUCATION",
  "MSc. in Physics Example University\t2020-2022",
  "Master's thesis on tides",
  "SKILLS",
  "Languages:Python, Go",
  "LANGUAGES",
  "English (C2) • French (B1)",
];
const HTML = `<h1>Ada Example</h1><a href="tel:1">1</a><a href="mailto:ada@example.com">x</a>
<div class="job"><span class="job-company">Northwind GmbH</span><span class="job-period">x</span><div class="job-role">AI Engineer</div></div>
<div class="job"><span class="job-company">Contoso</span><span class="job-period">x</span><div class="job-role">Software Engineer</div></div>
<div class="edu-item"></div>`;
const PDF = { lines: LINES, text: LINES.join("\n"), pages: 1, columns: false, tables: false, images: false };
const REPORT = `| Requirement | Importance | Match | JD signal | Evidence / gap |
|---|---|---|---|---|
| Python services | critical (stated) | ✅ Strong | first line | \`cv.md:4\` — fine |
| French C1 | preferred (stated) | ❌ Missing | last line | B1 only |
| Go and Git | high (structural) | ⚠️ Partial | skills \\| tools | Git is not documented |
| Visa | high (stated) | ➖ N/A | - | - |
`;
const count = (k, text) => (text.toLowerCase().includes(k.toLowerCase()) ? 1 : 0);

test("jobs, dates and wrapped bullets are read without blank lines", () => {
  const cv = readCv(LINES);
  assert.deepEqual(cv.jobs.map((j) => [j.title, j.company, j.dates.start, j.dates.end, j.bullets.length]), [
    ["AI Engineer", "Northwind GmbH", "2024-07", "2026-12", 2],
    ["Software Engineer", "Contoso", "2023-01", "2024-06", 1],
  ]);
  assert.equal(cv.years, 4);
  assert.deepEqual(cv.skills, ["Python", "Go"]);
  assert.equal(cv.languages.length, 2);
  assert.equal(cv.education.length, 1);
});

test("a headline is not taken for the location", () => {
  const c = contactOf(LINES.slice(0, 3));
  assert.equal(c.location, "Berlin, Germany");
  assert.equal(c.website, "ada.example.com");
  assert.equal(c.name, "Ada Example");
});

test("German headings, months and an open end are read", () => {
  const cv = readCv(["Ada Example", "BERUFSERFAHRUNG", "Contoso\tMärz 2024 – heute", "Softwareentwickler", "Baute den Dienst."]);
  assert.deepEqual(cv.jobs[0].dates, { start: "2024-03", end: null, current: true });
  assert.equal(cv.jobs[0].title, "Softwareentwickler");
  assert.equal(dateRange("05/2023 bis 12/2024")?.start, "2023-05");
});

test("overlapping jobs count once", () => {
  const job = (start, end) => ({ ...jobsOf([`A\t${start}-${end}`])[0] });
  assert.equal(yearsWorked([job("January 2020", "December 2021"), job("June 2021", "December 2022")]), 3);
});

test("a field the PDF lacks is a problem, and so is a job read wrong", () => {
  assert.deepEqual(checkReading(PDF, HTML).fields.filter((f) => !f.ok), []);
  const noPhone = LINES.map((l) => l.replace("+49 170 0000000 | ", ""));
  const phone = checkReading({ ...PDF, lines: noPhone }, HTML.replace(/<a href="tel.*?<\/a>/, "")).fields.find((f) => f.label === "Phone");
  assert.deepEqual([phone.ok, phone.note], [false, "This CV has no phone number."]);
  const wrong = checkReading(PDF, HTML.replace("Contoso", "Fabrikam"));
  assert.equal(wrong.fields.find((f) => f.label === "Jobs").ok, false);
  assert.ok(wrong.jobs.some((j) => j.company === "Fabrikam" && !j.ok));
});

test("requirements come from the evaluation, hardest gaps first", () => {
  assert.deepEqual(requirementsOf(REPORT).map((r) => r.status), ["met", "missing", "unclear"]);
  const s = scan({ pdf: PDF, html: HTML, report: REPORT, vendor: "ashby", coverage: { present: ["Python"], missing: ["Kubernetes", "Git"] }, exact: 1, keywordCount: count });
  assert.deepEqual([s.met, s.open.map((r) => r.text)], [1, ["Go and Git", "French C1"]]);
  assert.deepEqual(s.mustHave, ["Git"]);
  assert.ok(s.scores.every((x) => x.score >= 0 && x.score <= 100 && x.parts.keywords === 33));
});

test("Ashby and Personio get their documented behaviour and never a score", () => {
  const scored = scan({ pdf: PDF, html: HTML, report: "", vendor: "", coverage: { present: [], missing: [] }, exact: 0, keywordCount: count }).scores.map((s) => s.id);
  assert.ok(!scored.includes("ashby") && !scored.includes("personio"));
  const labels = checkReading(PDF, HTML).fields.map((f) => f.label);
  for (const f of systemOf("personio").fields) assert.ok(labels.includes(f), f);
  assert.equal(systemOf("jobs.example.com").name, "");
});

test("an unsaved bullet changes the score, the fields stay those of the PDF", () => {
  const html = (bullets) => `<head><style>.x{}</style></head><h1>Ada Example</h1><div class="contact-row"><a>+49 170 0000000</a> <a>ada@example.com</a></div>
    <div class="section-title">Work Experience</div><div class="job"><div class="job-header"><span class="job-company">Contoso</span>
    <span class="job-period">January 2023-June 2024</span></div><div class="job-role">Software Engineer</div><ul>${bullets.map((b) => `<li>${b}</li>`).join("")}</ul></div>
    <div class="section-title">Skills</div><div class="skill-item"><span class="skill-category">Languages: </span>Python, Go</div>`;
  const run = (bullets) => scan({ pdf: PDF, html: HTML, report: "", vendor: "", coverage: { present: [], missing: [] }, exact: 0, keywordCount: count, screen: bullets && linesOf(html(bullets)) });
  const cv = readCv(linesOf(html(["Built the ledger", "Cut costs by 20%"])));
  assert.deepEqual(cv.jobs.map((j) => [j.title, j.company, j.dates.end, j.bullets]), [["Software Engineer", "Contoso", "2024-06", ["Built the ledger", "Cut costs by 20%"]]]);
  assert.deepEqual(cv.skills, ["Python", "Go"]);
  const numbers = (bullets) => run(bullets).scores[0].parts.numbers;
  assert.deepEqual([numbers(["Built the ledger"]), numbers(["Built the ledger", "Cut costs by 20%"])], [0, 50]);
  assert.deepEqual(run(["Built the ledger"]).fields, run(null).fields);
});
