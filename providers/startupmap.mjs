// @ts-check
/** @typedef {import('./_types.js').Provider} Provider */

import { decodeEntities } from './_html-entities.mjs';
import { sleep } from './_http.mjs';
import { markTruncated } from '../lib/board-truncation.mjs';

// StartupMap provider — multi-employer board adapter for `job_boards:`.
// startupmap.one curates European startups and their open roles. Its public,
// server-rendered city pages list jobs as
//   <li><a href="/job/{slug}">{title}</a> at <a href="/startup/{id}">{company}</a></li>
// next to a schema.org ItemList (JSON-LD) whose `numberOfItems` is the live
// total and whose `name` is "Startup jobs in {City}".
//
//   GET https://startupmap.one/jobs/{city}              — all categories
//   GET https://startupmap.one/jobs/{city}/{category}   — one category
//
// A page shows at most the newest 100 jobs. When `numberOfItems` is larger the
// board is marked truncated: split it with `categories` (engineering, product,
// design, ...), which are separate pages of up to 100 each.
// The list page carries no employer ATS link, date or description, so Job.url
// is StartupMap's own posting page (Source Indexing Policy rule 2 fallback);
// confirm-at-employer.mjs resolves the employer link before applying.
// robots.txt disallows /api, so this reads only the public HTML pages.
//
//   - name: StartupMap Berlin
//     provider: startupmap
//     startupmap:
//       city: berlin                         # slug from startupmap.one/jobs/<city>
//       categories: [engineering, product]   # optional; omit for /jobs/<city>
//     enabled: true

const ORIGIN = 'https://startupmap.one';
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_CATEGORIES = 20;
const PAGE_DELAY_MS = 1000;
const ROW_RE = /<li>\s*<a href="\/job\/([A-Za-z0-9-]+)">([^<]+)<\/a>\s*at\s*<a href="\/startup\/[^"]*">([^<]+)<\/a>\s*<\/li>/g;
const LD_RE = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;

/**
 * Config → list of page URLs. Throws on a malformed slug: a config error is
 * loud, not a silently empty board.
 * @param {any} entry
 */
export function startupmapPageUrls(entry) {
  const cfg = entry?.startupmap;
  const city = typeof cfg?.city === 'string' ? cfg.city.trim().toLowerCase() : '';
  if (!SLUG_RE.test(city)) {
    throw new Error(`startupmap: ${entry?.name ?? 'entry'} needs startupmap.city, a slug from startupmap.one/jobs/<city> (got ${JSON.stringify(cfg?.city)})`);
  }
  const cats = cfg?.categories;
  if (cats === undefined || cats === null) return [`${ORIGIN}/jobs/${city}`];
  if (!Array.isArray(cats) || cats.length === 0 || cats.length > MAX_CATEGORIES) {
    throw new Error(`startupmap: startupmap.categories must be a list of 1-${MAX_CATEGORIES} slugs`);
  }
  return [...new Set(cats.map((c) => {
    const slug = typeof c === 'string' ? c.trim().toLowerCase() : '';
    if (!SLUG_RE.test(slug)) throw new Error(`startupmap: bad category slug ${JSON.stringify(c)}`);
    return `${ORIGIN}/jobs/${city}/${slug}`;
  }))];
}

/**
 * Parse one city/category page. Returns null when the page carries no job
 * ItemList at all (markup change); throws when the ItemList lists jobs but no
 * row parsed. Exported for tests.
 * @param {string} html
 * @returns {{ jobs: {title: string, url: string, company: string, location: string}[], total: number | null } | null}
 */
export function parseStartupmapPage(html) {
  if (typeof html !== 'string') return null;
  let list = null;
  for (const m of html.matchAll(LD_RE)) {
    let data;
    try { data = JSON.parse(m[1]); } catch { continue; }
    const nodes = Array.isArray(data?.['@graph']) ? data['@graph'] : [data];
    list = nodes.find((n) => n?.['@type'] === 'ItemList' && Array.isArray(n.itemListElement)) ?? null;
    if (list) break;
  }
  if (!list) return null;

  const city = typeof list.name === 'string' ? (list.name.match(/jobs in (.+)$/i)?.[1] ?? '').trim() : '';
  const total = Number.isInteger(list.numberOfItems) ? list.numberOfItems : null;
  const jobs = [];
  for (const [, slug, rawTitle, rawCompany] of html.matchAll(ROW_RE)) {
    const title = decodeEntities(rawTitle).trim();
    const company = decodeEntities(rawCompany).trim();
    if (!title || !company) continue;
    jobs.push({ title, url: `${ORIGIN}/job/${slug}`, company, location: city });
  }
  if (jobs.length === 0 && list.itemListElement.length > 0) {
    throw new Error('startupmap: ItemList lists jobs but no <li> row parsed — the page markup likely changed');
  }
  return { jobs, total };
}

/** @type {Provider} */
export default {
  id: 'startupmap',

  // Explicit-only: a board-wide source with no per-company URL to detect.
  detect(entry) {
    return entry?.provider === 'startupmap' ? { url: `${ORIGIN}/jobs` } : null;
  },

  async fetch(entry, ctx) {
    const urls = startupmapPageUrls(entry);
    const jobs = [];
    const seen = new Set();
    let short = 0;
    let fetched = 0;
    for (const [i, url] of urls.entries()) {
      if (i > 0) await sleep(PAGE_DELAY_MS, ctx);
      const page = parseStartupmapPage(await ctx.fetchText(url, { redirect: 'error' }));
      if (!page) throw new Error(`startupmap: no job ItemList on ${url} — the page markup likely changed`);
      fetched += page.jobs.length;
      if (page.total !== null && page.total > page.jobs.length) {
        short += page.total - page.jobs.length;
        console.error(`⚠️  startupmap: ${entry.name} — ${url} shows ${page.jobs.length} of ${page.total} jobs; add startupmap.categories to read more`);
      }
      for (const job of page.jobs) {
        if (seen.has(job.url)) continue;
        seen.add(job.url);
        jobs.push(job);
      }
    }
    if (short > 0) markTruncated(jobs, 'page-cap', { fetched, total: fetched + short });
    return jobs;
  },
};
