// "RAG" in cv.md and "retrieval-augmented generation" in a CV bullet are one skill.
// Run: node --test tests/term-equivalents.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyFacts } from '../verify-cv-facts.mjs';
import { keywordCount } from '../keyword-match.mjs';

function unsupported(source, bullet) {
  const dir = mkdtempSync(join(tmpdir(), 'terms-'));
  try {
    writeFileSync(join(dir, 'cv.md'), `## Experience\n\n### Acme\n\n- ${source}\n`);
    return verifyFacts(`<ul><li>${bullet}</li></ul>`, { sourcePaths: [join(dir, 'cv.md')], configPath: join(dir, 'none.json') }).unsupportedFacts.map((f) => f.value);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a spelled-out name is backed by its short form, and the other way round', () => {
  const cv = 'Built a support agent using RAG, MCP, AWS, Kubernetes, PostgreSQL and CI/CD';
  for (const name of ['retrieval-augmented generation', 'retrieval-augmented generation (RAG)', 'Model Context Protocol', 'Amazon Web Services', 'K8s', 'Postgres', 'continuous integration']) {
    assert.deepEqual(unsupported(cv, `Built a support agent using ${name}`), [], name);
  }
  assert.deepEqual(unsupported('Built search using Retrieval-Augmented Generation', 'Built search using RAG'), []);
});

test('a skill the CV never names is still reported', () => {
  const cv = 'Built a support agent using RAG and continuous integration';
  assert.deepEqual(unsupported(cv, 'Built a support agent using Pinecone'), ['pinecone']);
  assert.deepEqual(unsupported(cv, 'Built a support agent using K8s'), ['k8s']);
  assert.deepEqual(unsupported(cv, 'Built a support agent using CI/CD'), ['ci/cd']);
});

test('the keyword check reads the same list', () => {
  assert.equal(keywordCount('retrieval-augmented generation', 'Built a RAG platform'), 1);
  assert.equal(keywordCount('RAG', 'storage and dragging'), 0);
});

test('one Google Cloud product does not count as GCP, the full platform name does', () => {
  assert.equal(keywordCount('GCP', 'Google Cloud Vision OCR'), 0);
  assert.ok(keywordCount('GCP', 'Google Cloud Platform') > 0);
});
