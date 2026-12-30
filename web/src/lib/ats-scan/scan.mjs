// Turns a CV reading into what the Studio shows: which fields came out right,
// what the job asks for that the CV does not show, and the simulated scores.
import { htmlText } from "../cv-studio/html-blocks.mjs";
import { readCv } from "./read-cv.mjs";
import { scoreSystems } from "./score.mjs";

/**
 * @typedef {{ label: string, read: string, ok: boolean, note: string }} Field
 * @typedef {{ text: string, importance: string, status: "met" | "unclear" | "missing", evidence: string }} Requirement
 */

/** What a system documents about its own CV handling. Only facts from the linked pages. */
const SYSTEMS = {
  ashby: {
    name: "Ashby",
    about: "Ashby fills your profile from the file and makes its text searchable. Employers can turn on an AI review that marks each of their criteria as meets, does not meet or undecided. Automatic rejection rules look at your form answers, not at the CV.",
    source: "https://docs.ashbyhq.com/ai-assisted-application-review",
    fields: [],
  },
  personio: {
    name: "Personio",
    about: "If the employer turned on CV parsing, Personio's supplier Textkernel fills the fields marked “Personio” below. Recruiters see and filter on them.",
    source: "https://support.personio.de/hc/en-us/articles/360010193018-CV-parsing-for-candidate-profiles",
    fields: ["Name", "Email", "Phone", "Location", "Public profile", "Latest employer", "Latest job title", "Years of experience"],
  },
};
const NAMES = { greenhouse: "Greenhouse", lever: "Lever", workday: "Workday", taleo: "Taleo", successfactors: "SuccessFactors", icims: "iCIMS", join: "JOIN", smartrecruiters: "SmartRecruiters", recruitee: "Recruitee", workable: "Workable", teamtailor: "Teamtailor", bamboohr: "BambooHR" };

/** @param {string | null} vendor id from ats-vendor.mjs, or a plain host name */
export function systemOf(vendor) {
  if (vendor && Object.hasOwn(SYSTEMS, vendor)) return { id: vendor, ...SYSTEMS[vendor] };
  if (vendor && Object.hasOwn(NAMES, vendor)) return { id: vendor, name: NAMES[vendor], about: "", source: "", fields: [] };
  return { id: "", name: "", about: "The job link does not show which system this employer uses, so these are the checks that matter in any of them.", source: "", fields: [] };
}

/** The CV-match table every evaluation writes. @param {string} report @returns {Requirement[]} */
export function requirementsOf(report) {
  const table = /^\| *Requirement *\| *Importance *\| *Match *\|.*\n\|[-| :]+\|\n((?:\|.*(?:\n|$))+)/m.exec(report)?.[1] ?? "";
  const plain = (s = "") => s.replace(/\\\|/g, "|").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").trim();
  return table.split("\n").filter(Boolean).flatMap((line) => {
    const cells = line.split(/(?<!\\)\|/).slice(1, -1);
    if (cells.length < 3) return [];
    const [text, importance, match, , evidence] = cells.map(plain);
    const has = (mark) => match.includes(mark);
    const status = has("❌") && !has("✅") && !has("⚠") ? "missing" : has("❌") || has("⚠") ? "unclear" : has("✅") ? "met" : null;
    return status ? [{ text, importance: importance.replace(/\s*\(.*$/, "").toLowerCase(), status, evidence: evidence ?? "" }] : [];
  });
}

const RANK = ["critical", "high", "meaningful", "preferred"];
const rank = (r) => (RANK.indexOf(r.importance) + RANK.length + 1) % (RANK.length + 1);

const same = (a, b) => key(a) === key(b);
const key = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** What the CV really says, from the HTML its PDF was printed from. */
function writtenIn(html) {
  const pick = (part, cls) => htmlText(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</(?:span|div)>`).exec(part)?.[1] ?? "").trim();
  const jobs = html.split(/<div class="job">/).slice(1).map((part) => ({ company: pick(part, "job-company"), title: pick(part, "job-role"), dates: pick(part, "job-period") }));
  const degrees = html.split(/<div class="edu-item">/).length - 1;
  return { name: htmlText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "").trim(), phone: /href="tel:/.test(html), email: /href="mailto:/.test(html), jobs, degrees };
}

/** The CV on screen as the lines its PDF will hold, so an edit is scored before it is saved. @param {string} html */
export function linesOf(html) {
  return html
    .replace(/<(style|script|head)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<span class="job-period"/g, "\u0001$&")
    .split(/(?=<li\b)|<\/?(?:div|p|ul|ol|h[1-6]|section|br)\b[^>]*>|<\/li>/i)
    .map((part) => (/^<li\b/i.test(part) ? "• " : "") + htmlText(part).replace(/\s*\u0001\s*/g, "\t").trim())
    .filter((line) => line.replace("•", "").trim());
}

const span = (d) => `${d.start ?? "?"} to ${d.current ? "now" : d.end ?? "?"}`;

/** @returns {{ fields: Field[], jobs: { title: string, company: string, dates: string, ok: boolean, note: string }[], cv: ReturnType<typeof readCv> }} */
export function checkReading(pdf, html, now = new Date()) {
  const cv = readCv(pdf.lines, now);
  const wrote = writtenIn(html);
  /** @type {Field[]} */
  const fields = [];
  const add = (label, read, ok = Boolean(read), note = "") => fields.push({ label, read: String(read), ok, note: ok ? "" : note });
  const c = cv.contact;
  add("Name", c.name, Boolean(c.name) && (!wrote.name || same(c.name, wrote.name)), c.name ? `The CV says ${wrote.name}.` : "No name was found at the top.");
  add("Email", c.email, Boolean(c.email), wrote.email ? "It is on the CV but was not read." : "This CV has no email address.");
  add("Phone", c.phone, Boolean(c.phone), wrote.phone ? "It is on the CV but was not read." : "This CV has no phone number.");
  add("Location", c.location, Boolean(c.location), "No city was found next to your contact details.");
  add("Public profile", c.linkedin || c.website || c.github, undefined, "No LinkedIn or website link was found.");
  const known = wrote.jobs.some((j) => j.company);
  const jobs = cv.jobs.map((j) => {
    const match = wrote.jobs.find((w) => same(w.company, j.company) && (!w.title || same(w.title, j.title)));
    const ok = known ? Boolean(match) : Boolean(j.title && j.company);
    return { title: j.title, company: j.company, dates: span(j.dates), ok, note: ok ? "" : "The job title or company was not read as you wrote it." };
  });
  for (const w of known ? wrote.jobs : []) {
    if (!jobs.some((j) => same(j.company, w.company))) jobs.push({ title: w.title, company: w.company, dates: w.dates, ok: false, note: "This job was not read." });
  }
  add("Latest job title", cv.latest?.title ?? "", undefined, "No job title was read.");
  add("Latest employer", cv.latest?.company ?? "", undefined, "No employer was read.");
  add("Years of experience", cv.years ? String(cv.years) : "", undefined, "No job dates were read.");
  const readJobs = jobs.filter((j) => j.ok).length;
  add("Jobs", jobs.length ? `${readJobs} of ${jobs.length}` : "", jobs.length > 0 && readJobs === jobs.length, "Some jobs were not read as written.");
  add("Education", cv.education.map((e) => e.text.replace(e.dates?.raw ?? "", "").trim()).join("; "), cv.education.length > 0, "No degree was read.");
  add("Skills", cv.skills.length ? `${cv.skills.length} skills` : "", undefined, "No Skills section was read.");
  add("Languages", cv.languages.join(", "), undefined, "No Languages section was read.");
  const layout = [
    !pdf.text.trim() && "The PDF holds no text, only a picture of it.",
    pdf.columns && "The text sits in two columns, which can be read out of order.",
    pdf.tables && "Part of the CV is laid out as a table.",
    pdf.images && "The PDF contains a picture. Text inside pictures is not read.",
    pdf.pages > 2 && `The CV has ${pdf.pages} pages.`,
  ].filter(Boolean);
  add("Layout", layout.length ? "" : `One column, ${pdf.pages} ${pdf.pages === 1 ? "page" : "pages"}, plain text`, !layout.length, layout.join(" "));
  return { fields, jobs, cv };
}

/**
 * @param {object} input
 * @param {import("./read-cv.mjs").PdfReading} input.pdf
 * @param {string} input.html      The HTML the PDF was printed from.
 * @param {string} input.report
 * @param {string | null} input.vendor
 * @param {{ present: string[], missing: string[] }} input.coverage
 * @param {number} input.exact     How many present keywords use the ad's exact wording.
 * @param {(keyword: string, text: string) => number} input.keywordCount
 * @param {string[] | null} [input.screen]  The lines on screen when they differ from the PDF. They are what is scored.
 */
export function scan({ pdf, html, report, vendor, coverage, exact, keywordCount, screen = null }) {
  const { fields, jobs, cv: printed } = checkReading(pdf, html);
  const cv = screen ? readCv(screen) : printed;
  const requirements = requirementsOf(report);
  const total = coverage.present.length + coverage.missing.length;
  const sections = cv.sections.map((s) => s.type);
  if (cv.contact.email && cv.contact.phone) sections.unshift("contact");
  const heavy = requirements.filter((r) => r.importance === "critical" || r.importance === "high").map((r) => r.text);
  return {
    system: systemOf(vendor),
    fields,
    jobs,
    met: requirements.filter((r) => r.status === "met").length,
    open: requirements.filter((r) => r.status !== "met").sort((a, b) => rank(a) - rank(b) || Number(a.status !== "missing") - Number(b.status !== "missing")),
    mustHave: coverage.missing.filter((k) => heavy.some((text) => keywordCount(k, text) > 0)),
    scores: scoreSystems({
      keywords: total ? (coverage.present.length / total) * 100 : null,
      exactKeywords: total ? (exact / total) * 100 : null,
      sections,
      bullets: cv.jobs.flatMap((j) => j.bullets),
      educationText: cv.educationText,
      text: screen ? screen.join("\n") : pdf.text,
      skills: cv.skills.length,
      pages: pdf.pages,
      columns: pdf.columns,
      tables: pdf.tables,
      images: pdf.images,
    }),
  };
}
