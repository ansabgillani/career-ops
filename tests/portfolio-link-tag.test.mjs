// cv.portfolio_utm: the CV's portfolio link names the company, nothing else changes.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { ROOT } from './helpers.mjs';

const { tagPortfolioLink } = await import(pathToFileURL(join(ROOT, 'generate-pdf.mjs')).href);
const HTML = '<a href="https://jane.dev">jane.dev</a> | <a href="https://github.com/jane">GitHub</a> | <a href="https://jane.dev/talk">Talk</a>';

test('only the portfolio link gets the company tag, and its text stays', () => {
  const out = tagPortfolioLink(HTML, 'jane.dev', 'Müller & Söhne GmbH');
  assert.equal(out, HTML.replace('"https://jane.dev"', '"https://jane.dev/?utm_source=cv&amp;utm_campaign=muller-sohne-gmbh"'));
  assert.equal(tagPortfolioLink(out, 'https://jane.dev/', 'Müller & Söhne GmbH'), out, 'tagging twice changes nothing');
});

test('no portfolio or no company leaves the CV as it was', () => {
  assert.equal(tagPortfolioLink(HTML, '', 'Acme'), HTML);
  assert.equal(tagPortfolioLink(HTML, undefined, 'Acme'), HTML);
  assert.equal(tagPortfolioLink(HTML, 'jane.dev', ''), HTML);
});
