"use client";

import { useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { coverageBand } from "@/lib/keyword-coverage.mjs";
import { readSavedCliId } from "@/lib/saved-cli";

// Reports from focused evaluations (or older ones) have no keyword list; this
// asks the AI CLI to extract one from the archived JD and writes it into the report.
function ExtractKeywords({ n }: { n: string }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "running" } | { kind: "failed"; error: string }>({ kind: "idle" });
  const run = async () => {
    const cliId = readSavedCliId();
    if (!cliId) return setState({ kind: "failed", error: "No AI CLI is set up. Choose one in Config." });
    setState({ kind: "running" });
    try {
      const r = await fetch("/api/report-keywords", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n, cliId }) });
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) return setState({ kind: "failed", error: data.error ?? "Extraction failed." });
      window.location.reload();
    } catch {
      setState({ kind: "failed", error: "Extraction failed. Try again." });
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <button type="button" onClick={run} disabled={state.kind === "running"} className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs text-foreground hover:border-brand/40 hover:text-brand-text disabled:opacity-60">
        {state.kind === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        {state.kind === "running" ? "Extracting keywords from the job description…" : "Extract keywords from the job description"}
      </button>
      {state.kind === "failed" && <span className="text-xs text-red-500" role="alert">{state.error}</span>}
    </div>
  );
}

export function CoverageMeter({ n, coverage, dropped, onAdd, mustHave = [] }: { mustHave?: string[]; n?: string; coverage: { present: string[]; missing: string[]; pct: number | null }; dropped: string[]; onAdd?: (keyword: string) => string }) {
  const [added, setAdded] = useState("");
  const total = coverage.present.length + coverage.missing.length;
  if (!total) {
    return (
      <div className="rounded-2xl border border-border bg-surface/40 px-5 py-3 text-sm text-muted">
        <p>This report has no extracted keywords, so coverage is not measured.</p>
        {n && <ExtractKeywords n={n} />}
      </div>
    );
  }
  const missing = [...coverage.missing].sort((a, b) => Number(mustHave.includes(b)) - Number(mustHave.includes(a)));
  const band = coverageBand(coverage.pct);
  const bar = { high: "bg-emerald-500", mid: "bg-amber-500", low: "bg-red-400", unknown: "bg-muted" }[band];
  return (
    <section aria-label="Keyword coverage" className="rounded-2xl border border-border bg-surface/40 px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-foreground">Job keyword coverage</h2>
        <p className="font-mono text-sm text-foreground" data-testid="coverage-count">
          {coverage.present.length}/{total} · {coverage.pct}%
        </p>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted/20" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={coverage.pct ?? 0}>
        <div className={cn("h-full rounded-full transition-[width] duration-300", bar)} style={{ width: `${coverage.pct ?? 0}%` }} />
      </div>
      {dropped.length > 0 && (
        <p className="mt-2 text-xs text-amber-800 dark:text-amber-300" role="status">
          Your edits removed {dropped.join(", ")}, which the tailored CV covered.
        </p>
      )}
      {added && <p className="mt-2 text-xs text-emerald-800 dark:text-emerald-300" role="status">{added}</p>}
      {coverage.missing.length > 0 && !onAdd && (
        <p className="mt-2 text-xs text-muted">
          Missing: {coverage.missing.join(", ")}. Add one only if it is true for you.
        </p>
      )}
      {coverage.missing.length > 0 && onAdd && (
        <div className="mt-2">
          <p className="text-xs text-muted">Missing. Click one to add it to Skills, in the row it fits, only if it is true for you. Or work it into a bullet below.</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {missing.map((k) => (
              <li key={k}>
                <button type="button" onClick={() => setAdded(`${k} added to ${onAdd(k)}.`)} className="rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs text-muted hover:border-brand/40 hover:text-brand-text">
                  + {k}
                  {mustHave.includes(k) && <span className="ml-1 font-medium text-red-700 dark:text-red-300">must-have</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
