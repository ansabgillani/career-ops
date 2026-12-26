// A report whose agent dropped the Machine Summary is saved with one rebuilt
// from its header, instead of being thrown away.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReportEnvelope } from "../../src/lib/report-envelope.mjs";
import { parseReportMeta } from "../../src/lib/report-persist.mjs";

const wrap = (md) => `intro\n<<report-md>>\n${md}\n<</report-md>>\nVERDICT: 3.1/5`;
const REPORT = "# Evaluation: ? — Kubernetes Engineer (m/w/d)\n\n**Date:** 2026-12-13\n**Score:** 3.1/5\n**Decision:** Consider\n**Via:** PELIUM Executive Search\n**Legitimacy:** Proceed with Caution\n\n## Verdict (lead)\nText.";

test("missing Machine Summary is rebuilt from the header", () => {
  const env = parseReportEnvelope(wrap(REPORT));
  assert.equal(env.ok, true);
  const meta = parseReportMeta(env.markdown);
  assert.equal(meta.ok, true, meta.error);
  assert.equal(meta.company, "?");
  assert.equal(meta.role, "Kubernetes Engineer (m/w/d)");
  assert.equal(meta.score, "3.1/5");
  assert.equal(meta.via, "PELIUM Executive Search");
});

test("no score in the header still fails", () => {
  const env = parseReportEnvelope(wrap(REPORT.replace("**Score:** 3.1/5\n", "")));
  assert.equal(env.ok, false);
  assert.match(env.error, /no Machine Summary/);
});
