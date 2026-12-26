"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FileText, Loader2, Mail, RotateCcw, Sparkles, TriangleAlert } from "lucide-react";
import { readSavedCliId } from "@/lib/saved-cli";
import { useJobs } from "@/components/jobs/job-store";
import { CostBadge } from "@/components/cost/cost-badge";
import { coverDraftButtonState } from "@/lib/pdf-button-state.mjs";
import { COVER_TONES } from "@/lib/cover-tones.mjs";
import { COVER_QUESTIONS, storedCoverBrief } from "@/lib/cover-answers.mjs";
import { pipelineQuery } from "@/lib/pipeline-navigation.mjs";
import { CoverLetterEditor } from "@/components/jobs/cover-pdf-button";

// Fires the real career-ops `cover` mode (worker kind "cover") for THIS
// application. cover.md will not draft until the candidate answers its four
// Step 6 prompts, so the button opens those questions first. The draft lands in
// the run log. Rendering it to PDF is still the CLI's Step 9.

const fieldClass =
  "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand/50 focus:outline-none";

export function CoverDraftButton({ n, company, role }: { n: string; company: string; role?: string }) {
  const { jobs, startJob } = useJobs();
  const listQuery = pipelineQuery(useSearchParams().toString());
  const jobQuery = listQuery ? `?${listQuery}` : "";
  const [open, setOpen] = useState(false);
  const [savedBrief, setSavedBrief] = useState<Record<string, string> | null>(null);
  const job = useMemo(
    () => jobs.filter((j) => j.kind === "cover" && j.input === n).sort((a, b) => b.startedAt - a.startedAt)[0],
    [jobs, n],
  );
  const state = coverDraftButtonState(job);
  const formRef = useRef<HTMLFormElement>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  // "Add with AI": a suggested answer from the report and the user's own files,
  // written into the field for the user to edit before drafting.
  const addWithAi = async (question: string) => {
    const form = formRef.current;
    if (!form || aiBusy) return;
    const cliId = readSavedCliId();
    if (!cliId) return setAiError("No AI CLI is set up. Choose one in Config.");
    const answered = Object.fromEntries(COVER_QUESTIONS.map((q) => [q.name, String(new FormData(form).get(q.name) ?? "")]));
    setAiBusy(question);
    setAiError(null);
    try {
      const r = await fetch("/api/cover-suggest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n, question, answered, cliId }) });
      const body = (await r.json().catch(() => ({}))) as { answer?: string; error?: string };
      const field = form.elements.namedItem(question);
      if (r.ok && body.answer && field instanceof HTMLTextAreaElement) field.value = body.answer;
      else setAiError(body.error ?? "The suggestion failed.");
    } catch {
      setAiError("The suggestion failed. Is the dashboard still running?");
    } finally {
      setAiBusy(null);
    }
  };
  // savedBrief is lost when the user leaves the page, typically to read a failed
  // run's log, so fall back to the answers that run kept (#7441).
  const prefill = savedBrief ?? storedCoverBrief(job?.brief);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const brief = Object.fromEntries(["why", "problem", "approach", "tone"].map((k) => [k, String(data.get(k) ?? "")]));
    setSavedBrief(brief);
    startJob({ title: `Cover letter · ${company}`, subtitle: "draft for this role", kind: "cover", input: n, page: `/pipeline/${n}`, brief });
    setOpen(false);
  };

  if (state.kind === "running")
    return (
      <Link href={`/jobs/${state.jobId}${jobQuery}`} className="inline-flex items-center justify-center gap-1.5 rounded-full border border-brand/40 bg-brand-soft px-3 py-1 text-xs font-medium text-brand-text max-sm:min-h-[44px]">
        <Loader2 className="size-3.5 motion-safe:animate-spin" /> Drafting cover letter…
      </Link>
    );

  return (
    <>
      {state.kind === "ready" && job ? (
        <span className="inline-flex items-center gap-1">
          <Link
            href={`/jobs/${job.id}${jobQuery}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-500/15 dark:text-emerald-400 max-sm:min-h-[44px]"
          >
            <FileText className="size-3.5" /> View cover letter draft
          </Link>
          <button
            onClick={() => setOpen((o) => !o)}
            title="Draft the cover letter again"
            aria-expanded={open}
            className="inline-flex items-center justify-center rounded-full p-1 text-faint transition-colors hover:text-brand-text max-sm:min-h-[44px] max-sm:min-w-[44px]"
          >
            <RotateCcw className="size-3" />
          </button>
        </span>
      ) : (
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text max-sm:min-h-[44px]"
          title="Draft a cover letter for this role with your AI CLI"
        >
          <Mail className="size-3.5" /> Draft cover letter
        </button>
      )}
      {state.failure && (
        <Link
          href={`/jobs/${state.failure.jobId}${jobQuery}`}
          role="alert"
          title="Open the run log"
          className="inline-flex max-w-md items-start gap-1 text-xs text-red-700 hover:underline dark:text-red-400"
        >
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>Cover letter not drafted. {state.failure.reason}</span>
        </Link>
      )}
      <CoverLetterEditor key={n} n={n} draft={state.kind === "ready" ? job?.text : undefined} brief={job?.brief ?? savedBrief ?? undefined} company={company} role={role} />
      {open && (
        <form ref={formRef} onSubmit={submit} aria-label="Cover letter questions" className="basis-full rounded-2xl border border-border bg-surface/50 p-4">
          {COVER_QUESTIONS.map((q) => (
            <div key={q.name} className="mb-3">
              <div className="flex items-start justify-between gap-3">
                <label htmlFor={`cover-${q.name}`} className="block text-sm font-medium text-foreground">
                  {q.label}
                  <span className="block text-xs font-normal text-muted">{q.hint}</span>
                </label>
                <button
                  type="button"
                  onClick={() => addWithAi(q.name)}
                  disabled={aiBusy !== null}
                  title="Suggest an answer from the report and your CV. You can edit it."
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand/40 px-2.5 py-1 text-xs font-medium text-brand-text transition-colors hover:bg-brand-soft disabled:opacity-50 max-sm:min-h-[44px]"
                >
                  {aiBusy === q.name ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Add with AI
                </button>
              </div>
              <textarea id={`cover-${q.name}`} name={q.name} required maxLength={1000} rows={2} defaultValue={prefill?.[q.name] ?? ""} className={fieldClass} />
            </div>
          ))}
          {aiBusy && <p className="mb-3 text-xs text-muted">Your AI CLI is reading the report and your CV. This uses tokens and can take a minute.</p>}
          {aiError && <p role="alert" className="mb-3 text-xs text-red-700 dark:text-red-300">{aiError}</p>}
          <label className="mb-4 block text-sm font-medium text-foreground">
            Tone
            <select name="tone" defaultValue={prefill?.tone || "founder"} className={fieldClass}>
              {Object.entries(COVER_TONES).map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground shadow-sm transition-colors hover:bg-brand-200 max-sm:min-h-[44px]">
              <Mail className="size-3.5" /> Draft letter
            </button>
            <CostBadge kind="spend" size="xs" />
            <button type="button" onClick={() => setOpen(false)} className="text-xs text-muted hover:text-brand-text max-sm:min-h-[44px]">
              Cancel
            </button>
          </div>
        </form>
      )}
    </>
  );
}
