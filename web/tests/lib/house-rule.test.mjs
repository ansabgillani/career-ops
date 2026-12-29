import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ANSWERS_RULE, houseRule } from "../../src/lib/house-rule.mjs";
import { buildAnswerPrompt } from "../../src/lib/apply/answer-prompt.mjs";

test("the user's rule for answers is read from modes/_custom.md, and only that section", () => {
  const root = mkdtempSync(path.join(tmpdir(), "rule-"));
  try {
    assert.equal(houseRule(root, ANSWERS_RULE), "", "no file, no rule");
    mkdirSync(path.join(root, "modes"));
    writeFileSync(path.join(root, "modes", "_custom.md"), "## House Rules\n<!-- ### Application answers\nan example -->\n### CV length\n- two pages\n\n### Application answers (every question)\n\nTell a story.\n#### Detail\nOne problem.\n\n### Emails\n- short\n");
    assert.equal(houseRule(root, ANSWERS_RULE), "Tell a story.\n#### Detail\nOne problem.");
    assert.equal(houseRule(root, "Missing"), "");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the answer prompt carries the rule, and keeps the sensitive-field carve-out", () => {
  const fields = [{ id: "f1", type: "textarea", label: "Why us?" }];
  const prompt = buildAnswerPrompt({ title: "Acme", fields, answerRule: "Tell a story." });
  assert.match(prompt, /RULE FOR FREE-TEXT ANSWERS\.[\s\S]*\nTell a story\./);
  assert.match(prompt, /NEVER fill legal/);
  assert.doesNotMatch(buildAnswerPrompt({ title: "Acme", fields }), /CANDIDATE'S RULE/);
});

test("the application kit carries the rules for answers, letters and referral requests", () => {
  const route = readFileSync(new URL("../../src/app/api/application-kit/route.ts", import.meta.url), "utf8");
  for (const rule of ["ANSWERS_RULE", "LETTERS_RULE", "REFERRAL_RULE"]) assert.match(route, new RegExp(`houseRule\\(root, ${rule}\\)`));
  for (const used of ["${answerRule}", "${lettersRule}", "${referralRule}"]) assert.ok(route.includes(used), used);
});

test("the PDF adds the letter's sign-off, so the JSON must leave it out", async () => {
  const { COVER_JSON_INSTRUCTION } = await import("../../src/lib/cover-pdf.mjs");
  assert.match(COVER_JSON_INSTRUCTION, /without the sign-off and name/);
});
