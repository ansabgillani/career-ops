// Pure, client-side derivations for the inbox triage view. Every signal here is
// free: URL host, title text, location, and first_seen date. These helpers only
// label a row, for the facet chips and the row's warnings; none of them orders
// the list. Fit order lives in core/inbox-rank.mjs, one rule
// for the inbox and what's new. Do not add a second sort here.

import type { AtsSource } from "@/lib/explore";
import { explicitSeniority, SENIORITY_ORDER as BASE_ORDER } from "./seniority.mjs";

/** Which ATS a posting lives on, derived from its URL host (0 tokens, no network).
 *  Matches on the registrable domain anchored at a dot boundary (host === base OR
 *  host ends with ".base") — never a bare substring, so "greenhouse.io.evil.com"
 *  or "notlever.co" can't be misread as that ATS. */
export function sourceFromUrl(url: string): AtsSource | null {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  const domainIs = (base: string) => host === base || host.endsWith(`.${base}`);
  if (domainIs("greenhouse.io")) return "greenhouse";
  if (domainIs("lever.co")) return "lever";
  if (domainIs("ashbyhq.com")) return "ashby";
  if (domainIs("myworkdayjobs.com") || domainIs("workday.com")) return "workday";
  return null;
}

// Coarse seniority buckets, detected from the title. Ordered senior→junior so the
// facet chips read top-down; a title that matches nothing gets no tag (still shows,
// just untagged). We only ever surface buckets that actually appear in the data.
// The scale and its level words live in seniority.mjs, shared with the profile's
// target level (profile-keywords.mjs) so the below-target warning compares like with like.
export type Seniority = (typeof BASE_ORDER)[number];
export const SENIORITY_ORDER: Seniority[] = [...BASE_ORDER];
export const SENIORITY_LABEL: Record<Seniority, string> = {
  lead: "Lead / Mgr",
  staff: "Staff+",
  senior: "Senior",
  mid: "Mid",
  junior: "Junior",
  intern: "Intern",
};

export function seniorityFromTitle(title: string): Seniority | null {
  const explicit = explicitSeniority(title);
  if (explicit) return explicit;
  // an untagged IC role sits in the broad middle
  if (/(engineer|developer|entwickler|ingenieur|scientist|designer|analyst|manager|specialist|consultant|programmer)/.test(title.toLowerCase())) return "mid";
  return null;
}

// ── Local (2026-12-10): smarter inbox facets ─────────────────────────────
// All free: URL host, title and location text. Counts on each chip come from
// the same helpers, so a chip never offers a filter that matches nothing.

/** Role family from the title; a title can be in several ("Backend AI Engineer"). */
export const ROLE_TYPES = [
  { key: "ai", label: "AI / ML", re: /\b(ai|ki|ml|llm|llms|genai|gen ai|machine learning|deep learning|nlp|computer vision|data scien\w*|applied scien\w*|mlops|ai\/ml|rag|agent\w*)\b/ },
  { key: "backend", label: "Backend", re: /\b(backend|back-end|back end|server|api|golang|go engineer|java|python|node|kotlin)\b/ },
  { key: "fullstack", label: "Full-stack", re: /\b(full.?stack|fullstack)\b/ },
  { key: "frontend", label: "Frontend", re: /\b(frontend|front-end|front end|react|ui engineer|web developer|webentwickler\w*)\b/ },
  { key: "platform", label: "DevOps / Platform", re: /\b(devops|sre|site reliability|platform|infrastructure|infra|cloud|kubernetes)\b/ },
  { key: "data", label: "Data", re: /\b(data engineer\w*|analytics engineer|data platform|etl|dbt|data warehouse)\b/ },
  { key: "mobile", label: "Mobile", re: /\b(ios|android|mobile|flutter|react native)\b/ },
] as const;
export type RoleType = (typeof ROLE_TYPES)[number]["key"];
export function roleTypesOf(title: string): RoleType[] {
  const t = title.toLowerCase();
  return ROLE_TYPES.filter((r) => r.re.test(t)).map((r) => r.key);
}

/** Places, with the spellings the boards use folded together (München = Munich). */
export const PLACES = [
  { key: "berlin", label: "Berlin", re: /berlin/ },
  { key: "munich", label: "Munich", re: /m(ü|ue|u)nchen|munich/ },
  { key: "hamburg", label: "Hamburg", re: /hamburg/ },
  { key: "frankfurt", label: "Frankfurt", re: /frankfurt/ },
  { key: "cologne", label: "Cologne", re: /k(ö|oe)ln|cologne/ },
  { key: "stuttgart", label: "Stuttgart", re: /stuttgart/ },
  { key: "dusseldorf", label: "Düsseldorf", re: /d(ü|ue|u)sseldorf/ },
  { key: "remote", label: "Remote", re: /remote|home.?office|anywhere|mobiles arbeiten/ },
  { key: "abroad", label: "Outside Germany", re: /$^/ }, // decided in placesOf
] as const;
export type Place = (typeof PLACES)[number]["key"];
const GERMANY = /germany|deutschland|bayern|bavaria|nrw|berlin|m(ü|ue|u)nchen|munich|hamburg|frankfurt|k(ö|oe)ln|cologne|stuttgart|d(ü|ue|u)sseldorf|leipzig|dresden|n(ü|ue|u)rnberg|nuremberg|hannover|karlsruhe|bremen|essen|dortmund|bonn|mannheim|augsburg|heidelberg|potsdam|regensburg|erlangen|freiburg|m(ü|ue|u)nster|aachen|ulm|kiel|mainz|wiesbaden|darmstadt|ingolstadt|j(ü|ue|u)lich|bochum|duisburg|wuppertal|bielefeld|braunschweig|chemnitz|magdeburg|rostock|saarbr(ü|ue|u)cken|w(ü|ue|u)rzburg|kassel|osnabr(ü|ue|u)ck|paderborn|g(ö|oe)ttingen|jena|erfurt|halle|l(ü|ue|u)beck|oldenburg|ludwigsburg|wolfsburg|walldorf|eschborn|unterf(ö|oe)hring|garching|ottobrunn|oberkochen|hilden|ratingen|neuss/;
export function placesOf(location: string | undefined): Place[] {
  const l = (location || "").toLowerCase();
  if (!l.trim()) return [];
  const out: Place[] = PLACES.filter((p) => p.re.test(l)).map((p) => p.key);
  // Abroad: names a place and nothing in it is German. "Remote" alone stays unknown.
  const placeText = l.replace(/remote|hybrid|on-?site|home.?office|anywhere|worldwide|europe|emea|eu\b/g, "").replace(/[^\p{L}]+/gu, "");
  if (placeText && !GERMANY.test(l)) out.push("abroad");
  return out;
}

/** Where a posting lives: the company's own careers site/ATS, or a job board. */
const SITES: { base: string; label: string; board?: true }[] = [
  { base: "greenhouse.io", label: "Greenhouse" }, { base: "lever.co", label: "Lever" }, { base: "ashbyhq.com", label: "Ashby" },
  { base: "myworkdayjobs.com", label: "Workday" }, { base: "myworkdaysite.com", label: "Workday" }, { base: "personio.de", label: "Personio" },
  { base: "personio.com", label: "Personio" }, { base: "smartrecruiters.com", label: "SmartRecruiters" }, { base: "workable.com", label: "Workable" },
  { base: "recruitee.com", label: "Recruitee" }, { base: "join.com", label: "JOIN" }, { base: "bamboohr.com", label: "BambooHR" },
  { base: "pinpointhq.com", label: "Pinpoint" }, { base: "rippling.com", label: "Rippling" }, { base: "teamtailor.com", label: "Teamtailor" },
  { base: "xing.com", label: "XING", board: true }, { base: "stepstone.de", label: "StepStone", board: true },
  { base: "germantechjobs.de", label: "germantechjobs", board: true }, { base: "linkedin.com", label: "LinkedIn", board: true },
  { base: "welcometothejungle.com", label: "Welcome to the Jungle", board: true }, { base: "arbeitsagentur.de", label: "Arbeitsagentur", board: true },
  { base: "startup.jobs", label: "startup.jobs", board: true }, { base: "arbeitnow.com", label: "arbeitnow", board: true },
  { base: "wellfound.com", label: "Wellfound", board: true }, { base: "remotive.com", label: "Remotive", board: true },
  { base: "weworkremotely.com", label: "We Work Remotely", board: true }, { base: "himalayas.app", label: "Himalayas", board: true },
  { base: "indeed.com", label: "Indeed", board: true }, { base: "glassdoor.com", label: "Glassdoor", board: true },
  { base: "startupmap.one", label: "StartupMap", board: true }, { base: "berlinstartupjobs.com", label: "Berlin Startup Jobs", board: true },
];
export function siteOf(url: string): { label: string; board: boolean } {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return { label: "Other", board: false }; }
  const hit = SITES.find((s) => host === s.base || host.endsWith(`.${s.base}`));
  return hit ? { label: hit.label, board: Boolean(hit.board) } : { label: "Company careers page", board: false };
}

/** A title written in German: you may want those apart while your German is A2/B1. */
const GERMAN_WORDS = /\b(entwickler\w*|softwareentwickl\w*|ingenieur\w*|informatiker\w*|werkstudent\w*|mitarbeiter\w*|leiter\w*|berater\w*|referent\w*|sachbearbeiter\w*|anwendungs\w*|fachinformatiker\w*|systemadministrator\w*|spezialist\w*|praktik\w*|ausbildung|stellvertret\w*|kaufm\w*|und|f(ü|ue)r|im|mit|bereich|schwerpunkt|abteilung)\b/;
export function isGermanTitle(title: string): boolean {
  return GERMAN_WORDS.test(title.toLowerCase());
}

/** Search box grammar: words must all appear; "a, b" means a OR b; "-word" excludes. */
export function matchesQuery(text: string, query: string): boolean {
  const t = text.toLowerCase();
  const groups = query.toLowerCase().split(",").map((g) => g.trim().split(/\s+/).filter(Boolean)).filter((g) => g.length);
  if (!groups.length) return true;
  const excludes = groups.flat().filter((w) => w.startsWith("-") && w.length > 1).map((w) => w.slice(1));
  if (excludes.some((w) => t.includes(w))) return false;
  const includes = groups.map((g) => g.filter((w) => !w.startsWith("-"))).filter((g) => g.length);
  return !includes.length || includes.some((g) => g.every((w) => t.includes(w)));
}

// Truly geography-agnostic remote wording — eligible for anyone. "worldwide" /
// "global" are unconditional; "anywhere" is universal ONLY when it isn't scoped
// to a place: "Anywhere in France" means anywhere WITHIN France, so it must be
// judged against the authorized regions, not waved through on the word alone.
const GLOBAL_REMOTE = /\b(worldwide|world wide|global|globally)\b/i;
const ANYWHERE = /\banywhere\b/i;
function isUniversalRemote(loc: string): boolean {
  if (GLOBAL_REMOTE.test(loc)) return true;
  if (!ANYWHERE.test(loc)) return false;
  // "anywhere in <place>" is scoped to that place unless the place is the world.
  const scoped = loc.match(/\banywhere\b\s+in\s+(.+)/i);
  return !scoped || /^the\s+world\b|^world\b/i.test(scoped[1].trim());
}
const BARE_REMOTE = /^\s*(?:remote|remoto)\s*$/i;

/** True when an authorized region appears in the location as a COMPLETE name,
 *  bounded by non-letters (or string edges) on both sides — so a short code
 *  like "us" can't match inside "Russia" and "uk" can't match "Ukraine".
 *  Regions are normalized (trimmed, lowercased) and regex-escaped. */
function regionMatches(loc: string, region: string): boolean {
  const r = region.trim().toLowerCase();
  if (!r) return false;
  const escaped = r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z])${escaped}($|[^a-z])`, "i").test(loc);
}

/** Cheap, zero-token geo-eligibility hint from a raw location string, judged
 *  against the CANDIDATE'S OWN authorized regions (read from config/profile.yml
 *  — nothing hardcoded to one geography). "ok" → universally remote, or the
 *  location names a region the candidate listed in `authorized_in`/`country`;
 *  "warn" → it names a concrete place, none of the candidate's regions match,
 *  and it isn't a bare "remote"; null → nothing to say (empty, an ambiguous
 *  bare "remote", or the user configured no regions). A user who wants a broader
 *  region to count as eligible just lists it in `authorized_in`. Recall-first;
 *  the authoritative work-authorization check stays Block A. */
export function eligibilityFromLocation(
  location: string | undefined,
  authorizedRegions: string[] = [],
): "ok" | "warn" | null {
  if (!location) return null;
  const loc = location.toLowerCase();
  if (isUniversalRemote(loc)) return "ok";
  if (authorizedRegions.some((r) => regionMatches(loc, r))) return "ok";
  if (BARE_REMOTE.test(loc)) return null;
  return authorizedRegions.length > 0 ? "warn" : null;
}

/** Whole days between an ISO date (YYYY-MM-DD) and now; null if unparseable. */
export function daysSince(iso: string | undefined, now: number): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const then = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(then)) return null;
  const current = new Date(now);
  const today = Date.UTC(current.getFullYear(), current.getMonth(), current.getDate());
  const days = Math.round((today - then) / 86_400_000);
  // A job-board posted_at is the UTC day. On a US evening that day is already
  // tomorrow, so the raw difference is -1. The row is still today.
  return days < 0 ? 0 : days;
}

/** An Explore card's age label for a job-board postedAt, or "" when it is not a date. */
export function postedAgo(postedAt: string, now: number): string {
  const days = daysSince(postedAt, now);
  if (days == null) return "";
  return days === 0 ? "today" : days === 1 ? "1d ago" : `${days}d ago`;
}

// Freshness windows mirror the Explore "posted within" segmented control so the two
// surfaces feel like one system. A posting passes a window if its age ≤ the window.
export const FRESHNESS_WINDOWS = [
  { label: "24h", days: 1 },
  { label: "3d", days: 3 },
  { label: "7d", days: 7 },
  { label: "14d", days: 14 },
  { label: "30d", days: 30 },
] as const;
