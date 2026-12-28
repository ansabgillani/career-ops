// The CV a person downloads or is shown in Finder carries the short name; the
// file in output/ keeps the long one the matchers need.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import "../helpers/web-ts-alias-loader.mjs";

const { shortNamedCv, uploadNameForCv } = await import("../../src/lib/apply/cv.ts");

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cv-short-name-"));
  const previous = process.env.CAREER_OPS_ROOT;
  process.env.CAREER_OPS_ROOT = root;
  t.after(() => {
    if (previous === undefined) delete process.env.CAREER_OPS_ROOT;
    else process.env.CAREER_OPS_ROOT = previous;
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const dir of ["output", "config", "data"]) fs.mkdirSync(path.join(root, dir));
  fs.writeFileSync(path.join(root, "config", "profile.yml"), "candidate:\n  full_name: Jane Mary Ann Doe\ncv:\n  file_name: Jane Doe\n");
  fs.writeFileSync(path.join(root, "data", "applications.md"), [
    "| # | Date | Company | Role | Score | Status | PDF | Report | Notes |",
    "|---|---|---|---|---|---|---|---|---|",
    "| 7 | 2026-12-01 | Acme | Data Engineer (Remote) | 4.0/5 | Evaluated | ✅ | [012](reports/012-acme-2026-12-01.md) | |",
    "",
  ].join("\n"));
  const file = path.join(root, "output", "cv-jane-mary-ann-doe-012-acme-2026-12-01.pdf");
  fs.writeFileSync(file, "%PDF one");
  return { root, file };
}

test("the name uses cv.file_name and the role of the row that links the report", (t) => {
  workspace(t);
  assert.equal(uploadNameForCv({ report: "012" }), "Jane-Doe-Data-Engineer-CV.pdf");
  assert.equal(uploadNameForCv({ application: "7" }), "Jane-Doe-Data-Engineer-CV.pdf");
  assert.equal(uploadNameForCv({ report: "012", kind: "cover" }), "Jane-Doe-Data-Engineer-Cover-Letter.pdf");
  assert.equal(uploadNameForCv({ report: "7" }), "Jane-Doe-CV.pdf", "a report number is not a row number");
});

test("the short copy is refreshed each time and the original stays", (t) => {
  const { file } = workspace(t);
  const copy = shortNamedCv(file, "Jane-Doe-CV.pdf");
  assert.equal(path.basename(copy), "Jane-Doe-CV.pdf");
  fs.writeFileSync(file, "%PDF two");
  assert.equal(shortNamedCv(file, "Jane-Doe-CV.pdf"), copy);
  assert.equal(fs.readFileSync(copy, "utf8"), "%PDF two");
  assert.equal(fs.existsSync(file), true);
});

test("a symlinked upload folder gets no copy", (t) => {
  const { root, file } = workspace(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "cv-short-name-out-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.symlinkSync(outside, path.join(root, "output", "upload"));
  assert.equal(shortNamedCv(file, "Jane-Doe-CV.pdf"), file);
  assert.deepEqual(fs.readdirSync(outside).flatMap((d) => fs.readdirSync(path.join(outside, d))), []);
});
