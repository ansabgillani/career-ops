// Cover draft → generate-cover-letter.mjs payload.
// Run (from web/):  node --test tests/lib/cover-pdf.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCoverPayload, extractLetter, normalizeLetter, stripLetterJson } from "../../src/lib/cover-pdf.mjs";

const LETTER = { role_title: "AI Engineer", company: "Acme", opening: "Hi.", profile_intro: "I build.", achievements: [{ lead: "Shipped X", impact: "cut Y" }], evil: "<x>" };
const DRAFT = `Letter text\n\n<<cover-letter-json>>\n${JSON.stringify(LETTER)}\n<</cover-letter-json>>\nVERDICT: 5/5 — done`;

test("the marked block is read, unknown keys dropped, and hidden from display", () => {
  const letter = extractLetter(DRAFT);
  assert.equal(letter.role_title, "AI Engineer");
  assert.deepEqual(letter.achievements, [{ lead: "Shipped X", impact: "cut Y" }]);
  assert.equal("evil" in letter, false);
  assert.equal(stripLetterJson(DRAFT).includes("cover-letter-json"), false);
});

test("a bare JSON reply is read; an incomplete letter is refused", () => {
  assert.equal(extractLetter("```json\n" + JSON.stringify(LETTER) + "\n```").company, "Acme");
  assert.equal(extractLetter(JSON.stringify({ role_title: "x" })), null);
  assert.equal(extractLetter("just prose"), null);
});

test("payload takes the candidate from profile.yml and the user's answers", () => {
  const p = buildCoverPayload({ profile: { candidate: { full_name: "A B", email: "a@b.c", phone: "" } }, letter: extractLetter(DRAFT), brief: { why: "mission", problem: "", tone: "mirror" } });
  assert.deepEqual(p.candidate, { name: "A B", email: "a@b.c" });
  assert.deepEqual(p.user_inputs, ["mission"]);
});

test("manual edits reach the PDF payload and an empty achievement row is ignored", () => {
  const edited = normalizeLetter({ ...extractLetter(DRAFT), opening: "My revised opening.", achievements: [{ lead: " ", impact: "" }] });
  const payload = buildCoverPayload({ profile: { candidate: { full_name: "A B" } }, letter: edited });
  assert.equal(payload.letter.opening, "My revised opening.");
  assert.deepEqual(payload.letter.achievements, []);
});
