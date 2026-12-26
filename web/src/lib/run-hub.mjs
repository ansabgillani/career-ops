/**
 * run-hub.mjs — keep /api/run workers alive independently of the page.
 *
 * The run route used to hand its NDJSON stream straight to the browser, and a
 * reload closed that request, which killed the CLI child. Now the route reads
 * its own stream into this hub, and the browser only subscribes: a reload or a
 * closed tab drops the subscriber, never the worker. A new page re-attaches by
 * job id and gets every event from the start, then the live ones.
 *
 * In memory, on globalThis so Next's per-route bundles share one map.
 * ponytail: a server restart still loses running workers and finished
 * buffers; persist the event log to disk if that ever matters.
 */

const KEEP_FINISHED_MS = 24 * 60 * 60 * 1000;
const MAX_RUNS = 200;
const ID_RE = /^job-\d{1,16}-\d{1,6}$/;
const enc = new TextEncoder();

/** @typedef {{ lines: string[], done: boolean, endedAt: number, subs: Set<(line: string | null) => void>, stop: () => void }} HubRun */

/** @type {Map<string, HubRun>} */
const runs = (globalThis.__careerOpsRunHub ??= new Map());

/** @param {unknown} id */
export function isRunId(id) {
  return typeof id === "string" && ID_RE.test(id);
}

/** @param {string} id */
export function hasRun(id) {
  return runs.has(id);
}

function prune(now) {
  for (const [id, run] of runs) {
    if (run.done && now - run.endedAt > KEEP_FINISHED_MS) runs.delete(id);
  }
  // Oldest finished first; a running worker is never evicted.
  for (const [id, run] of runs) {
    if (runs.size <= MAX_RUNS) break;
    if (run.done) runs.delete(id);
  }
}

/**
 * Hold the id while the route prepares the worker (reading the JD can take a
 * while), so a page that re-attaches in that window waits instead of 404ing.
 * @param {string} id
 */
export function reserveRun(id) {
  prune(Date.now());
  if (!runs.has(id)) runs.set(id, { lines: [], done: false, endedAt: 0, subs: new Set(), stop: () => {} });
}

/** @param {HubRun} run @param {string} line */
function emitTo(run, line) {
  // Keepalives go to live watchers only; replaying them is noise.
  if (!line.includes('"type":"keepalive"')) run.lines.push(line);
  for (const sub of run.subs) sub(line);
}

/** @param {HubRun} run */
function end(run) {
  run.done = true;
  run.endedAt = Date.now();
  for (const sub of run.subs) sub(null);
  run.subs.clear();
}

/**
 * The route refused before a worker started: record the error so a page that
 * re-attaches sees it too.
 * @param {string} id
 * @param {string} message
 */
export function failRun(id, message) {
  const run = runs.get(id);
  if (!run || run.done) return;
  emitTo(run, `${JSON.stringify({ type: "error", msg: message })}\n`);
  end(run);
}

/**
 * Take over a run's NDJSON stream. The hub reads it to the end whoever is
 * watching, so the worker runs until it finishes or `stopRun` is called.
 * @param {string} id
 * @param {ReadableStream<Uint8Array>} stream
 */
export function adoptRun(id, stream) {
  reserveRun(id);
  const run = /** @type {HubRun} */ (runs.get(id));
  const reader = stream.getReader();
  run.stop = () => { reader.cancel().catch(() => {}); };
  const emit = (line) => emitTo(run, line);
  (async () => {
    const decoder = new TextDecoder();
    let buf = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        buf += done ? decoder.decode() : decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf("\n")) !== -1) {
          emit(buf.slice(0, nl + 1));
          buf = buf.slice(nl + 1);
        }
        if (done) break;
      }
      if (buf.trim()) emit(`${buf}\n`);
    } catch {
      emit(`${JSON.stringify({ type: "error", msg: "The worker stream failed on the server." })}\n`);
    } finally {
      end(run);
    }
  })();
}

/**
 * A fresh NDJSON stream for one watcher: everything so far, then live events.
 * Cancelling it (a reload, a closed tab) only unsubscribes.
 * @param {string} id
 * @returns {ReadableStream<Uint8Array> | null}
 */
export function watchRun(id) {
  const run = runs.get(id);
  if (!run) return null;
  /** @type {((line: string | null) => void) | null} */
  let sub = null;
  return new ReadableStream({
    start(controller) {
      for (const line of run.lines) controller.enqueue(enc.encode(line));
      if (run.done) {
        controller.close();
        return;
      }
      sub = (line) => {
        try {
          if (line === null) controller.close();
          else controller.enqueue(enc.encode(line));
        } catch {
          if (sub) run.subs.delete(sub);
        }
      };
      run.subs.add(sub);
    },
    cancel() {
      if (sub) run.subs.delete(sub);
    },
  });
}

/** Stop a running worker on purpose (the user dismissed it). @param {string} id */
export function stopRun(id) {
  const run = runs.get(id);
  if (!run || run.done) return false;
  run.stop();
  return true;
}
