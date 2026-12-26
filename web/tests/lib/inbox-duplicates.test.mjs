import { test } from "node:test";
import assert from "node:assert/strict";
import { findDuplicateGroups } from "../../src/lib/inbox-duplicates.mjs";

const pairs = (groups) => groups.map((g) => [g.keep.url, g.extras.map((j) => j.url).sort()]);

test("same job on an aggregator and the employer board: keep the employer link", () => {
  const agg = { url: "https://startupmap.one/job/rust-sw-eng-quantum-systems-k", company: "Quantum Systems", role: "Rust Software Engineer - Rust / C++ (m/f/d)" };
  const own = { url: "https://career.quantum-systems.com/o/rust-software-engineer", company: "Quantum-Systems", role: "Rust Software Engineer - Rust / C++ (m/f/d)" };
  assert.deepEqual(pairs(findDuplicateGroups([agg, own])), [[own.url, [agg.url]]]);
});

test("gender tags, legal forms, punctuation and word order do not split a job", () => {
  const jobs = [
    { url: "https://a.test/1", company: "EDGITAL GmbH", role: "Applied AI / Machine Learning Engineer (m/w/d)" },
    { url: "https://a.test/2", company: "EDGITAL", role: "Applied AI Engineer / Machine Learning Engineer" },
  ];
  assert.equal(findDuplicateGroups(jobs).length, 1);
});

test("different sites decorate one job differently: still one job", () => {
  const cases = [
    ["DevOps Engineer (m/w/d) - Cologne", "DevOps Engineer - You build it, you run it! (m/w/d)"],
    ["(Senior) Full Stack Engineer (m/f/x) - Based in Germany", "Senior Full-Stack Engineer"],
    ["Senior Cloud Platform Engineer (m/w/d) - Azure & IaC", "Senior Cloud Platform Engineer (m/w/d) - Azure & Infrastructure as Code"],
    ["Staff AI Engineer - Grafana AI/ML / Sweden / Remote", "Staff AI Engineer (Grafana AI/ML)"],
    ["Senior Full Stack Engineer with German (f/m/x) - Government Solutions", "Senior Full Stack Engineer"],
  ];
  for (const [a, b] of cases) {
    const groups = findDuplicateGroups([
      { url: "https://germantechjobs.de/x", company: "Acme GmbH", role: a },
      { url: "https://www.arbeitsagentur.de/y", company: "Acme", role: b },
    ]);
    assert.equal(groups.length, 1, `${a} ≈ ${b}`);
    assert.equal(groups[0].reworded, true);
  }
});

test("one site listing two openings with the same head is not a duplicate", () => {
  const jobs = [
    { url: "https://sumup.com/careers/1", company: "SumUp", role: "Senior Backend Engineer - Identity" },
    { url: "https://sumup.com/careers/2", company: "SumUp", role: "Senior Backend Engineer - Run & Grow" },
    { url: "https://x.test/3", company: "Taktile", role: "Senior Backend Engineer (Platform)" },
    { url: "https://x.test/4", company: "Taktile", role: "Senior Backend Engineer (Context Layer)" },
  ];
  assert.deepEqual(findDuplicateGroups(jobs), []);
});

test("different seniority, role or company is never a duplicate, even across sites", () => {
  const jobs = [
    { url: "https://a.test/1", company: "Parloa", role: "Senior Software Engineer" },
    { url: "https://b.test/2", company: "Parloa", role: "Staff Software Engineer" },
    { url: "https://c.test/3", company: "LiveEO", role: "DevOps Engineer" },
    { url: "https://d.test/4", company: "LiveEO", role: "Senior DevOps/Platform Engineer" },
    { url: "https://e.test/5", company: "Other", role: "Senior Software Engineer" },
  ];
  assert.deepEqual(findDuplicateGroups(jobs), []);
});

test("without an employer link, the newest posted date is kept", () => {
  const old = { url: "https://a.test/1", company: "Acme", role: "Data Engineer", postedAt: "2026-01-01" };
  const fresh = { url: "https://b.test/2", company: "Acme", role: "Data Engineer", postedAt: "2026-11-01" };
  assert.deepEqual(pairs(findDuplicateGroups([old, fresh])), [[fresh.url, [old.url]]]);
});

test("per-city copies are one job; a bare title is not pinned to one of two openings", () => {
  const cities = findDuplicateGroups([
    { url: "https://germantechjobs.de/a", company: "mgm", role: "DevOps Engineer (m/w/d) - Cologne" },
    { url: "https://germantechjobs.de/b", company: "mgm", role: "DevOps Engineer (m/w/d) - Hamburg" },
    { url: "https://arbeitsagentur.de/c", company: "mgm", role: "DevOps Engineer - You build it", location: "Köln · Hamburg · Cologne" },
  ]);
  assert.equal(cities.length, 1);
  assert.equal(cities[0].extras.length, 2);

  const ambiguous = findDuplicateGroups([
    { url: "https://germantechjobs.de/a", company: "ABOUT YOU SE & Co. KG", role: "Senior Backend Engineer (all genders)" },
    { url: "https://startup.jobs/b", company: "ABOUT YOU SE & Co. KG", role: "Senior Backend Engineer - Ranking Systems (all genders)", location: "Hamburg, Germany" },
    { url: "https://startup.jobs/c", company: "ABOUT YOU SE & Co. KG", role: "Senior Backend Engineer - Sorting (all genders)", location: "Hamburg, Germany" },
  ]);
  assert.deepEqual(ambiguous, []);
});
