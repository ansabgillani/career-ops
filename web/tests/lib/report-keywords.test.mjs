import { test } from "node:test";
import assert from "node:assert/strict";
import { extractKeywords } from "../../../keyword-match.mjs";
import { buildKeywordsPrompt, parseKeywordList, withKeywordsSection } from "../../src/lib/report-keywords.mjs";

test("prompt points at the report and the house rule, read only", () => {
  const p = buildKeywordsPrompt({ reportFile: "reports/061-x.md" });
  assert.match(p, /reports\/061-x\.md/);
  assert.match(p, /ATS keyword coverage/);
  assert.match(p, /Do not write or edit any file/);
});

test("parser takes the last real list and skips the echoed example", () => {
  const reply = buildKeywordsPrompt({ reportFile: "r.md" }) + "\n<<keywords>>\n1. Python\n2. FastAPI\n- Redis\n3. **OAuth 2.0**\n4. SSO\n5. python\n<<end>>";
  assert.deepEqual(parseKeywordList(reply), ["Python", "FastAPI", "Redis", "OAuth 2.0", "SSO"]);
  assert.equal(parseKeywordList("<<keywords>>\n1. a\n<<end>>"), null);
  assert.equal(parseKeywordList("no markers"), null);
});

test("section lands before the archived JD and round-trips through extractKeywords", () => {
  const report = "# Evaluation\n\n## Machine Summary\n\nx\n\n## Job Description (archived verbatim)\n\n## Requirements\nPython\n";
  const out = withKeywordsSection(report, ["Python", "FastAPI", "Redis"]);
  assert.ok(out.indexOf("## Keywords extracted") < out.indexOf("## Job Description"));
  assert.deepEqual(extractKeywords(out), ["Python", "FastAPI", "Redis"]);
  assert.deepEqual(extractKeywords(withKeywordsSection("# R\n", ["A", "B"])), ["A", "B"]);
});
