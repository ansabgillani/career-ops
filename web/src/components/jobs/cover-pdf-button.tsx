"use client";

import { useId, useState, type FormEvent } from "react";
import { Download, FileDown, Loader2, Pencil } from "lucide-react";
import { readSavedCliId } from "@/lib/saved-cli";
import { extractLetter, normalizeLetter } from "@/lib/cover-pdf.mjs";

const pill = "inline-flex items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text disabled:opacity-50 max-sm:min-h-[44px]";
const input = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground";

const fields = [
  ["role_title", "Role title", 1, true],
  ["company", "Company", 1],
  ["city", "City", 1],
  ["date", "Date", 1],
  ["greeting", "Greeting", 1],
  ["opening", "Opening", 3, true],
  ["profile_intro", "Profile introduction", 3, true],
  ["problems_section", "How you can help", 4],
  ["closing", "Closing", 3],
  ["language_closing", "Language note", 2],
] as const;

type Letter = Partial<Record<(typeof fields)[number][0], string>> & {
  achievements?: { lead: string; impact: string }[];
};

export function CoverLetterEditor({ n, draft, brief, company, role }: {
  n: string; draft?: string; brief?: Record<string, string>; company?: string; role?: string;
}) {
  const storageKey = `career-ops:cover-letter:${n}`;
  const fieldId = useId();
  const [visible, setVisible] = useState(false);
  const [letter, setLetter] = useState<Letter | null>(null);
  const [busy, setBusy] = useState<"loading" | "rendering" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pdf, setPdf] = useState<{ url: string; warning?: string | null } | null>(null);

  function change(next: Letter) {
    setLetter(next);
    setSaved(false);
    setError(null);
    setPdf(null);
  }

  async function loadGenerated() {
    const parsed: Letter | null = extractLetter(draft);
    if (parsed) return change(parsed);
    setBusy("loading");
    setError(null);
    try {
      const r = await fetch("/api/cover-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ n, draft, prepare: true, cliId: readSavedCliId() }),
      });
      const body = await r.json();
      if (!r.ok || !body.letter) throw new Error(body.error ?? "Could not load the generated draft.");
      change(body.letter);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the generated draft.");
    } finally {
      setBusy(null);
    }
  }

  function open() {
    setVisible(true);
    if (letter) return;
    const blank = { company, role_title: role, greeting: "Dear Hiring Team," };
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        change(JSON.parse(stored));
        setSaved(true);
        return;
      }
    } catch {
      change(blank);
      setError("The saved draft could not be read from this browser.");
      return;
    }
    change(blank);
    if (draft) void loadGenerated();
  }

  function save() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(letter));
      setSaved(true);
      setError(null);
    } catch {
      setError("The browser could not save this draft.");
    }
  }

  async function render(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy("rendering");
    setPdf(null);
    setError(null);
    try {
      const r = await fetch("/api/cover-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ n, letter, brief }),
      });
      const body = await r.json();
      if (!r.ok || !body.url) throw new Error([body.error ?? "The PDF was not written.", body.detail].filter(Boolean).join("\n"));
      setPdf({ url: body.url, warning: body.warning });
      save();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The PDF was not written.");
    } finally {
      setBusy(null);
    }
  }

  if (!visible || !letter) return <button type="button" className={pill} onClick={open}><Pencil className="size-3.5" /> Edit cover letter</button>;

  const achievements = letter.achievements ?? [];
  return (
    <form onSubmit={render} aria-label="Cover letter editor" className="w-full basis-full space-y-4 rounded-2xl border border-border bg-surface/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">Edit cover letter</h2>
        {draft && <button type="button" className={pill} onClick={loadGenerated} disabled={busy !== null}>Load generated draft</button>}
      </div>
      <fieldset disabled={busy !== null} className="space-y-4">
        {fields.map(([name, label, rows, required]) => (
          <div key={name}>
            <label htmlFor={`${fieldId}-${name}`} className="block text-sm font-medium text-foreground">{label}</label>
            {rows === 1
              ? <input id={`${fieldId}-${name}`} className={input} value={letter[name] ?? ""} required={required} onChange={(e) => change({ ...letter, [name]: e.target.value })} />
              : <textarea id={`${fieldId}-${name}`} className={input} rows={rows} value={letter[name] ?? ""} required={required} onChange={(e) => change({ ...letter, [name]: e.target.value })} />}
            {name === "profile_intro" && (
              <fieldset className="mt-4 space-y-2">
                <legend className="text-sm font-medium text-foreground">Achievements</legend>
                {achievements.map((achievement, i) => (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    {(["lead", "impact"] as const).map((part) => (
                      <label key={part} className="min-w-40 flex-1 text-xs text-muted">
                        {part === "lead" ? "Lead" : "Impact"}
                        <input className={input} value={achievement[part]} onChange={(e) => change({ ...letter, achievements: achievements.map((a, index) => i === index ? { ...a, [part]: e.target.value } : a) })} />
                      </label>
                    ))}
                    <button type="button" className={pill} aria-label={`Remove achievement ${i + 1}`} onClick={() => change({ ...letter, achievements: achievements.filter((_, index) => i !== index) })}>Remove</button>
                  </div>
                ))}
                <button type="button" className={pill} onClick={() => change({ ...letter, achievements: [...achievements, { lead: "", impact: "" }] })}>Add achievement</button>
              </fieldset>
            )}
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={pill} onClick={save} disabled={busy !== null}>Save draft</button>
        <button type="submit" className={pill} disabled={busy !== null || !normalizeLetter(letter)}>
          <FileDown className="size-3.5" /> Save cover as PDF
        </button>
        {pdf && (
          <>
            <a href={pdf.url} target="_blank" rel="noreferrer" className={pill}>Open PDF</a>
            <a href={pdf.url} download className={pill}><Download className="size-3.5" /> Download PDF</a>
          </>
        )}
        <button type="button" className={pill} disabled={busy !== null} onClick={() => setVisible(false)}>Close editor</button>
      </div>
      {busy && <p role="status" className="flex items-center gap-2 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" /> {busy === "loading" ? "Loading generated draft…" : "Rendering PDF…"}</p>}
      {saved && <p role="status" className="text-xs text-muted">Draft saved in this browser.</p>}
      {error && <p role="alert" className="whitespace-pre-wrap text-xs text-red-700 dark:text-red-300">{error}</p>}
      {pdf?.warning && <p role="status" className="text-xs text-amber-800 dark:text-amber-300">Review these claims before sending. The fact check could not verify them: {pdf.warning}</p>}
    </form>
  );
}
