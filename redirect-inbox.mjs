#!/usr/bin/env node
/**
 * redirect-inbox.mjs — confirm the inbox's aggregator rows at the employer (local, not upstream).
 *
 * For every pending data/pipeline.md row on an aggregator (StepStone, XING, WTTJ,
 * germantechjobs, LinkedIn alerts, …) it looks for the same role on the employer's
 * ATS (lib/employer-redirect.mjs → confirm-at-employer.mjs) and:
 *   - exact match → the row's URL becomes the employer posting (`note: via <board>`),
 *     or the row is dropped when the employer posting is already in the inbox;
 *   - near/contained title → the row stays, with `note: employer candidate: <url>`;
 *   - the employer board it found, when not in portals.yml yet, is added to
 *     tracked_companies so the next scan reads that company directly.
 * Nothing found leaves the row as it is (unconfirmed; AGENTS.md never calls that stale).
 *
 * Usage: node redirect-inbox.mjs           (preview, writes nothing)
 *        node redirect-inbox.mjs --write   (rewrite pipeline.md, append to portals.yml)
 */
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { confirmOffers, isRedirect, isCandidate } from './lib/employer-redirect.mjs';
import { PIPELINE_PATH, PORTALS_PATH, SCAN_HISTORY_PATH, extractPipelineCompanyRole, atomicWriteFile, appendToScanHistory, sanitizeMarkdownField } from './scan.mjs';
import { withPipelineLock } from './pipeline-lock.mjs';
import { dedupeAgainstPortals, renderPortalEntry, insertIntoTrackedCompanies, splicedCorrectly } from './discover-ats.mjs';
import { loadYaml } from './lib/yaml-document.mjs';
import { localToday } from './lib/local-today.mjs';

const write = process.argv.includes('--write');
const read = (p) => { try { return readFileSync(p, 'utf8'); } catch { return ''; } };
const urlOf = (line) => line.slice(6).split(' | ')[0].trim();
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const withNote = (line, note) => {
  const n = sanitizeMarkdownField(note);
  return / \| note: /.test(line) ? `${line}; ${n}` : `${line} | note: ${n}`;
};

const portalsText = read(PORTALS_PATH);
const offers = read(PIPELINE_PATH).split('\n').filter((l) => l.startsWith('- [ ] ')).map((line) => {
  const cr = extractPipelineCompanyRole(line) || {};
  return { line, url: urlOf(line), company: cr.company, title: cr.role };
});
const results = await confirmOffers(offers, { portalsText, historyText: read(SCAN_HISTORY_PATH) });

const tally = {};
for (const r of results) { const k = r.verdict + (r.match ? `/${r.match}` : ''); tally[k] = (tally[k] || 0) + 1; }
console.log(`aggregator rows checked: ${results.length}`, tally);

// Rows to rewrite (keyed by their exact line).
const edits = new Map();
for (const r of results) {
  if (isRedirect(r)) edits.set(r.offer.line, { kind: 'redirect', r });
  else if (isCandidate(r)) edits.set(r.offer.line, { kind: 'candidate', r });
}

// New employer boards: only ones a matching role was found on (that is what makes them relevant).
const tracked = loadYaml(portalsText)?.tracked_companies || [];
const boards = new Map();
for (const { r } of edits.values()) if (r.board && !boards.has(r.board)) boards.set(r.board, { name: r.company.replace(/\s*\([^)]*\)/g, '').trim(), careers_url: r.board, notes: 'found via an aggregator listing in the inbox (redirect-inbox.mjs)' });
const { fresh } = dedupeAgainstPortals([...boards.values()], tracked);

for (const { kind, r } of edits.values()) console.log(`${kind === 'redirect' ? '→' : '?'} ${r.company} | ${r.offer.title}\n    ${r.offer.url}\n    ${r.employerUrl}`);
console.log(`\n${[...edits.values()].filter((e) => e.kind === 'redirect').length} redirect(s), ${[...edits.values()].filter((e) => e.kind === 'candidate').length} candidate(s), ${fresh.length} new board(s):`);
for (const b of fresh) console.log(`  + ${b.name} — ${b.careers_url}`);
if (!write) { console.log('\nPreview only. Re-run with --write to apply.'); process.exit(0); }

const today = localToday();
let dropped = 0, redirected = 0;
await withPipelineLock(PIPELINE_PATH, async () => {
  const text = read(PIPELINE_PATH);
  copyFileSync(PIPELINE_PATH, `${PIPELINE_PATH}.bak-${today}-redirect`);
  const out = [];
  const used = new Set();
  for (const line of text.split('\n')) {
    const e = edits.get(line);
    if (!e) { out.push(line); continue; }
    if (e.kind === 'candidate') { out.push(withNote(line, `employer candidate: ${e.r.employerUrl}`)); continue; }
    if (text.includes(e.r.employerUrl) || used.has(e.r.employerUrl)) { dropped++; continue; } // already in the inbox
    used.add(e.r.employerUrl);
    redirected++;
    out.push(withNote(line.replace(e.r.offer.url, e.r.employerUrl), `via ${hostOf(e.r.offer.url)}`));
  }
  atomicWriteFile(PIPELINE_PATH, out.join('\n'));
});
// Record the employer URLs as seen, so a scan of that board does not add them a second time.
const seen = [...edits.values()].filter((e) => e.kind === 'redirect').map(({ r }) => ({ url: r.employerUrl, title: r.offer.title, company: r.company, source: 'employer-redirect' }));
if (seen.length) await appendToScanHistory(seen, localToday());

if (fresh.length) {
  const next = insertIntoTrackedCompanies(portalsText, fresh.map(renderPortalEntry));
  if (!splicedCorrectly(next, tracked.length + fresh.length)) throw new Error('portals.yml splice did not parse; nothing written to it');
  copyFileSync(PORTALS_PATH, `${PORTALS_PATH}.bak-${today}-redirect`);
  writeFileSync(PORTALS_PATH, next);
}
console.log(`\nWrote: ${redirected} row(s) now point at the employer, ${dropped} duplicate row(s) removed, ${fresh.length} board(s) added to portals.yml.`);
