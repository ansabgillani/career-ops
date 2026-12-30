// ~/Desktop/Apply Now has one folder per company. HOME points at a temp folder here.
import { listTree } from "../../../lib/walk-tree.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import "../helpers/web-ts-alias-loader.mjs";

// The app finds its scripts one level above the working folder; test-all.mjs starts this from the repo root.
process.chdir(path.join(import.meta.dirname, "..", ".."));
const { autoFillApplyNow, fillApplyNow, readApplyNow } = await import("../../src/lib/apply/apply-now.ts");

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "apply-now-"));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, CAREER_OPS_ROOT: process.env.CAREER_OPS_ROOT };
  Object.assign(process.env, { HOME: root, USERPROFILE: root, CAREER_OPS_ROOT: root });
  t.after(() => {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const dir of ["output", "config", "data", "Desktop"]) fs.mkdirSync(path.join(root, dir));
  fs.writeFileSync(path.join(root, "config", "profile.yml"), "candidate:\n  full_name: Jane Doe\n");
  fs.writeFileSync(path.join(root, "data", "applications.md"), [
    "| # | Date | Company | Role | Score | Status | PDF | Report | Notes |",
    "|---|---|---|---|---|---|---|---|---|",
    "| 7 | 2026-12-01 | Acme | Data Engineer | 4.0/5 | Evaluated | ✅ | [012](reports/012-acme-2026-12-01.md) | |",
    "| 8 | 2026-12-01 | Zeta | AI Engineer | 4.0/5 | Evaluated | ✅ | [013](reports/013-zeta-2026-12-01.md) | |",
    "| 9 | 2026-12-02 | Acme | Data Engineer | 4.0/5 | Evaluated | ✅ | [014](reports/014-acme-2026-12-02.md) | |",
    "",
  ].join("\n"));
  fs.writeFileSync(path.join(root, "data", "pdf-index.tsv"), [
    "012\toutput/cv-jane-doe-012-acme.pdf\t\ta4\t2026-12-01\tcv",
    "012\toutput/012-acme-cover-jane-doe.pdf\t\ta4\t2026-12-01\tcover",
    "013\toutput/cv-jane-doe-013-zeta.pdf\t\ta4\t2026-12-01\tcv",
    "014\toutput/cv-jane-doe-014-acme.pdf\t\ta4\t2026-12-02\tcv",
    "",
  ].join("\n"));
  const out = (name) => path.join(root, "output", name);
  fs.writeFileSync(out("cv-jane-doe-012-acme.pdf"), "acme cv");
  fs.writeFileSync(out("012-acme-cover-jane-doe.pdf"), "acme cover");
  fs.writeFileSync(out("cv-jane-doe-013-zeta.pdf"), "zeta cv");
  fs.writeFileSync(out("cv-jane-doe-014-acme.pdf"), "second acme cv");
  const dir = path.join(root, "Desktop", "Apply Now");
  return { out, at: (name) => path.join(dir, name), list: () => listTree(dir, { match: /\.pdf$/ }).map((f) => path.relative(dir, f).split(path.sep).join("/")).sort() };
}

const ACME = ["Acme/Jane-Doe-Data-Engineer-CV.pdf", "Acme/Jane-Doe-Data-Engineer-Cover-Letter.pdf"];

test("each job gets its company's folder, and the next CV leaves the others alone", async (t) => {
  const { list } = workspace(t);
  assert.equal(await readApplyNow(12), null);
  const first = await fillApplyNow(12);
  assert.deepEqual(first.state, { folder: "Acme", files: ACME.map((f) => path.basename(f)) });
  await autoFillApplyNow(13);
  assert.deepEqual(list(), [...ACME, "Zeta/Jane-Doe-AI-Engineer-CV.pdf"]);
  assert.equal((await readApplyNow(12)).folder, "Acme");
});

test("the same title twice at one company does not overwrite the first CV", async (t) => {
  const { list, at } = workspace(t);
  await fillApplyNow(12);
  assert.equal((await fillApplyNow(14)).state.folder, "Acme 14");
  assert.equal((await fillApplyNow(14)).state.folder, "Acme 14", "and stays there");
  assert.deepEqual(list(), ["Acme 14/Jane-Doe-Data-Engineer-CV.pdf", ...ACME]);
  assert.equal(fs.readFileSync(at("Acme/Jane-Doe-Data-Engineer-CV.pdf"), "utf8"), "acme cv");
});

test("a newer version of the same job's CV replaces its copy", async (t) => {
  const { at, out, list } = workspace(t);
  await fillApplyNow(12);
  fs.writeFileSync(out("cv-jane-doe-012-acme.pdf"), "acme cv v2");
  assert.equal(await readApplyNow(12), null, "an old copy is not reported as ready");
  await autoFillApplyNow(12);
  assert.deepEqual(list(), ACME);
  assert.equal(fs.readFileSync(at(ACME[0]), "utf8"), "acme cv v2");
});

test("a file changed or added by hand is never overwritten", async (t) => {
  const { list, at, out } = workspace(t);
  await fillApplyNow(12);
  fs.writeFileSync(at("Acme/Certificate.pdf"), "mine");
  fs.writeFileSync(at(ACME[0]), "annotated by hand");
  fs.writeFileSync(out("cv-jane-doe-012-acme.pdf"), "acme cv v2");
  const again = await fillApplyNow(12);
  assert.equal(again.ok, false);
  assert.match(again.error, /Jane-Doe-Data-Engineer-CV\.pdf/);
  assert.equal(fs.readFileSync(at(ACME[0]), "utf8"), "annotated by hand");
  assert.equal(list().length, 3);
});

test("a job with no saved CV is refused", async (t) => {
  workspace(t);
  assert.equal((await fillApplyNow(99)).ok, false);
});
