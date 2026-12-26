"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useJobs } from "@/components/jobs/job-store";

// "Evaluate anyway" with a notes box: the user's extra instructions or missing
// details (e.g. "I have German B2", "relocation is fine") ride along to the worker.
export function EvaluateAnyway({ input, title, subtitle, page, evaluationSections, label = "Evaluate anyway", collapsed = false, anyway = true, askAgency = false }: {
  input: string;
  title: string;
  subtitle?: string;
  page?: string;
  evaluationSections?: string[];
  label?: string;
  /** Show only a pill that opens the box (for a finished evaluation). */
  collapsed?: boolean;
  /** Tell the worker the user overrides an earlier stop; off for a plain retry of a failed run. */
  anyway?: boolean;
  /** Agency stop: ask which agency the posting came through (the confirmation the gate waits for). */
  askAgency?: boolean;
}) {
  const { startJob } = useJobs();
  const router = useRouter();
  const [notes, setNotes] = useState("");
  const [agency, setAgency] = useState("");

  const run = (e: FormEvent) => {
    e.preventDefault();
    const next = startJob({ title, subtitle, kind: "evaluate", input, page, evaluationSections, evaluateAnyway: anyway, notes: notes.trim() || undefined, agency: askAgency ? agency.trim() : undefined });
    if (next) router.push(`/jobs/${next}`);
  };

  const form = (
    <form onSubmit={run} className="mt-3 w-full">
      {askAgency && (
        <label className="mb-2 block text-xs font-medium text-muted">
          Agency or recruiter this posting came through
          <input
            value={agency}
            onChange={(e) => setAgency(e.target.value)}
            required
            maxLength={200}
            placeholder="e.g. PELIUM Executive Search"
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand/50 focus:outline-none"
          />
        </label>
      )}
      <label className="block text-xs font-medium text-muted">
        Further instructions or missing details (optional)
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={20000}
          rows={3}
          placeholder="e.g. I speak German at B2. Relocation to Munich is fine. Weigh the LLM work more than the frontend part."
          className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand/50 focus:outline-none"
        />
      </label>
      <button
        type="submit"
        className="mt-2 rounded-md bg-brand px-3 py-2 text-sm font-medium text-brand-foreground transition-opacity hover:opacity-90"
      >
        {label}
      </button>
    </form>
  );
  if (!collapsed) return form;
  return (
    <details className="open:basis-full">
      <summary className="inline-flex cursor-pointer list-none items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text max-sm:min-h-[44px]">
        {label}
      </summary>
      {form}
    </details>
  );
}
