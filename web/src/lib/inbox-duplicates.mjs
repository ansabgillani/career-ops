/**
 * inbox-duplicates.mjs — find inbox rows that list the same job more than once.
 *
 * Two rows at the same company (legal form and punctuation ignored) are one job when:
 *   - exact: their titles have the same SET of words once gender tags like
 *     "(m/w/d)" are dropped (detect-reposts.mjs's title identity), or
 *   - per city: the titles differ only by a place ("DevOps Engineer - Cologne"
 *     and "- Hamburg"), or
 *   - cross-source: they come from DIFFERENT sites and share the head of the
 *     title, the part before the first "(", " - ", ",", "|" or " with ". Job
 *     boards decorate one opening differently ("DevOps Engineer (m/w/d)" on one,
 *     "DevOps Engineer - You build it, you run it!" on another). This only
 *     counts when each site has a single opening under that head. A site that
 *     lists "Senior Backend Engineer - Ranking" and "- Sorting" has two openings,
 *     and a third site's plain "Senior Backend Engineer" can't be pinned to either.
 *
 * In each group one row is kept: the employer's own link when one is there,
 * then the newest posted date, then the first listed. The rest are extras.
 */
import { normalizeTextKey } from "./core/normalize-text-key.mjs";

const LEGAL_FORMS = new Set(["gmbh", "se", "ag", "kg", "co", "inc", "ltd", "llc", "plc", "bv", "sa", "sas", "ug"]);
const GENDER_TAG = /[([]\s*(?:all genders?|(?:[mwfdxh]|div|divers)(?:\s*\/\s*(?:[mwfdxh]|div|divers)){1,3})\s*[)\]]/gi;
const SENIORITY_PAREN = /[([]\s*(senior|sr\.?|junior|jr\.?|lead)\s*[)\]]/gi;
const HEAD_END = /\s*[([,|]|\s[-–—]\s|\swith\s/i;
const SPELLINGS = [[/\bsr\b\.?/g, "senior"], [/\bjr\b\.?/g, "junior"], [/\bfull[\s-]stack\b/g, "fullstack"], [/\bfront[\s-]end\b/g, "frontend"], [/\bback[\s-]end\b/g, "backend"]];

function companyKey(name) {
  return normalizeTextKey(name, " ").split(" ").filter((w) => w && !LEGAL_FORMS.has(w)).join("");
}

function wordSet(text) {
  let s = String(text ?? "").normalize("NFKC").toLowerCase();
  for (const [re, to] of SPELLINGS) s = s.replace(re, to);
  return [...new Set(normalizeTextKey(s, " ").split(" ").filter(Boolean))].sort().join(" ");
}

function titleKeys(role) {
  const clean = String(role ?? "").replace(GENDER_TAG, " ").replace(SENIORITY_PAREN, " $1 ").trim();
  return { exact: wordSet(clean), head: wordSet(clean.split(HEAD_END)[0]) };
}

function host(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return url; }
}

// ponytail: "employer link" = the company's name appears in the URL host
// (career.quantum-systems.com, liveeo-gmbh.jobs.personio.de). It only picks
// which copy to keep; it never decides what counts as a duplicate.
function isEmployerLink(url, company) {
  return company.length >= 3 && normalizeTextKey(host(url)).includes(company);
}

/**
 * @template {{ url: string, company: string, role: string, location?: string, postedAt?: string }} J
 * @param {J[]} jobs
 * @returns {{ id: string, keep: J, extras: J[], reworded: boolean }[]}
 */
export function findDuplicateGroups(jobs) {
  // Place words come from the inbox's own location fields, so "- Cologne" or
  // "- Frankfurt am Main" reads as a place and "- Ranking Systems" does not.
  const places = new Set(["remote", "hybrid", "onsite", "based", "in"]);
  for (const job of jobs) for (const w of wordSet(job.location).split(" ")) if (w) places.add(w);

  const buckets = new Map();
  for (const job of jobs) {
    const company = companyKey(job.company);
    const keys = titleKeys(job.role);
    if (!company || !keys.head) continue;
    const headWords = new Set(keys.head.split(" "));
    const tail = keys.exact.split(" ").filter((w) => w && !headWords.has(w));
    // One opening = head + its tail, unless the tail is only a place: the
    // per-city copies of a job ("DevOps Engineer - Cologne", "- Hamburg") are one opening.
    const opening = tail.every((w) => places.has(w)) ? keys.head : `${keys.head}|${tail.join(" ")}`;
    const id = `${company}|${keys.head}`;
    if (!buckets.has(id)) buckets.set(id, { company, rows: [] });
    buckets.get(id).rows.push({ job, keys, opening, host: host(job.url) });
  }
  const out = [];
  for (const { company, rows } of buckets.values()) {
    if (rows.length < 2) continue;
    const openingsOn = new Map();
    for (const row of rows) {
      if (!openingsOn.has(row.host)) openingsOn.set(row.host, new Set());
      openingsOn.get(row.host).add(row.opening);
    }
    // ponytail: O(n²) union-find per bucket; buckets are a handful of rows.
    const parent = rows.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const linked = (a, b) => a.keys.exact === b.keys.exact || a.opening === b.opening
      // Another site words the same title differently: a match only when each
      // site has just one opening under that title. Otherwise it is a guess.
      || (a.host !== b.host && openingsOn.get(a.host).size === 1 && openingsOn.get(b.host).size === 1);
    for (let i = 0; i < rows.length; i++) {
      for (let j = i + 1; j < rows.length; j++) if (linked(rows[i], rows[j])) parent[find(j)] = find(i);
    }
    const groups = new Map();
    rows.forEach((row, i) => {
      const root = find(i);
      if (!groups.has(root)) groups.set(root, []);
      groups.get(root).push(row);
    });
    for (const members of groups.values()) {
      if (members.length < 2) continue;
      const rank = ({ job }) => [isEmployerLink(job.url, company) ? 1 : 0, job.postedAt || ""];
      let keep = members[0];
      for (const row of members.slice(1)) {
        const [a, b] = [rank(row), rank(keep)];
        if (a[0] > b[0] || (a[0] === b[0] && a[1] > b[1])) keep = row;
      }
      out.push({
        id: members.map((row) => row.job.url).sort().join(" "),
        keep: keep.job,
        extras: members.filter((row) => row !== keep).map((row) => row.job),
        reworded: new Set(members.map((row) => row.opening)).size > 1,
      });
    }
  }
  return out;
}
