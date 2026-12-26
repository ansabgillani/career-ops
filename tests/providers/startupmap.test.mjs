// tests/providers/startupmap.test.mjs — StartupMap provider (server-rendered
// startupmap.one/jobs/<city>[/<category>] pages: JSON-LD ItemList + <li> rows).
import { pass, fail, ROOT } from '../helpers.mjs';
import { join } from 'path';
import { pathToFileURL } from 'url';

console.log('\nProvider — startupmap (startupmap.one city job pages)');
try {
  const mod = await import(pathToFileURL(join(ROOT, 'providers/startupmap.mjs')).href);
  const sm = mod.default;
  const { startupmapPageUrls, parseStartupmapPage } = mod;

  const ld = (n, items) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'ItemList', name: 'Startup jobs in Berlin', numberOfItems: n, itemListElement: items }] })}</script>`;
  const row = (slug, t, c) => `<li><a href="/job/${slug}">${t}</a> at <a href="/startup/${c.toLowerCase()}_de">${c}</a></li>`;
  const item = { '@type': 'ListItem', position: 1, url: 'x', name: 'x' };

  if (sm.id === 'startupmap' && sm.detect({ provider: 'startupmap' })?.url === 'https://startupmap.one/jobs'
    && sm.detect({ careers_url: 'https://startupmap.one/jobs/berlin' }) === null) pass('startupmap.detect() is explicit-only');
  else fail('startupmap.detect() should claim only provider: startupmap');

  const urls = startupmapPageUrls({ startupmap: { city: 'Berlin', categories: ['engineering', 'product', 'engineering'] } });
  if (JSON.stringify(urls) === JSON.stringify(['https://startupmap.one/jobs/berlin/engineering', 'https://startupmap.one/jobs/berlin/product'])) pass('page URLs built per category, deduped');
  else fail(`page URLs: ${JSON.stringify(urls)}`);
  if (startupmapPageUrls({ startupmap: { city: 'berlin' } })[0] === 'https://startupmap.one/jobs/berlin') pass('no categories → city page');
  else fail('no categories should read /jobs/<city>');
  for (const bad of [{}, { startupmap: { city: '../admin' } }, { startupmap: { city: 'berlin', categories: ['a/b'] } }, { startupmap: { city: 'berlin', categories: [] } }]) {
    try { startupmapPageUrls(bad); fail(`bad config accepted: ${JSON.stringify(bad)}`); } catch { pass(`bad config rejected: ${JSON.stringify(bad)}`); }
  }

  const page = parseStartupmapPage(ld(3, [item, item]) + '<ul>' + row('senior-ai-engineer-qonto-7wsm', 'Senior AI Engineer', 'Qonto') + row('ops-at-x-ab12', 'Ops &amp; Finance', 'Bring!') + '</ul>');
  const j = page?.jobs ?? [];
  if (j.length === 2 && j[0].url === 'https://startupmap.one/job/senior-ai-engineer-qonto-7wsm' && j[0].company === 'Qonto'
    && j[0].location === 'Berlin' && j[1].title === 'Ops & Finance' && page.total === 3) pass('rows parsed: title, company, city location, entities decoded, total');
  else fail(`parsed: ${JSON.stringify(page)}`);

  if (JSON.stringify(parseStartupmapPage(ld(0, []))?.jobs) === '[]') pass('empty ItemList → empty board');
  else fail('empty ItemList should parse to []');
  if (parseStartupmapPage('<html>no data</html>') === null) pass('missing ItemList → null (fetch throws)');
  else fail('missing ItemList should return null');
  try { parseStartupmapPage(ld(5, [item]) + '<div>changed markup</div>'); fail('listed jobs with no rows should throw'); }
  catch { pass('ItemList with jobs but no parsed rows → throws'); }

  // fetch(): truncation marked when total exceeds listed, URLs deduped across categories
  const pages = {
    'https://startupmap.one/jobs/berlin/engineering': ld(150, [item]) + row('a-1', 'A', 'Co'),
    'https://startupmap.one/jobs/berlin/product': ld(1, [item]) + row('a-1', 'A', 'Co'),
  };
  const ctx = { fetchText: async (u, o) => { if (o?.redirect !== 'error') throw new Error('redirect must be error'); return pages[u]; }, sleep: async () => {} };
  const err = console.error; console.error = () => {};
  const jobs = await sm.fetch({ name: 'T', provider: 'startupmap', startupmap: { city: 'berlin', categories: ['engineering', 'product'] } }, ctx);
  console.error = err;
  if (jobs.length === 1 && jobs.truncated?.reason === 'page-cap') pass('fetch(): dedup across categories, page-cap truncation marked');
  else fail(`fetch(): ${JSON.stringify({ n: jobs.length, t: jobs.truncated })}`);
} catch (e) {
  fail(`startupmap provider test crashed: ${e?.stack || e}`);
}
