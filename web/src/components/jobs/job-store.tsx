"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { scoreTone } from "@/lib/format";
import { resolveCliId } from "@/lib/saved-cli";
import { createWorkerFeedback } from "@/lib/worker-feedback.mjs";
import { readJobStream } from "@/lib/job-stream.mjs";
import { isPageOverflow } from "@/lib/pdf-button-state.mjs";
import { recordWorkerStreamFailure } from "@/lib/report/logbuf";
import { isClearableJob } from "@/lib/job-gate.mjs";
import { createJobsPersister, restoreStoredJobs, saveJobsAfterOpen } from "@/lib/jobs-persist.mjs";
import type { EVALUATION_GATE_REASONS } from "@/lib/evaluation-gate.mjs";
import { createRunSlots, DEFAULT_MAX_PARALLEL_RUNS, MAX_PARALLEL_RUNS_KEY, parseMaxParallelRuns } from "@/lib/run-slots.mjs";

export type JobStep = { kind: "tool" | "status"; label: string; ts: number };
export type JobGate = { reason: (typeof EVALUATION_GATE_REASONS)[number]; message: string; confirmationRequired: boolean };
export type JobResult = { score: number | null; summary: string; tone: "good" | "warn" | "bad" | "muted" };

export type Job = {
  id: string;
  title: string;
  subtitle?: string;
  page?: string; // route the job was launched from / refers to
  input?: string; // the URL/posting it processed (links inbox rows to their worker)
  kind?: string;
  evaluationSections?: string[];
  // A cover run's answers to modes/cover.md Step 6, kept so a failed run still
  // shows them on its run page and refills the form (#7441). Read through
  // storedCoverBrief(): a job restored from localStorage may predate this.
  brief?: Record<string, string>;
  batchId?: string; // groups jobs fired together (e.g. "evaluate all Anthropic")
  status: "running" | "done" | "error" | "gated";
  gate?: JobGate;
  steps: JobStep[];
  text: string;
  result?: JobResult;
  cost?: { tokens: number; usd?: number }; // per-run token cost (Claude result event) — local only
  reportN?: number | null;
  startedAt: number;
  endedAt?: number;
  // Background workers (run-hub.mjs): what started it, so a reload can start
  // a still-queued job again, and whether the server already owns it, so a
  // reload re-attaches instead of starting it twice.
  runOpts?: StartOpts;
  serverRun?: boolean;
};

export type StartOpts = { title: string; subtitle?: string; kind: string; input: string; page?: string; batchId?: string; brief?: Record<string, string>; evaluationSections?: string[]; evaluateAnyway?: boolean; notes?: string; agency?: string };

type Ctx = {
  jobs: Job[];
  ready: boolean;
  startJob: (opts: StartOpts) => string | null;
  removeJob: (id: string) => void;
  clearFinished: () => void;
};

const JobsContext = createContext<Ctx | null>(null);
export function useJobs() {
  const c = useContext(JobsContext);
  if (!c) throw new Error("useJobs must be used within <JobsProvider>");
  return c;
}

const JOBS_KEY = "career-ops:jobs";

function maxParallelRuns(): number {
  try {
    return parseMaxParallelRuns(localStorage.getItem(MAX_PARALLEL_RUNS_KEY));
  } catch {
    return DEFAULT_MAX_PARALLEL_RUNS;
  }
}
// A dropped stream whose worker may still be running on the server.
const LOST_CONNECTION = /^(Connection error|Connection ended before the server confirmed completion|Interrupted\. Check the pipeline)/;
// Set while the page unloads, so its aborted streams are not recorded as failures.
let pageLeaving = false;
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => { pageLeaving = true; });
  window.addEventListener("pageshow", () => { pageLeaving = false; });
}

// One pool per tab, shared by every JobsProvider render.
const runSlots = createRunSlots(maxParallelRuns);

function parseVerdict(text: string): JobResult {
  const m = text.match(/VERDICT:\s*([\d.]+)\s*\/\s*5\s*[—:|-]+\s*(.+)/i);
  if (m) {
    const score = parseFloat(m[1]);
    return { score, summary: m[2].trim().replace(/\s+/g, " ").slice(0, 90), tone: scoreTone(`${score}`) };
  }
  const s = text.match(/\b([0-5](?:\.\d)?)\s*\/\s*5\b/);
  if (s) {
    const score = parseFloat(s[1]);
    return { score, summary: "", tone: scoreTone(`${score}`) };
  }
  return { score: null, summary: "", tone: "muted" };
}

export function JobsProvider({ children }: { children: React.ReactNode }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [ready, setReady] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const feedback = useRef<ReturnType<typeof createWorkerFeedback> | null>(null);
  useEffect(() => {
    const owner = createWorkerFeedback(setAnnouncement);
    feedback.current = owner;
    return () => { owner.dispose(); feedback.current = null; };
  }, []);
  const seq = useRef(0);
  // Jobs removed while queued for a run slot; they must never start.
  const removed = useRef(new Set<string>());

  // Restore first. setReady in this effect, and save only on a later render
  // where ready is already true. Saving from a ref flipped in this same
  // commit still sees the initial empty list and writes it over storage.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(JOBS_KEY);
      const arr = raw ? JSON.parse(raw) : null;
      if (Array.isArray(arr)) {
        const restored: Job[] = restoreStoredJobs(arr, Date.now());
        setJobs(restored);
        // Workers run on the server, not in this page: pick the running ones back up.
        for (const j of restored) {
          if (j.status === "running" && j.runOpts) resumeRef.current?.(j);
        }
      }
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  // persist. Every streamed chunk replaces `jobs`, so writes go through the
  // persister: at once when nothing runs, at most once a second while a job
  // streams, and flushed when the page is hidden or the provider unmounts.
  const persister = useRef<ReturnType<typeof createJobsPersister<Job>> | null>(null);
  if (persister.current === null) {
    persister.current = createJobsPersister<Job>({
      write: (list) => {
        try {
          localStorage.setItem(JOBS_KEY, JSON.stringify(list.slice(0, 40)));
        } catch {
          /* quota */
        }
      },
      isActive: (list) => list.some((j) => j.status === "running"),
    });
  }
  useEffect(() => {
    const owner = persister.current;
    const flush = () => owner?.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  useEffect(() => {
    saveJobsAfterOpen(persister.current, ready, jobs);
  }, [jobs, ready]);

  const jobsRef = useRef<Job[]>([]);
  jobsRef.current = jobs;
  const patch = useCallback((id: string, fn: (j: Job) => Job) => {
    setJobs((js) => js.map((j) => (j.id === id ? fn(j) : j)));
  }, []);

  const runJob = useCallback(
    (job: Job, opts: StartOpts, attach: boolean) => {
      const id = job.id;
      // Declared before resolveCliId() so its stale-CLI notice lands in the log
      // sent to /api/runs/save, not only in the live job.
      const steps: JobStep[] = [];
      (async () => {
        // Heavy runs wait for a free slot (run-slots.mjs), so a shortlist does
        // not start every evaluation at once. A re-attached run takes one too,
        // so new runs still respect the limit after a reload.
        const release = await runSlots.acquire(opts.kind, (position) => {
          const step: JobStep = { kind: "status", label: `Queued: ${position} waiting (at most ${maxParallelRuns()} at once)`, ts: Date.now() };
          steps.push(step);
          patch(id, (j) => ({ ...j, steps: [...j.steps, step] }));
        });
        // Removed from the list while it waited: never start it.
        if (removed.current.has(id)) {
          removed.current.delete(id);
          release();
          return;
        }
        try {
          const cliId = attach ? "attached" : await resolveCliId((stale, replacement) => {
            const label = replacement
              ? `Saved CLI '${stale}' is not installed — using '${replacement}'`
              : `Saved CLI '${stale}' is not installed`;
            const step: JobStep = { kind: "status", label, ts: Date.now() };
            steps.push(step);
            patch(id, (j) => ({ ...j, steps: [...j.steps, step] }));
          });
          if (!cliId) {
            feedback.current?.push({ ...job, status: "error" });
            patch(id, (j) => ({
              ...j,
              status: "error",
              endedAt: Date.now(),
              steps: [...j.steps, { kind: "status", label: "No CLI configured — open Config and click Save config", ts: Date.now() }],
            }));
            return;
          }
          let text = "";
          let verdictLine = ""; // latched separately so the 8000-char tail can't drop it
          let doneTokens = 0; // per-run token cost, forwarded on the done event (#6)
          let doneCostUsd: number | null = null;
          let doneReportN: number | null = null;
          let finished = false;
          const finish = (status: "done" | "error" | "gated", lastLabel?: string, gate?: JobGate, quiet = false) => {
            // The page is going away: the worker keeps running on the server and
            // the next page re-attaches, so do not record this as a failure.
            if (finished || pageLeaving) return;
            finished = true;
            if (!quiet) feedback.current?.push({ ...job, status });
            const result = status === "done" ? parseVerdict(verdictLine || text) : undefined;
            const cost = status !== "error" && doneTokens > 0 ? { tokens: doneTokens, usd: doneCostUsd ?? undefined } : undefined;
            patch(id, (j) => ({
              ...j,
              status,
              gate,
              result,
              cost,
              reportN: doneReportN,
              endedAt: Date.now(),
              steps: lastLabel ? [...j.steps, { kind: "status", label: lastLabel, ts: Date.now() }] : j.steps,
            }));
            // persist a readable log file so the CLI/assistant can read past runs
            if (status === "done" || status === "gated") {
              fetch("/api/runs/save", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id, title: opts.title, subtitle: opts.subtitle, page: opts.page, input: opts.input, status, gate, result, cost, steps, output: text }),
              }).catch(() => {});
              // Tell server-snapshot surfaces (Today, pipeline) to refetch — the
              // worker just wrote a real tracker row / report they don't yet see.
              if (status === "done" && typeof window !== "undefined" && (opts.kind === "evaluate" || opts.kind === "pdf")) {
                window.dispatchEvent(new CustomEvent("co-job-done", { detail: { kind: opts.kind, input: opts.input } }));
              }
            }
            // A CV over its page budget still has its HTML kept: open the Studio to trim it.
            if (status === "error" && typeof window !== "undefined" && opts.kind === "pdf" && isPageOverflow(lastLabel)) {
              window.dispatchEvent(new CustomEvent("co-job-done", { detail: { kind: opts.kind, input: opts.input, overflow: true } }));
            }
          };

          const onProgress = (ev: { type: "tool"; name: string } | { type: "status"; label: string } | { type: "text"; text: string }) => {
            if (ev.type === "tool") {
              steps.push({ kind: "tool", label: ev.name, ts: Date.now() });
              patch(id, (j) => ({ ...j, steps: [...j.steps, { kind: "tool", label: ev.name, ts: Date.now() }] }));
            } else if (ev.type === "status") {
              steps.push({ kind: "status", label: ev.label, ts: Date.now() });
              patch(id, (j) => ({ ...j, steps: [...j.steps, { kind: "status", label: ev.label, ts: Date.now() }] }));
            } else if (ev.type === "text") {
              const full = text + ev.text;
              const vm = full.match(/VERDICT:[^\n]*/i);
              if (vm) verdictLine = vm[0];
              text = full.slice(-8000);
              patch(id, (j) => ({ ...j, text }));
            }
          };

          try {
            let attachNow = attach;
            let completion: Awaited<ReturnType<typeof readJobStream>> | null = null;
            for (let tries = 0; ; tries++) {
              if (!attachNow) patch(id, (j) => ({ ...j, serverRun: true }));
              let res: Response | null = null;
              try {
                res = attachNow
                  ? await fetch(`/api/run?id=${encodeURIComponent(id)}`)
                  : await fetch("/api/run", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ jobId: id, kind: opts.kind, input: opts.input, cliId, brief: opts.brief, evaluationSections: opts.evaluationSections, evaluateAnyway: opts.evaluateAnyway, notes: opts.notes, agency: opts.agency }),
                    });
              } catch {
                completion = { status: "error", message: "Connection error" };
              }
              if (res && attachNow && res.status === 404) {
                // A run found dead while restoring the page is history, not news: no announcement.
                finish("error", "Interrupted: the local server restarted before this worker finished. Run it again.", undefined, attach && tries === 0);
                return;
              }
              if (res && (!res.ok || !res.body)) {
                const e = await res.json().catch(() => ({}));
                finish("error", e.error || "Failed to start");
                return;
              }
              if (res?.body) completion = await readJobStream(res.body, onProgress, recordWorkerStreamFailure);
              // The connection dropped but the worker lives on the server: re-attach.
              const lost = completion?.status === "error" && LOST_CONNECTION.test(completion.message);
              if (!lost || tries >= 5 || pageLeaving || removed.current.has(id)) break;
              await new Promise((r) => setTimeout(r, 2000));
              attachNow = true;
              text = "";
              verdictLine = "";
              steps.length = 0;
              patch(id, (j) => ({ ...j, text: "", steps: [{ kind: "status", label: "Reconnecting to the worker…", ts: Date.now() }] }));
            }
            if (!completion) return;
            if (completion.status === "error") {
              finish("error", completion.message);
              return;
            }
            doneTokens = completion.tokens ?? 0;
            doneCostUsd = completion.costUsd ?? null;
            if (completion.status === "gated") {
              finish("gated", "Evaluation stopped — review the reason", {
                reason: completion.reason,
                message: completion.message,
                confirmationRequired: completion.confirmationRequired,
              });
              return;
            }
            doneReportN = typeof completion.reportN === "number" ? completion.reportN : null;
            finish("done", "Done");
          } catch {
            finish("error", "Connection error");
          }
        } finally {
          release();
        }
      })();
    },
    [patch],
  );
  const resumeRef = useRef<((job: Job) => void) | null>(null);
  resumeRef.current = (job: Job) => {
    if (!job.runOpts) return;
    if (job.serverRun) {
      // The replay starts from the first event, so start the log over.
      patch(job.id, (j) => ({ ...j, text: "", steps: [{ kind: "status", label: "Re-attached to the running worker", ts: Date.now() }] }));
    }
    runJob(job, job.runOpts, Boolean(job.serverRun));
  };

  const startJob = useCallback(
    (opts: StartOpts): string | null => {
      const id = `job-${Date.now()}-${seq.current++}`;
      const job: Job = {
        id,
        title: opts.title,
        subtitle: opts.subtitle,
        page: opts.page,
        input: opts.input,
        kind: opts.kind,
        evaluationSections: opts.evaluationSections ? [...opts.evaluationSections] : undefined,
        brief: opts.brief ? { ...opts.brief } : undefined,
        batchId: opts.batchId,
        runOpts: opts,
        status: "running",
        steps: [{ kind: "status", label: "Starting…", ts: Date.now() }],
        text: "",
        startedAt: Date.now(),
      };
      setJobs((js) => [job, ...js]);
      runJob(job, opts, false);

      return id;
    },
    [runJob],
  );

  const removeJob = useCallback((id: string) => {
    removed.current.add(id);
    // Dismissing a running worker is the one way to stop it now that reloads don't.
    const target = jobsRef.current.find((j) => j.id === id);
    if (target?.status === "running" && target.serverRun) fetch(`/api/run?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
    setJobs((js) => js.filter((j) => j.id !== id));
  }, []);
  const clearFinished = useCallback(() => setJobs((js) => js.filter((j) => !isClearableJob(j))), []);

  // A new object only when the list or an action changes, not on every render
  // of this provider (the screen-reader announcement re-renders it too).
  const value = useMemo(() => ({ jobs, ready, startJob, removeJob, clearFinished }), [jobs, ready, startJob, removeJob, clearFinished]);

  return (
    <JobsContext.Provider value={value}>
      {children}
      <div role="status" aria-label="Worker task status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</div>
    </JobsContext.Provider>
  );
}
