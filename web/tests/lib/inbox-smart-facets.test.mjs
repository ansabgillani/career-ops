// Local (2026-12-10): smarter inbox facets in src/lib/inbox.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isGermanTitle, matchesQuery, placesOf, roleTypesOf, seniorityFromTitle, siteOf } from "../../src/lib/inbox.ts";

test("search: words AND, commas OR, minus excludes", () => {
  const row = "Acme Senior AI Engineer Berlin";
  assert.ok(matchesQuery(row, "ai engineer"));
  assert.ok(matchesQuery(row, "llm, ai"));
  assert.ok(!matchesQuery(row, "llm, frontend"));
  assert.ok(!matchesQuery(row, "engineer -senior"));
  assert.ok(matchesQuery(row, ""));
});

test("places fold spellings and spot roles outside Germany", () => {
  assert.deepEqual(placesOf("München"), ["munich"]);
  assert.deepEqual(placesOf("Berlin · Germany"), ["berlin"]);
  assert.deepEqual(placesOf("Germany, Remote"), ["remote"]);
  assert.deepEqual(placesOf("Remote, U.S."), ["remote", "abroad"]);
  assert.deepEqual(placesOf("London, United Kingdom"), ["abroad"]);
  assert.deepEqual(placesOf("Remote"), ["remote"]);
});

test("role, level, site and language come from the row text", () => {
  assert.deepEqual(roleTypesOf("Senior Backend Engineer (AI Platform)"), ["ai", "backend", "platform"]);
  assert.deepEqual(roleTypesOf("Full-Stack Engineer"), ["fullstack"]);
  assert.equal(seniorityFromTitle("Werkstudent Software Engineering"), "intern");
  assert.equal(seniorityFromTitle("Softwareentwickler (m/w/d)"), "mid");
  assert.equal(seniorityFromTitle("Teamleiter Softwareentwicklung"), "lead");
  assert.deepEqual(siteOf("https://xitaso.jobs.personio.de/job/1"), { label: "Personio", board: false });
  assert.deepEqual(siteOf("https://www.xing.com/jobs/x-1"), { label: "XING", board: true });
  assert.deepEqual(siteOf("https://careers.example.com/1"), { label: "Company careers page", board: false });
  assert.ok(isGermanTitle("Softwareentwickler KI / AI Engineer (m/w/d)"));
  assert.ok(!isGermanTitle("Senior AI Engineer (m/w/d)"));
});
