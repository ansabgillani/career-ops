// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { sleep } from './_http.mjs';
import { markTruncated } from '../lib/board-truncation.mjs';

// XING provider (local, not upstream) — multi-employer board for `job_boards:`.
// xing.com's public job search (logged out) is server-rendered and embeds the
// Apollo cache as `"APOLLO_STATE":{...}`: one `VisibleJob:{id}` record per
// result (title, url, location.city, refreshedAt, companyInfo) and a
// `Company:{id}` record for the employer. No login, no CAPTCHA.
//
//   GET https://www.xing.com/jobs/search/ki?keywords={k}&location={l}&sort=date&page={n}
//
// 20 results a page. Job.url is XING's own posting page: confirm at the
// employer before applying.
//
//   - name: XING
//     provider: xing
//     xing:
//       keywords: ["AI Engineer", "Backend Engineer"]
//       locations: [Berlin, München]     # optional, default Deutschland
//       pages: 2
//     enabled: true

const ORIGIN = 'https://www.xing.com';
const STATE_KEY = '"APOLLO_STATE":';
const PAGE_DELAY_MS = 1000;
const MAX_SEARCHES = 40;

/** Cut the balanced JSON object that starts at `start`. */
function sliceObject(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

/** @param {any} entry */
export function xingSearches(entry) {
  const cfg = entry?.xing ?? {};
  const keywords = Array.isArray(cfg.keywords) ? cfg.keywords.map((k) => String(k).trim()).filter(Boolean) : [];
  if (keywords.length === 0) throw new Error(`xing: ${entry?.name ?? 'entry'} needs xing.keywords`);
  const locations = Array.isArray(cfg.locations) && cfg.locations.length ? cfg.locations.map((l) => String(l).trim()) : ['Deutschland'];
  const pages = Number.isInteger(cfg.pages) && cfg.pages > 0 ? Math.min(cfg.pages, 40) : 2;
  const searches = keywords.flatMap((k) => locations.map((l) => {
    const q = new URLSearchParams({ keywords: k, location: l, sort: 'date' });
    return `${ORIGIN}/jobs/search/ki?${q}`; // /jobs/search 301s here
  }));
  if (searches.length > MAX_SEARCHES) throw new Error(`xing: ${searches.length} keyword x location searches, max ${MAX_SEARCHES}`);
  return { searches, pages };
}

/**
 * @param {string} html
 * @returns {import('./_types.js').Job[] | null} null when the page has no Apollo state
 */
export function parseXingPage(html) {
  const at = typeof html === 'string' ? html.indexOf(STATE_KEY) : -1;
  if (at < 0) return null;
  const raw = sliceObject(html, at + STATE_KEY.length);
  if (!raw) return null;
  const state = JSON.parse(raw);
  const jobs = [];
  for (const [key, job] of Object.entries(state)) {
    if (!key.startsWith('VisibleJob:') || !job?.title || !job?.url) continue;
    const ref = job.companyInfo?.company?.__ref;
    const company = job.companyInfo?.companyNameOverride || (ref && state[ref]?.companyName) || '';
    const cities = (job.locations ?? [job.location]).map((l) => l?.city).filter(Boolean);
    const postedAt = Date.parse(job.refreshedAt);
    const postingId = String(job.id ?? '').split('.')[0];
    jobs.push({
      title: String(job.title).trim(),
      url: new URL(job.url, ORIGIN).href,
      company: String(company).trim(),
      location: cities.join(', '),
      ...(cities.length > 1 ? { locations: cities } : {}),
      ...(Number.isFinite(postedAt) ? { postedAt } : {}),
      ...(postingId ? { listingIdentity: { ats_provider: 'xing', board_slug: 'jobs', posting_id: postingId } } : {}),
    });
  }
  return jobs;
}

/** @type {Provider} */
export default {
  id: 'xing',

  detect(entry) {
    return entry?.provider === 'xing' ? { url: `${ORIGIN}/jobs` } : null;
  },

  async fetch(entry, ctx) {
    const { searches, pages } = xingSearches(entry);
    const jobs = [];
    const seen = new Set();
    let capped = false;
    let first = true;
    for (const base of searches) {
      for (let page = 1; page <= pages; page++) {
        if (!first) await sleep(PAGE_DELAY_MS, ctx);
        first = false;
        const found = parseXingPage(await ctx.fetchText(page === 1 ? base : `${base}&page=${page}`));
        if (!found) throw new Error(`xing: no job data on ${base} — the page markup likely changed`);
        for (const job of found) {
          if (seen.has(job.url)) continue;
          seen.add(job.url);
          jobs.push(job);
        }
        if (found.length < 20) break; // last page
        if (page === pages) capped = true;
      }
    }
    if (capped) markTruncated(jobs, 'page-cap', { fetched: jobs.length });
    return jobs;
  },
};
