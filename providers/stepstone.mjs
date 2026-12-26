// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { sleep } from './_http.mjs';
import { markTruncated } from '../lib/board-truncation.mjs';

// StepStone provider (local, not upstream) — multi-employer board for `job_boards:`.
// stepstone.de's public, server-rendered result pages embed the result list as
//   window.__PRELOADED_STATE__["app-unifiedResultlist"] = {...};
// with searchResults.items (title, companyName, location, url, datePosted) and
// searchResults.unifiedPagination.pageCount. No login, no CAPTCHA.
//
//   GET https://www.stepstone.de/jobs/{what}/in-{where}?orderByField=date&ag=age_{days}&page={n}
//
// Job.url is StepStone's own posting page: confirm at the employer before applying.
//
//   - name: StepStone
//     provider: stepstone
//     stepstone:
//       keywords: ["AI Engineer", "Backend Engineer"]
//       locations: [Berlin, München]     # optional, default Deutschland
//       days: 7                          # 1, 7 or 30
//       pages: 2                         # 25 jobs a page, per keyword x location
//     enabled: true

const ORIGIN = 'https://www.stepstone.de';
const STATE_RE = /window\.__PRELOADED_STATE__\["app-unifiedResultlist"\] = (\{.*?\});\s*\n/s;
const PAGE_DELAY_MS = 1000;
const MAX_SEARCHES = 40;
// Logged-out StepStone serves 6 result pages (150 jobs) per search; page 7+
// hangs until the request times out, whatever pageCount says (checked 2026-12-17).
const VISIBLE_PAGES = 6;

/** "München" → "muenchen", "AI Engineer" → "ai-engineer" */
export function stepstoneSlug(text) {
  return String(text).trim().toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** @param {any} entry */
export function stepstoneSearches(entry) {
  const cfg = entry?.stepstone ?? {};
  const keywords = Array.isArray(cfg.keywords) ? cfg.keywords.map(stepstoneSlug).filter(Boolean) : [];
  if (keywords.length === 0) throw new Error(`stepstone: ${entry?.name ?? 'entry'} needs stepstone.keywords`);
  const locations = (Array.isArray(cfg.locations) && cfg.locations.length ? cfg.locations : ['Deutschland'])
    .map(stepstoneSlug).filter(Boolean);
  const days = [1, 7, 30].includes(cfg.days) ? cfg.days : 7;
  const pages = Number.isInteger(cfg.pages) && cfg.pages > 0 ? Math.min(cfg.pages, VISIBLE_PAGES) : 2;
  const searches = keywords.flatMap((k) => locations.map((l) => `${ORIGIN}/jobs/${k}/in-${l}?orderByField=date&ag=age_${days}`));
  if (searches.length > MAX_SEARCHES) throw new Error(`stepstone: ${searches.length} keyword x location searches, max ${MAX_SEARCHES}`);
  return { searches, pages };
}

/**
 * @param {string} html
 * @returns {{ jobs: import('./_types.js').Job[], pageCount: number } | null}
 */
export function parseStepstonePage(html) {
  const m = typeof html === 'string' ? html.match(STATE_RE) : null;
  if (!m) return null;
  const results = JSON.parse(m[1])?.searchResults;
  if (!Array.isArray(results?.items)) return null;
  const jobs = [];
  for (const it of results.items) {
    if (!it?.title || !it?.url || it.isAnonymous) continue;
    const url = new URL(it.url, ORIGIN);
    url.search = ''; // drop the rltr tracking param: one posting, one URL
    const postedAt = Date.parse(it.datePosted);
    jobs.push({
      title: String(it.title).trim(),
      url: url.href,
      company: String(it.companyName ?? '').trim(),
      location: String(it.location ?? '').trim(),
      ...(Number.isFinite(postedAt) ? { postedAt } : {}),
      ...(it.id != null ? { listingIdentity: { ats_provider: 'stepstone', board_slug: 'de', posting_id: String(it.id) } } : {}),
    });
  }
  return { jobs, pageCount: Number(results.unifiedPagination?.pageCount) || 1 };
}

/** @type {Provider} */
export default {
  id: 'stepstone',

  detect(entry) {
    return entry?.provider === 'stepstone' ? { url: ORIGIN } : null;
  },

  async fetch(entry, ctx) {
    const { searches, pages } = stepstoneSearches(entry);
    const jobs = [];
    const seen = new Set();
    let capped = false;
    let failed = false;
    let first = true;
    for (const base of searches) {
      for (let page = 1; page <= pages; page++) {
        if (!first) await sleep(PAGE_DELAY_MS, ctx);
        first = false;
        let html;
        try {
          html = await ctx.fetchText(`${base}&page=${page}`);
        } catch (err) {
          if (page === 1) throw err;
          failed = true; // keep the pages already read
          break;
        }
        const parsed = parseStepstonePage(html);
        if (!parsed) throw new Error(`stepstone: no result list on ${base} — the page markup likely changed`);
        for (const job of parsed.jobs) {
          if (seen.has(job.url)) continue;
          seen.add(job.url);
          jobs.push(job);
        }
        // Results are newest first: once a page reaches past the scan window, later pages hold nothing new.
        const pastWindow = Number.isFinite(ctx?.sinceMs) && parsed.jobs.some((j) => j.postedAt && j.postedAt < ctx.sinceMs);
        if (page >= parsed.pageCount || parsed.jobs.length === 0 || pastWindow) break;
        if (page === pages) capped = true;
      }
    }
    if (failed) markTruncated(jobs, 'fetch-error', { fetched: jobs.length });
    else if (capped) markTruncated(jobs, 'page-cap', { fetched: jobs.length });
    return jobs;
  },
};
