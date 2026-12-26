// Workers outlive the page: the hub reads the run to the end, a watcher that
// leaves does not stop it, and a late watcher replays everything.
import { test } from "node:test";
import assert from "node:assert/strict";
import { adoptRun, failRun, isRunId, reserveRun, stopRun, watchRun } from "../../src/lib/run-hub.mjs";

const enc = new TextEncoder();
const read = async (stream) => new Response(stream).text();

function source() {
  let ctl;
  let cancelled = false;
  const stream = new ReadableStream({ start(c) { ctl = c; }, cancel() { cancelled = true; } });
  return { stream, push: (o) => ctl.enqueue(enc.encode(JSON.stringify(o) + "\n")), close: () => ctl.close(), cancelled: () => cancelled };
}

test("a watcher leaving does not stop the worker; a late watcher replays it", async () => {
  const src = source();
  adoptRun("job-1-0", src.stream);
  const first = watchRun("job-1-0").getReader();
  src.push({ type: "status", label: "a" });
  await first.read();
  await first.cancel(); // the page reloads
  src.push({ type: "keepalive" });
  src.push({ type: "done" });
  src.close();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(src.cancelled(), false, "the worker was not cancelled");
  const replay = await read(watchRun("job-1-0"));
  assert.equal(replay, '{"type":"status","label":"a"}\n{"type":"done"}\n');
});

test("stopRun cancels the worker; failRun records a refusal", async () => {
  const src = source();
  adoptRun("job-2-0", src.stream);
  assert.equal(stopRun("job-2-0"), true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(src.cancelled(), true);
  reserveRun("job-3-0");
  const pending = read(watchRun("job-3-0"));
  failRun("job-3-0", "nope");
  assert.match(await pending, /"type":"error","msg":"nope"/);
  assert.equal(watchRun("job-9-9"), null);
  assert.equal(isRunId("job-1-0"), true);
  assert.equal(isRunId("../x"), false);
});
