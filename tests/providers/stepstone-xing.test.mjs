import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStepstonePage, stepstoneSearches, stepstoneSlug } from '../../providers/stepstone.mjs';
import { parseXingPage, xingSearches } from '../../providers/xing.mjs';

test('stepstone: slugs, search URLs and page parse', () => {
  assert.equal(stepstoneSlug('München'), 'muenchen');
  assert.equal(stepstoneSlug('AI Engineer'), 'ai-engineer');
  const { searches, pages } = stepstoneSearches({ stepstone: { keywords: ['AI Engineer'], locations: ['Berlin'] } });
  assert.deepEqual(searches, ['https://www.stepstone.de/jobs/ai-engineer/in-berlin?orderByField=date&ag=age_7']);
  assert.equal(pages, 2);
  assert.throws(() => stepstoneSearches({ stepstone: {} }), /keywords/);

  const state = { searchResults: { unifiedPagination: { pageCount: 3 }, items: [
    { id: 1, title: 'AI Engineer (m/w/d)', companyName: 'Acme', location: 'Berlin', datePosted: '2026-12-06T01:03:11Z', url: 'https://www.stepstone.de/stellenangebote--x--1-inline.html?rltr=1_1' },
    { id: 2, title: 'Hidden', isAnonymous: true, url: '/y' },
  ] } };
  const html = `<script>window.__PRELOADED_STATE__["app-unifiedResultlist"] = ${JSON.stringify(state)};\n</script>`;
  const page = parseStepstonePage(html);
  assert.equal(page.pageCount, 3);
  assert.equal(page.jobs.length, 1);
  assert.equal(page.jobs[0].url, 'https://www.stepstone.de/stellenangebote--x--1-inline.html');
  assert.equal(page.jobs[0].company, 'Acme');
  assert.equal(parseStepstonePage('<html></html>'), null);
});

test('xing: search URLs and Apollo state parse', () => {
  const { searches } = xingSearches({ xing: { keywords: ['AI Engineer'], locations: ['Berlin'] } });
  assert.deepEqual(searches, ['https://www.xing.com/jobs/search/ki?keywords=AI+Engineer&location=Berlin&sort=date']);

  const state = {
    'Company:9.a': { __typename: 'Company', companyName: 'Acme GmbH' },
    'VisibleJob:158.x': { id: '158.x', title: 'AI Engineer', url: 'https://www.xing.com/jobs/berlin-ai-engineer-158', refreshedAt: '2026-11-16T10:48:58Z',
      locations: [{ city: 'Berlin' }], companyInfo: { companyNameOverride: null, company: { __ref: 'Company:9.a' } } },
  };
  const html = `<script>window.x={"serverData":{"APOLLO_STATE":${JSON.stringify(state)},"other":undefined}}</script>`;
  const jobs = parseXingPage(html);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].company, 'Acme GmbH');
  assert.equal(jobs[0].location, 'Berlin');
  assert.equal(jobs[0].listingIdentity.posting_id, '158');
  assert.equal(parseXingPage('<html></html>'), null);
});
