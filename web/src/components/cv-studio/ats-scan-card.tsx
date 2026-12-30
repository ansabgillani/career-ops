"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, CircleHelp, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AtsScan } from "@/lib/ats-scan/server";
import type { StudioEdits } from "@/lib/cv-studio/studio.mjs";

const BAD = "text-red-700 dark:text-red-300";
const UNSURE = "text-amber-800 dark:text-amber-300";
const GOOD = "text-emerald-800 dark:text-emerald-300";

/** Reads the CV the way an applicant tracking system does. Runs on this computer, without AI. */
export function AtsScanCard({ n, edits, saved, children }: { n: string; edits: StudioEdits; saved: boolean; children: (mustHave: string[]) => ReactNode }) {
  const [scan, setScan] = useState<AtsScan | null>(null);
  const [error, setError] = useState("");

  // On open, after each change, and again once a save has written a new PDF.
  useEffect(() => {
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/cv-studio/${encodeURIComponent(n)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "scan", edits }), signal: stop.signal });
        const result = r.ok ? ((await r.json()) as AtsScan | { noPdf: true }) : null;
        if (result && !("noPdf" in result)) {
          setScan(result);
          setError("");
        } else {
          setScan(null);
          setError(result ? "There is no PDF of this CV yet. Save for apply to create it, and the scan runs." : "The scan could not read this CV. Reload the page to try again.");
        }
      } catch {
        if (!stop.signal.aborted) setError("The scan did not run. Is the dashboard still running?");
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [n, edits, saved]);

  if (!scan) {
    return (
      <>
        <section aria-label="ATS scan" className="rounded-2xl border border-border bg-surface/40 px-5 py-4 text-sm text-muted">{error || "Scanning the PDF…"}</section>
        {children([])}
      </>
    );
  }

  const { system } = scan;
  const wrong = scan.fields.filter((f) => !f.ok);
  const own = scan.scores.find((s) => s.id === system.id);
  return (
    <>
      <section aria-label="ATS scan" className="rounded-2xl border border-border bg-surface/40 px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium text-foreground">ATS scan{system.name && `: ${system.name}`}</h2>
          <p className={cn("text-sm", wrong.length ? BAD : GOOD)} role="status">
            {wrong.length ? `${wrong.length} ${wrong.length === 1 ? "problem" : "problems"} in the PDF` : "Everything was read correctly"}
          </p>
        </div>
        {own && (
          <p className="mt-1 text-sm text-foreground">
            Simulated {own.name} score: {own.score} out of 100. The pass mark used here is {own.pass}. Both are estimates.
          </p>
        )}
        {system.about && (
          <p className="mt-1 text-xs text-muted">
            {system.about}{" "}
            {system.source && (
              <a href={system.source} target="_blank" rel="noreferrer" className="underline">
                {system.name}’s own help page
              </a>
            )}
          </p>
        )}
        {scan.changed && <p className={cn("mt-2 text-xs", UNSURE)}>You changed the CV since this PDF was made. Keywords and scores are up to date. Save for apply to check the fields below in the new PDF.</p>}
        {error && <p className={cn("mt-2 text-xs", BAD)}>{error}</p>}

        <h3 className="mt-4 text-xs font-medium text-foreground">What the system reads</h3>
        <dl className="mt-1.5 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {scan.fields.map((f) => (
            <div key={f.label} className="flex min-w-0 items-start gap-2">
              {f.ok ? <Check aria-label="Read" className={cn("mt-0.5 size-4 shrink-0", GOOD)} /> : <X aria-label="Problem" className={cn("mt-0.5 size-4 shrink-0", BAD)} />}
              <div className="min-w-0">
                <dt className="text-xs text-muted">
                  {f.label}
                  {system.fields.includes(f.label) && <span className="ml-1.5 rounded bg-brand-soft px-1 text-brand-text">{system.name}</span>}
                </dt>
                <dd className={cn("break-words", !f.ok && BAD)}>{[f.read, f.note].filter(Boolean).join(". ")}</dd>
              </div>
            </div>
          ))}
        </dl>
        <details className="mt-3 text-sm" open={scan.jobs.some((j) => !j.ok)}>
          <summary className="cursor-pointer text-xs text-muted hover:text-brand-text">Jobs as read</summary>
          <ul className="mt-1.5 space-y-1">
            {scan.jobs.map((j, i) => (
              <li key={i} className={cn(!j.ok && BAD)}>
                {j.title || "No title"}, {j.company || "no company"}, {j.dates}
                {j.note && `. ${j.note}`}
              </li>
            ))}
          </ul>
        </details>
      </section>

      {children(scan.mustHave)}

      {scan.met + scan.open.length > 0 && (
        <section aria-label="Job requirements" className="rounded-2xl border border-border bg-surface/40 px-5 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-sm font-medium text-foreground">Job requirements</h2>
            <p className="text-sm text-muted">
              {scan.met} met, {scan.open.filter((r) => r.status === "unclear").length} unclear, {scan.open.filter((r) => r.status === "missing").length} not met
            </p>
          </div>
          <p className="mt-1 text-xs text-muted">
            From this job’s evaluation, which compared the ad with cv.md. {system.id === "ashby" && "Ashby’s AI review judges criteria in the same three ways, but the employer writes its own list."}
          </p>
          <ul className="mt-2 space-y-1.5">
            {scan.open.map((r, i) => (
              <li key={i}>
                <details className="text-sm">
                  <summary className="flex cursor-pointer items-start gap-2 hover:text-brand-text">
                    {r.status === "missing" ? <X aria-label="Not met" className={cn("mt-0.5 size-4 shrink-0", BAD)} /> : <CircleHelp aria-label="Unclear" className={cn("mt-0.5 size-4 shrink-0", UNSURE)} />}
                    <span>
                      {r.text} <span className="text-xs text-muted">{r.importance}</span>
                    </span>
                  </summary>
                  <p className="ml-6 mt-1 text-xs text-muted">{r.evidence || "The evaluation gives no detail."}</p>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="rounded-2xl border border-border bg-surface/40 px-5 py-3 text-sm">
        <summary className="cursor-pointer text-muted hover:text-brand-text">Show all systems</summary>
        <p className="mt-2 text-xs text-muted">Estimates from the open-source project ats-screener. No vendor publishes its scoring, and most show recruiters no score.</p>
        <table className="mt-2 w-full text-left">
          <thead className="text-xs text-muted">
            <tr>
              <th className="py-1 font-normal">System</th>
              <th className="py-1 font-normal">Score</th>
              <th className="py-1 font-normal">Pass mark</th>
              <th className="py-1 font-normal">Keywords</th>
              <th className="py-1 font-normal">Bullets with a number</th>
            </tr>
          </thead>
          <tbody>
            {scan.scores.map((s) => (
              <tr key={s.id} className={cn(s.id === system.id && "font-medium")}>
                <td className="py-1">{s.name}</td>
                <td className={cn("py-1 tabular-nums", s.passes ? GOOD : BAD)}>{s.score}</td>
                <td className="py-1 tabular-nums text-muted">{s.pass}</td>
                <td className="py-1 tabular-nums text-muted">{s.parts.keywords}%</td>
                <td className="py-1 tabular-nums text-muted">{s.parts.numbers}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
