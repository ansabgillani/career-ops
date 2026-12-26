"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Loader2, Mail, Send, Sparkles } from "lucide-react";
import { readSavedCliId } from "@/lib/saved-cli";
import { CostBadge } from "@/components/cost/cost-badge";
import { MAX_INSTRUCTIONS } from "@/lib/email-draft.mjs";

// Drafts an application email for THIS role with the career-ops `email` mode,
// steered by the user's instructions. Draft only: the user edits it here, then
// copies it or opens it in their mail app and sends it themselves.

type Draft = { subject: string; body: string; notes: string; to: string };
type State = { kind: "idle" } | { kind: "running" } | { kind: "failed"; error: string };

const field = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand/50 focus:outline-none";
const pill = "inline-flex items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text max-sm:min-h-[44px]";
const storeKey = (n: string) => `career-ops:email-draft:${n}`;

export function EmailDraftButton({ n }: { n: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [instructions, setInstructions] = useState("");
  const [to, setTo] = useState("");
  const [copied, setCopied] = useState(false);

  // A draft takes a minute of the user's AI; keep the last one per report.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(n)) ?? "null");
      if (saved?.subject && saved?.body) {
        setDraft(saved);
        setTo(saved.to ?? "");
      }
    } catch {}
  }, [n]);
  useEffect(() => {
    if (draft) localStorage.setItem(storeKey(n), JSON.stringify(draft));
  }, [draft, n]);

  const generate = async (e: FormEvent) => {
    e.preventDefault();
    if (state.kind === "running") return;
    const cliId = readSavedCliId();
    if (!cliId) return setState({ kind: "failed", error: "No AI CLI is set up. Choose one in Config." });
    setState({ kind: "running" });
    try {
      const r = await fetch("/api/email-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n, instructions, to, cliId }) });
      const body = (await r.json().catch(() => ({}))) as Partial<Draft> & { error?: string };
      if (!r.ok || !body.subject || !body.body) return setState({ kind: "failed", error: body.error ?? "The draft failed." });
      setDraft({ subject: body.subject, body: body.body, notes: body.notes ?? "", to });
      setState({ kind: "idle" });
    } catch {
      setState({ kind: "failed", error: "The draft failed. Is the dashboard still running?" });
    }
  };

  const copy = async () => {
    if (!draft) return;
    await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const mailto = draft ? `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}` : "";

  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={pill} title="Draft an application email for this role with your AI CLI">
        <Send className="size-3.5" /> {draft ? "Application email" : "Draft application email"}
      </button>
      {open && (
        <div className="basis-full rounded-2xl border border-border bg-surface/50 p-4">
          <form onSubmit={generate} aria-label="Email instructions">
            <label className="block text-sm font-medium text-foreground">
              Instructions
              <span className="block text-xs font-normal text-muted">Who it goes to, what to stress, tone, length, what to ask for. Leave empty for a standard application email.</span>
              <textarea
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                maxLength={MAX_INSTRUCTIONS}
                rows={3}
                placeholder="e.g. To the hiring manager Anna. Lead with my RAG evaluation work, mention I can start in March, ask for a 20-minute call."
                className={field}
              />
            </label>
            <label className="mt-3 block text-sm font-medium text-foreground">
              Recipient email <span className="text-xs font-normal text-muted">(optional, for Open in mail app)</span>
              <input type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="jobs@company.com" className={field} />
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="submit" disabled={state.kind === "running"} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground shadow-sm disabled:opacity-60 max-sm:min-h-[44px]">
                {state.kind === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} {draft ? "Draft again" : "Draft email"}
              </button>
              <CostBadge kind="spend" size="xs" />
              {state.kind === "running" && <span className="text-xs text-muted">Your AI CLI is reading the report and your CV. This can take one to three minutes.</span>}
            </div>
            {state.kind === "failed" && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{state.error}</p>}
          </form>

          {draft && (
            <div className="mt-4 border-t border-border pt-4">
              <label className="block text-sm font-medium text-foreground">
                Subject
                <input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className={field} />
              </label>
              <label className="mt-3 block text-sm font-medium text-foreground">
                Body
                <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={14} className={`${field} font-[inherit] leading-relaxed`} />
              </label>
              {draft.notes && <p className="mt-2 text-xs text-muted">Notes: {draft.notes}</p>}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={copy} className={pill}>
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? "Copied" : "Copy subject and body"}
                </button>
                <a href={mailto} onClick={() => setDraft({ ...draft, to })} className={pill}>
                  <Mail className="size-3.5" /> Open in mail app
                </a>
                <span className="text-xs text-faint">Nothing is sent from here. Attach your tailored CV PDF yourself.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
