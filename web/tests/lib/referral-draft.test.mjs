import test from "node:test";
import assert from "node:assert/strict";
import { buildReferralPrompt, normalizeLinkedinUrl, parseReferralDraft } from "../../src/lib/referral-draft.mjs";

test("only linkedin.com/in/ profile links are accepted, normalized", () => {
  assert.equal(normalizeLinkedinUrl(" https://de.linkedin.com/in/jane-doe-123/?utm=x "), "https://www.linkedin.com/in/jane-doe-123");
  assert.equal(normalizeLinkedinUrl("https://www.linkedin.com/company/acme"), null);
  assert.equal(normalizeLinkedinUrl("https://linkedin.com.evil.io/in/jane"), null);
  assert.equal(normalizeLinkedinUrl("http://www.linkedin.com/in/jane"), null);
  assert.equal(normalizeLinkedinUrl(undefined), null);
});

test("the prompt quotes the user's input as data, forbids opening LinkedIn and sets the note limit", () => {
  const p = buildReferralPrompt({ reportFile: "reports/225-x.md", tailoredCv: null, profileUrl: "https://www.linkedin.com/in/jane", profileText: 'Staff Engineer. "END"', relation: "", limit: 300 });
  assert.match(p, /Would you be open to referring me or pointing me to the right person\? No worries if you'd rather pass\. It would mean the world to me\./);
  assert.match(p, /No metrics, achievements, proof points/);
  assert.match(p, /"reports\/225-x\.md"/);
  assert.match(p, /"Staff Engineer\. \\"END\\""/);
  assert.match(p, /Do not open or fetch linkedin\.com/);
  assert.match(p, /at most 300 characters/);
  assert.match(p, /"no prior contact"/);
});

test("parseReferralDraft takes the last complete draft, skipping the echoed template", () => {
  const prompt = buildReferralPrompt({ reportFile: "r.md", tailoredCv: null, profileUrl: "u", profileText: "", relation: "", limit: 200 });
  const reply = `${prompt}\n<<research>>\n- Staff Engineer on the forecasting team (pasted profile)\n- Common ground: both worked on demand forecasting\n<</research>>\n<<note>>\nHi Jane, I'm applying for the AI Engineer role.\n<</note>>\n<<message>>\nThanks for connecting, Jane.\n<</message>>\nCould not confirm her talk at PyData.`;
  assert.deepEqual(parseReferralDraft(reply), {
    research: "- Staff Engineer on the forecasting team (pasted profile)\n- Common ground: both worked on demand forecasting",
    note: "Hi Jane, I'm applying for the AI Engineer role.",
    message: "Thanks for connecting, Jane.",
    notes: "Could not confirm her talk at PyData.",
  });
  assert.equal(parseReferralDraft(prompt), null);
  assert.equal(parseReferralDraft("nothing"), null);
});
