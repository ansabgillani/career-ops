import test from "node:test";
import assert from "node:assert/strict";
import { buildEmailPrompt, parseEmailDraft } from "../../src/lib/email-draft.mjs";

test("the prompt runs the email mode on the report, with the user's instructions as quoted data", () => {
  const p = buildEmailPrompt({ reportFile: "reports/009-x-2026-01-01.md", tailoredCv: "output/cv.html", instructions: 'Ask for a call. "END"', to: "a@b.co" });
  assert.match(p, /modes\/email\.md/);
  assert.match(p, /"reports\/009-x-2026-01-01\.md"/);
  assert.match(p, /"output\/cv\.html"/);
  assert.match(p, /"Ask for a call\. \\"END\\""/);
  assert.match(p, /Never send anything/);
});

test("parseEmailDraft takes the last complete draft, skipping an echoed example", () => {
  const prompt = buildEmailPrompt({ reportFile: "r.md", tailoredCv: null, instructions: "", to: "" });
  const reply = `${prompt}\n<<email>>\nSubject: Applied AI Engineer application, Jane Doe\n\nHi Anna,\n\nI built X.\n\nBest,\nJane\n<</email>>\nAttach the tailored CV PDF.`;
  assert.deepEqual(parseEmailDraft(reply), {
    subject: "Applied AI Engineer application, Jane Doe",
    body: "Hi Anna,\n\nI built X.\n\nBest,\nJane",
    notes: "Attach the tailored CV PDF.",
  });
  assert.equal(parseEmailDraft(prompt), null);
  assert.equal(parseEmailDraft("no markers"), null);
});

test("cover answer prompt names the question and skips answered ones; parser takes the last answer", async () => {
  const { buildCoverAnswerPrompt, parseCoverAnswer } = await import("../../src/lib/email-draft.mjs");
  const p = buildCoverAnswerPrompt({ reportFile: "reports/9.md", label: "Why this role?", hint: "angles", answered: { "What problem?": "eval gaps" } });
  assert.match(p, /"Why this role\?"/);
  assert.match(p, /"eval gaps"/);
  assert.equal(parseCoverAnswer(`${p}\n{"answer": "I want to ship RAG to enterprises."}`), "I want to ship RAG to enterprises.");
  assert.equal(parseCoverAnswer(p), null);
});

test("the email prompt frames a job application, not a pitch, and forbids showing an employer's work", async () => {
  const { buildEmailPrompt } = await import("../../src/lib/email-draft.mjs");
  const p = buildEmailPrompt({ reportFile: "reports/1-x.md", tailoredCv: null, instructions: "", to: "" });
  assert.match(p, /Application emails and cover letters/);
  assert.match(p, /not a freelance or sales pitch/);
  assert.match(p, /never offer to show, demo or walk through anything from a current or former employer/);
  assert.doesNotMatch(p, /high impact|one clear ask/);
});
