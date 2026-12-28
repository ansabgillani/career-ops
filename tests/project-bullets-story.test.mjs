// A project tells its story in two parts: `description` is the problem, `bullets`
// are the results. Both must render, and the results must be real list items
// (visually separate from the problem line, and editable one by one in CV Studio).
// Run: node --test tests/project-bullets-story.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;

function projectHtml(project, template) {
  const dir = mkdtempSync(join(tmpdir(), 'project-bullets-'));
  const json = join(dir, 'cv.json');
  const html = join(dir, 'cv.html');
  writeFileSync(json, JSON.stringify({
    lang: 'en', candidate: { name: 'Jane Doe', email: 'jane@example.com' }, summary: 'Engineer.', projects: [project],
  }));
  execFileSync(process.execPath, [join(ROOT, 'build-cv-html.mjs'), json, html, join(ROOT, 'templates', template)], { stdio: 'pipe' });
  return /<div class="project">[\s\S]*?<\/div>\s*(?=<\/div>\s*<!--|<div class="project">)/.exec(readFileSync(html, 'utf8'))[0];
}

for (const template of ['cv-template.html', 'cv-template.jake.html']) {
  test(`${template}: a description and its bullets both render`, () => {
    const out = projectHtml({ name: 'Search', description: 'Re-indexing took 9 hours.', bullets: ['Cut it to 1.5 hours.'] }, template);
    assert.match(out, /<div class="project-desc">Re-indexing took 9 hours\.<\/div>/);
    assert.match(out, /<li class="project-desc">Cut it to 1\.5 hours\.<\/li>/);
  });

  test(`${template}: bullets without a description are list items`, () => {
    const out = projectHtml({ name: 'Search', bullets: ['One.', 'Two.'] }, template);
    assert.equal((out.match(/<li class="project-desc">/g) || []).length, 2);
    assert.doesNotMatch(out, /<div class="project-desc">/);
  });

  test(`${template}: a description alone stays one plain line`, () => {
    const out = projectHtml({ name: 'Search', description: 'Only this.' }, template);
    assert.match(out, /<div class="project-desc">Only this\.<\/div>/);
    assert.doesNotMatch(out, /<li/);
  });
}
