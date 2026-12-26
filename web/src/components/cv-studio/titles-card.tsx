"use client";

import type { StudioAction, StudioDoc, StudioEdits } from "@/lib/cv-studio/studio.mjs";

const LABEL: Record<string, string> = { headline: "Headline", section: "Section", role: "Job title", project: "Project", education: "Degree" };

// Every title in the CV, editable in place. A blank field, or the CV's own
// wording, puts the original back.
export function TitlesCard({ doc, edits, dispatch }: { doc: StudioDoc; edits: StudioEdits; dispatch: (a: StudioAction) => void }) {
  const titles = doc.titles ?? [];
  if (!titles.length) return null;
  const commit = (id: string, text: string) => dispatch({ type: "title", id, text });
  return (
    <details className="rounded-2xl border border-border bg-surface/40 p-4" open>
      <summary className="cursor-pointer text-sm font-medium text-foreground">
        Titles <span className="font-normal text-muted">· headline, sections, job titles, projects, degrees</span>
      </summary>
      <p className="mt-1 text-xs text-muted">Job titles should be the ones you actually held. Clear a field to restore the original.</p>
      <div className="mt-3 grid gap-2">
        {titles.map((t) => {
          const value = edits.titles?.[t.id] ?? t.text;
          return (
            <label key={t.id} className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-2 text-xs">
              <span className="truncate text-muted" title={t.context || undefined}>
                {LABEL[t.kind] ?? t.kind}
                {t.context ? ` · ${t.context}` : ""}
              </span>
              <input
                key={value}
                defaultValue={value}
                onBlur={(e) => commit(t.id, e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") {
                    e.currentTarget.value = value;
                    e.currentTarget.blur();
                  }
                }}
                className={`w-full rounded-lg border bg-background px-2.5 py-1.5 text-sm text-foreground focus:border-brand/50 focus:outline-none ${edits.titles?.[t.id] ? "border-brand/40" : "border-border"}`}
              />
            </label>
          );
        })}
      </div>
    </details>
  );
}
