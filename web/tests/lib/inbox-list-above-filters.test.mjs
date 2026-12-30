import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { test } from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

// Local change (2026-12-08): the filters moved above the list, opened by the
// Filters button, so they are found without scrolling past 800+ rows.
test("the inbox list sits above LinkedIn; the filters open above the list", () => {
  const triage = readFileSync(join(root, "src/components/inbox/inbox-triage.tsx"), "utf8");
  const list = triage.indexOf("<ul");
  const paste = triage.indexOf("<LinkedInPaste");
  const filters = triage.indexOf("<FacetChips");
  const keys = triage.indexOf("j and k move");
  assert.ok(list > 0, "the inbox renders a list");
  assert.ok(paste > list, "LinkedIn sits under the list");
  assert.ok(filters > 0 && filters < list, "the filters panel sits above the list");
  assert.match(triage, /\(showFilters \|\| anyFacet\) && \(/, "the Filters button opens it");
  assert.ok(keys > paste, "the keyboard hint sits under the list");

  const pipeline = readFileSync(join(root, "src/components/pipeline-view.tsx"), "utf8");
  assert.doesNotMatch(pipeline, /LinkedInPaste/);
});

test("a filter keeps the batch cap and a way to see more", () => {
  const triage = readFileSync(join(root, "src/components/inbox/inbox-triage.tsx"), "utf8");
  assert.match(triage, /const BATCH = 20;/);
  assert.match(triage, /const capped = !showAll;/);
  assert.doesNotMatch(triage, /const capped = !showAll && !anyFacet;/);
  assert.match(triage, /ordered\.slice\(0, BATCH\)/);
  assert.match(triage, /(?:See all \{ordered\.length\}\{anyFacet \? " matches" : " in inbox"\}|anyFacet \? t\("See all \{n\} matches →", \{ n: ordered\.length \}\) : t\("See all \{n\} in inbox →", \{ n: ordered\.length \}\))/);
  assert.match(triage, /onClick=\{\(\) => setShowAll\(true\)\}/);
  assert.match(triage, /listTopRef\.current\?\.scrollIntoView/);
  assert.match(triage, /setShowAll\(false\)/);
  // Scroll on chip changes only — not on every search keystroke (local 2026-12-10: one filter object).
  assert.match(triage, /const chipKey = JSON\.stringify\(\{ \.\.\.filters, q: "" \}\);/);
  assert.match(triage, /}, \[chipKey\]\);/);
  assert.doesNotMatch(triage, /}, \[anyFacet, within, sources, seniorities, locQ, kw\]\);/);
});
