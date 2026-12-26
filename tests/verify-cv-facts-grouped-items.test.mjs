// A parenthesised group on a competency tag ("Backends (FastAPI, Django)") left
// "django)" after the comma split and blocked a true CV, and a count of an
// unlisted noun ("10,000+ consumers ... services") borrowed the next listed one.
//
// Run: node --test tests/verify-cv-facts-grouped-items.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { metricClaims, skillToolClaims } from '../verify-cv-facts.mjs';

test('items inside parentheses are read without the brackets', () => {
  const values = skillToolClaims('<span class="competency-tag">Python Backends (FastAPI, Django)</span>').map(c => c.value);
  assert.ok(values.includes('django'));
  assert.ok(!values.some(v => /[()]/.test(v)));
});

test('a grouped tool the source never names still blocks', () => {
  const claim = skillToolClaims('<span class="competency-tag">Infra (Kubernetes, Fakeflow)</span>').find(c => c.value === 'fakeflow');
  assert.equal(claim?.blocking, true);
});

test('a count of consumers is not read as a count of the next noun', () => {
  assert.deepEqual([...metricClaims('Brought AI assistance to 10,000+ consumers through LLM services.')], ['10000 consumers']);
});
