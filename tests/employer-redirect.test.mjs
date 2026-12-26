// Local (not upstream): lib/employer-redirect.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { redirectOffers, employerOf } from '../lib/employer-redirect.mjs';

test('aggregator rows move to the employer posting on an exact title, and only then', async () => {
  const board = 'https://jobs.ashbyhq.com/acme';
  const listBoard = async (url) => (url === board ? [
    { title: 'Senior Backend Engineer', url: `${board}/1` },
    { title: 'Staff Machine Learning Platform Engineer', url: `${board}/2` },
  ] : url.includes('smartrecruiters') ? [] : null);
  const exact = { url: 'https://www.xing.com/jobs/berlin-x-1', company: 'Acme GmbH', title: 'Senior Backend Engineer (m/w/d)', listingIdentity: { ats_provider: 'xing' } };
  const near = { url: 'https://www.stepstone.de/stellenangebote--x-2.html', company: 'Acme', title: 'Staff Machine Learning Platform Engineer Berlin' };
  const gtj = { url: 'https://germantechjobs.de/jobs/Acme-Senior-Backend-Engineer---Berlin', company: 'Acme', title: 'Senior Backend Engineer - Berlin' };
  const direct = { url: `${board}/9`, company: 'Acme', title: 'Senior Backend Engineer' };
  const nothing = { url: 'https://www.xing.com/jobs/x-3', company: 'Acme', title: 'Office Manager' };

  const originals = await redirectOffers([exact, near, gtj, direct, nothing], { listBoard });

  assert.equal(exact.url, `${board}/1`);
  assert.equal(exact.note, 'via xing.com');
  assert.equal(exact.listingIdentity, undefined);
  assert.equal(gtj.url, `${board}/1`, 'germantechjobs city suffix is dropped before matching');
  assert.match(near.url, /stepstone/, 'a near title is not redirected');
  assert.equal(near.note, `employer candidate: ${board}/2`);
  assert.equal(direct.url, `${board}/9`, 'an employer URL is left alone');
  assert.equal(nothing.url, 'https://www.xing.com/jobs/x-3');
  assert.equal(nothing.note, undefined);
  assert.deepEqual(originals.map((o) => o.url).sort(),
    ['https://germantechjobs.de/jobs/Acme-Senior-Backend-Engineer---Berlin', 'https://www.xing.com/jobs/berlin-x-1']);
});

test('a board name in the company cell falls back to the employer in the URL', () => {
  assert.equal(employerOf({ company: 'Wellfound', url: 'https://wellfound.com/company/bask-health/jobs/1-x' }), 'bask health');
  assert.equal(employerOf({ company: 'Acme', url: 'https://wellfound.com/company/other/jobs/1' }), 'Acme');
});
