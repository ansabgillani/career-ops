// What an applicant tracking system can read from a CV PDF. No AI, no network.
//
// Adapted from ats-screener (MIT, see LICENSE-ats-screener.txt). Changed here:
// spaces the PDF holds are kept, jobs split without blank lines, German
// headings and months are known, and contact details may sit on one line.

const loadPdfJs = () => import("pdfjs-dist/legacy/build/pdf.mjs");

/**
 * @typedef {{ start: string | null, end: string | null, current: boolean }} DateRange
 * @typedef {{ title: string, company: string, location: string, dates: DateRange, bullets: string[] }} ReadJob
 * @typedef {{ lines: string[], text: string, pages: number, columns: boolean, tables: boolean, images: boolean }} PdfReading
 */

/** @param {ArrayBuffer | Uint8Array} bytes @returns {Promise<PdfReading>} */
export async function readPdf(bytes, load = loadPdfJs) {
  const pdfjs = await load();
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const items = [];
    let images = false;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      for (const it of (await page.getTextContent()).items) {
        if ("str" in it && it.str) items.push({ text: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height, page: p });
      }
      images ||= await hasPicture(page, pdfjs.OPS);
      page.cleanup();
    }
    const words = items.filter((i) => i.text.trim());
    const lines = toLines(items);
    return { lines, text: lines.join("\n"), pages: pdf.numPages, columns: hasColumns(words), tables: hasTable(words), images };
  } finally {
    await task.destroy().catch(() => {});
  }
}

async function hasPicture(page, OPS) {
  const ops = await page.getOperatorList();
  return ops.fnArray.some((fn, i) => {
    if (fn !== OPS.paintImageXObject) return false;
    const [, w, h] = ops.argsArray[i] ?? [];
    return !(w <= 50 || h <= 50); // tiny ones are glyphs and icons
  });
}

/** Text items on one height make a line. A wide gap becomes a tab, so a date on the right stays apart from the company on the left. */
function toLines(items) {
  const sorted = [...items].sort((a, b) => a.page - b.page || (Math.abs(a.y - b.y) > 3 ? b.y - a.y : a.x - b.x));
  const rows = [];
  for (const it of sorted) {
    const row = rows.at(-1);
    if (row && row[0].page === it.page && Math.abs(row.at(-1).y - it.y) <= 3) row.push(it);
    else rows.push([it]);
  }
  return rows
    .map((row) => {
      let out = "";
      let end = null;
      for (const it of row.sort((a, b) => a.x - b.x)) {
        const size = it.h || 9;
        const gap = end === null ? 0 : it.x - end;
        if (!it.text.trim()) {
          out += gap + it.w > size * 3 ? "\t" : " ";
        } else {
          if (gap > size * 3) out += "\t";
          else if (gap > size * 0.5) out += " ";
          out += it.text;
        }
        end = Math.max(end ?? -Infinity, it.x + it.w);
      }
      return out.replace(/ *\t[ \t]*/g, "\t").replace(/ {2,}/g, " ").trim();
    })
    .filter(Boolean);
}

function hasColumns(items) {
  if (items.length < 20) return false;
  const counts = new Map();
  for (const i of items) {
    const x = Math.round(i.x / 10) * 10;
    counts.set(x, (counts.get(x) ?? 0) + 1);
  }
  // A second column holds a good share of the text. Dates and places set on the right do not.
  const xs = [...counts].filter(([, c]) => c > items.length * 0.2).map(([x]) => x).sort((a, b) => a - b);
  return xs.some((x, i) => i > 0 && x - xs[i - 1] > 150);
}

function hasTable(items) {
  const rows = new Map();
  for (const i of items) {
    const key = `${i.page}:${Math.round(i.y / 3)}`;
    rows.set(key, [...(rows.get(key) ?? []), i]);
  }
  let found = 0;
  for (const row of rows.values()) {
    row.sort((a, b) => a.x - b.x);
    if (row.filter((it, i) => i > 0 && it.x - (row[i - 1].x + row[i - 1].w) > 30).length >= 2) found++;
  }
  return found >= 3;
}

/** @type {Record<string, RegExp>} */
const HEADINGS = {
  summary: /^(summary|profile|about( me)?|objective|(professional|career|executive) summary|personal statement|(kurz)?profil|über mich|zusammenfassung)$/i,
  experience: /^((work|professional|relevant) experience|experience|employment( history)?|(work|career) history|berufserfahrung|(beruflicher )?werdegang|praxiserfahrung)$/i,
  education: /^(education|academic background|educational background|(academic )?qualifications|ausbildung|bildung(sweg)?|studium|akademischer werdegang)$/i,
  skills: /^((technical |key )?skills|(core )?competenc(ies|es)|areas? of expertise|technologies|tools? (&|and) technologies|(fach)?kenntnisse|(technische )?fähigkeiten|kompetenzen|skills (&|and|und) .{3,20})$/i,
  projects: /^((personal|academic|notable|selected|key|side) )?projects$|^(ausgewählte )?projekte$/i,
  certifications: /^((professional )?certifications?|licenses?( (&|and) certifications?)?|zertifikate|zertifizierungen|weiterbildung(en)?)$/i,
  languages: /^(languages?|language (proficiency|skills)|sprachen|sprachkenntnisse)$/i,
  awards: /^(awards?|honou?rs?( (&|and) awards?)?|achievements?|auszeichnungen)$/i,
  publications: /^(publications?|research|papers?|publikationen|veröffentlichungen)$/i,
  interests: /^(interests?|hobbies( (&|and) interests?)?|interessen)$/i,
};

/** @param {string[]} lines */
export function sectionsOf(lines) {
  const out = [{ type: "header", title: "", lines: /** @type {string[]} */ ([]) }];
  for (const line of lines) {
    const clean = line.replace(/[:_|]+$/, "").trim();
    const type = clean.length <= 40 && !/[:,]\S/.test(line) ? Object.keys(HEADINGS).find((k) => HEADINGS[k].test(clean)) : undefined;
    if (type) out.push({ type, title: clean, lines: [] });
    else out.at(-1).lines.push(line);
  }
  return out;
}

const MONTH_LIST = ["jan", "feb", "mar|mär", "apr", "may|mai", "jun", "jul", "aug", "sep", "oct|okt", "nov", "dec|dez"];
const MONTH = `(?:${MONTH_LIST.join("|")})[a-zä]*\\.?`;
const POINT = `(?:${MONTH}\\s*\\d{4}|\\d{1,2}[/.]\\d{4}|(?:19|20)\\d{2})`;
const NOW = "(?:present|current|now|ongoing|today|heute|aktuell)";
const RANGE = new RegExp(`(?<![\\w.])(${POINT})\\s*(?:[-–—]|to|bis)\\s*(${POINT}|${NOW})(?![\\w])`, "i");

function point(raw) {
  const s = raw.toLowerCase();
  const year = s.match(/\d{4}/)?.[0];
  if (!year) return null;
  const numeric = s.match(/^(\d{1,2})[/.]/);
  const month = numeric ? Number(numeric[1]) : MONTH_LIST.findIndex((m) => new RegExp(`^(?:${m})`).test(s)) + 1;
  return month ? `${year}-${String(month).padStart(2, "0")}` : year;
}

/** @param {string} text @returns {(DateRange & { raw: string }) | null} */
export function dateRange(text) {
  const m = RANGE.exec(text);
  if (!m) return null;
  const current = new RegExp(`^${NOW}$`, "i").test(m[2]);
  return { raw: m[0], start: point(m[1]), end: current ? null : point(m[2]), current };
}

const isBullet = (line) => /^[•\-*·▪►➤○●]\s/.test(line);
const stripBullet = (line) => line.replace(/^[•\-*·▪►➤○●]\s*/, "").trim();
const isSentence = (line) => line.length > 90 || /[.!?;]$/.test(line) || isBullet(line);
const PLACE = /^\p{Lu}[\p{L}.’'-]+(?: [\p{L}.’'-]+){0,3}(?:, ?\p{Lu}[\p{L}. ]+)?(?: \([\p{L} ]+\))?$/u;

/** @param {string[]} lines @returns {ReadJob[]} */
export function jobsOf(lines) {
  /** @type {(ReadJob & { head: string[] })[]} */
  const jobs = [];
  let open = false; // still inside the header lines of the last job
  lines.forEach((line, i) => {
    const range = !isBullet(line) && line.length < 160 ? dateRange(line) : null;
    const rest = range ? line.replace(range.raw, "").replace(/[\s|,–—-]+$/, "").trim() : "";
    // A sentence may mention a period. A header holds the period at its end or start.
    if (range && !/[.!?]$/.test(line) && (rest.length < 90)) {
      const head = rest ? [rest] : [];
      const before = lines[i - 1];
      const last = jobs.at(-1);
      // "Title" on its own line, then "Company   dates".
      if (!rest && before && !isSentence(before)) {
        head.push(before);
        if (last) last.bullets.pop();
      }
      jobs.push({ title: "", company: "", location: "", dates: { start: range.start, end: range.end, current: range.current }, bullets: [], head });
      open = true;
      return;
    }
    const job = jobs.at(-1);
    if (!job) return;
    if (open && job.head.length < 3 && !isSentence(line) && line.length < 80 && !/^\p{Ll}/u.test(line) && (job.head.length < 2 || PLACE.test(line))) {
      job.head.push(line);
      return;
    }
    open = false;
    const prev = job.bullets.at(-1);
    // PDF text has no bullet marks here: a full-width line without a full stop goes on in the next one.
    const wrapped = prev !== undefined && !isBullet(line) && !/[.!?]$/.test(prev) && (lines[i - 1].length > 70 || /^\p{Ll}/u.test(line));
    if (wrapped) job.bullets[job.bullets.length - 1] = `${prev} ${line}`;
    else job.bullets.push(stripBullet(line));
  });
  return jobs.map(({ head, ...job }) => ({ ...job, ...namesOf(head) }));
}

const ROLE = /\b(engineer|developer|entwickler(in)?|manager|lead|head|architect|architekt|consultant|berater|scientist|analyst|intern|praktikant|student|werkstudent|director|designer|founder|cto|assistant|specialist|researcher|administrator)\b/i;

/** Which header part is the title, which the company, which the place. */
function namesOf(head) {
  const parts = head.flatMap((h) => h.split(/\t|\s[|·•]\s/)).map((s) => s.trim()).filter(Boolean);
  const title = parts.find((p) => ROLE.test(p)) ?? parts[1] ?? parts[0] ?? "";
  const rest = parts.filter((p) => p !== title);
  return { title, company: rest[0] ?? "", location: rest.slice(1).find((p) => PLACE.test(p)) ?? "" };
}

const index = (p, endOfYear) => {
  const [y, m] = p.split("-").map(Number);
  return y * 12 + (m ? m - 1 : endOfYear ? 11 : 0);
};

/** Years worked, from the dates of the jobs. Overlapping jobs count once. @param {ReadJob[]} jobs */
export function yearsWorked(jobs, now = new Date()) {
  const today = now.getFullYear() * 12 + now.getMonth();
  const spans = jobs
    .filter((j) => j.dates.start)
    .map((j) => [index(j.dates.start, false), j.dates.end ? index(j.dates.end, true) : today])
    .sort((a, b) => a[0] - b[0]);
  let months = 0;
  let reached = -1;
  for (const [from, to] of spans) {
    months += Math.max(0, to - Math.max(from, reached + 1) + 1);
    reached = Math.max(reached, to);
  }
  return Math.round((months / 12) * 10) / 10;
}

const EMAIL = /[\w.%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE = /(?:\+|\(|\b0)[\d\s()./-]{7,}\d/;
const LINKEDIN = /linkedin\.com\/in\/[\w%-]+/i;
const GITHUB = /github\.com\/[\w-]+/i;
const SITE = /^(?:https?:\/\/)?(?!.*(?:linkedin|github)\.com)(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i;

/** @param {string[]} header lines above the first heading */
export function contactOf(header) {
  const lines = header.slice(0, 8);
  const all = lines.join("\n");
  const first = lines.findIndex((l) => EMAIL.test(l) || PHONE.test(l) || LINKEDIN.test(l));
  const parts = (first < 0 ? [] : lines.slice(first)).flatMap((l) => l.split(/\t|\s*[|•·]\s*/)).map((s) => s.trim()).filter(Boolean);
  const plain = (p) => !EMAIL.test(p) && !/\d{4}/.test(p) && !SITE.test(p) && !/linkedin|github/i.test(p);
  return {
    name: lines.find((l) => /^\p{Lu}[\p{L}.’'-]*(?: \p{L}[\p{L}.’'-]*){1,5}$/u.test(l)) ?? "",
    email: all.match(EMAIL)?.[0] ?? "",
    phone: all.match(PHONE)?.[0].trim() ?? "",
    linkedin: all.match(LINKEDIN)?.[0] ?? "",
    github: all.match(GITHUB)?.[0] ?? "",
    website: parts.find((p) => SITE.test(p)) ?? "",
    location: parts.find((p) => plain(p) && PLACE.test(p)) ?? "",
  };
}

const DEGREE = /\b(ph\.?\s?d|doctor(ate)?|dr\.|promotion|master(['’]?s)?|m\.?\s?sc|m\.?\s?a\b|mba|m\.?\s?eng|diplom|bachelor(['’]?s)?|b\.?\s?sc|b\.?\s?a\b|b\.?\s?eng|staatsexamen)\b/i;

/** Everything read from the lines of a CV. @param {string[]} lines */
export function readCv(lines, now = new Date()) {
  const sections = sectionsOf(lines);
  const of = (type) => sections.filter((s) => s.type === type).flatMap((s) => s.lines);
  const jobs = jobsOf(of("experience"));
  const latest = [...jobs].sort((a, b) => (b.dates.current ? "9999" : b.dates.end ?? "").localeCompare(a.dates.current ? "9999" : a.dates.end ?? ""))[0];
  const skills = of("skills").flatMap((l) => l.replace(/^[^:]{2,40}:\s*/, "").split(/[,;|•·]/)).map((s) => s.trim()).filter((s) => s && s.length < 50);
  return {
    contact: contactOf(sections[0].lines),
    sections: sections.slice(1).map((s) => ({ type: s.type, title: s.title })),
    jobs,
    latest: latest ?? null,
    years: yearsWorked(jobs, now),
    education: of("education").filter((l) => DEGREE.test(l) && !/thesis|(master|bachelor|abschluss)arbeit/i.test(l)).map((l) => ({ text: l.replace(/\t/g, " "), dates: dateRange(l) })),
    educationText: of("education").join("\n"),
    skills: [...new Map(skills.map((s) => [s.toLowerCase(), s])).values()],
    languages: of("languages").flatMap((l) => l.split(/\s*[•·|;]\s*/)).filter(Boolean),
  };
}
