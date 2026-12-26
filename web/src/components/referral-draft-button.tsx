"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Loader2, Sparkles, UserPlus } from "lucide-react";
import { readSavedCliId } from "@/lib/saved-cli";
import { CostBadge } from "@/components/cost/cost-badge";
import { MAX_PROFILE_TEXT, MAX_RELATION } from "@/lib/referral-draft.mjs";

// Researches one person at the company (pasted profile + public web search,
// never fetching LinkedIn) and drafts a connection note plus a referral ask
// for THIS role. Draft only: the user sends it on LinkedIn themselves.

type Draft = { research: string; note: string; message: string; notes: string; profileUrl: string };
type State = { kind: "idle" } | { kind: "running" } | { kind: "failed"; error: string };

const field = "mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-brand/50 focus:outline-none";
const pill = "inline-flex items-center justify-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand-text max-sm:min-h-[44px]";
const storeKey = (n: string) => `career-ops:referral-draft:${n}`;

export function ReferralDraftButton({ n }: { n: string }) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [profileUrl, setProfileUrl] = useState("");
  const [profileText, setProfileText] = useState("");
  const [relation, setRelation] = useState("");
  const [limit, setLimit] = useState<200 | 300>(200);
  const [copied, setCopied] = useState<"" | "note" | "message">("");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey(n)) ?? "null");
      if (saved?.note && saved?.message) {
        setDraft(saved);
        setProfileUrl(saved.profileUrl ?? "");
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
      const r = await fetch("/api/referral-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ n, profileUrl, profileText, relation, limit, cliId }) });
      const body = (await r.json().catch(() => ({}))) as Partial<Draft> & { error?: string };
      if (!r.ok || !body.note || !body.message) return setState({ kind: "failed", error: body.error ?? "The draft failed." });
      setDraft({ research: body.research ?? "", note: body.note, message: body.message, notes: body.notes ?? "", profileUrl });
      setState({ kind: "idle" });
    } catch {
      setState({ kind: "failed", error: "The draft failed. Is the dashboard still running?" });
    }
  };

  const copy = async (which: "note" | "message") => {
    if (!draft) return;
    await navigator.clipboard.writeText(draft[which]);
    setCopied(which);
    setTimeout(() => setCopied(""), 1500);
  };
  const over = draft ? draft.note.length > limit : false;

  return (
    <>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className={pill} title="Research someone at the company and draft a referral request">
        <UserPlus className="size-3.5" /> {draft ? "Referral request" : "Ask for a referral"}
      </button>
      {open && (
        <div className="basis-full rounded-2xl border border-border bg-surface/50 p-4">
          <form onSubmit={generate} aria-label="Referral request">
            <label className="block text-sm font-medium text-foreground">
              Their LinkedIn profile link
              <input type="url" required value={profileUrl} onChange={(e) => setProfileUrl(e.target.value)} placeholder="https://www.linkedin.com/in/jane-doe" className={field} />
            </label>
            <label className="mt-3 block text-sm font-medium text-foreground">
              Their profile text <span className="text-xs font-normal text-muted">(recommended)</span>
              <span className="block text-xs font-normal text-muted">LinkedIn is never opened from here. Copy their headline, About and Experience from the profile and paste it, so the research is about the right person.</span>
              <textarea value={profileText} onChange={(e) => setProfileText(e.target.value)} maxLength={MAX_PROFILE_TEXT} rows={5} className={field} />
            </label>
            <label className="mt-3 block text-sm font-medium text-foreground">
              How you know them <span className="text-xs font-normal text-muted">(optional)</span>
              <input value={relation} onChange={(e) => setRelation(e.target.value)} maxLength={MAX_RELATION} placeholder="e.g. We studied together. Or: no prior contact." className={field} />
            </label>
            <label className="mt-3 block text-sm font-medium text-foreground">
              Connection note limit
              <select value={limit} onChange={(e) => setLimit(e.target.value === "300" ? 300 : 200)} className={field}>
                <option value={200}>200 characters (free LinkedIn)</option>
                <option value={300}>300 characters (Premium)</option>
              </select>
            </label>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="submit" disabled={state.kind === "running"} className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground shadow-sm disabled:opacity-60 max-sm:min-h-[44px]">
                {state.kind === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} {draft ? "Research and draft again" : "Research and draft"}
              </button>
              <CostBadge kind="spend" size="xs" />
              {state.kind === "running" && <span className="text-xs text-muted">Your AI CLI is researching them and reading the report. This can take two to four minutes.</span>}
            </div>
            {state.kind === "failed" && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{state.error}</p>}
          </form>

          {draft && (
            <div className="mt-4 space-y-3 border-t border-border pt-4">
              <div>
                <p className="text-sm font-medium text-foreground">Research</p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted">{draft.research}</p>
              </div>
              <label className="block text-sm font-medium text-foreground">
                Connection note <span className={`text-xs font-normal ${over ? "text-red-700 dark:text-red-300" : "text-muted"}`}>{draft.note.length}/{limit}</span>
                <textarea value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} rows={3} className={field} />
              </label>
              <label className="block text-sm font-medium text-foreground">
                Referral message <span className="text-xs font-normal text-muted">(send after they accept)</span>
                <textarea value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} rows={8} className={`${field} leading-relaxed`} />
              </label>
              {draft.notes && <p className="text-xs text-muted">Notes: {draft.notes}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => copy("note")} className={pill}>
                  {copied === "note" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied === "note" ? "Copied" : "Copy note"}
                </button>
                <button type="button" onClick={() => copy("message")} className={pill}>
                  {copied === "message" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied === "message" ? "Copied" : "Copy message"}
                </button>
                {draft.profileUrl && (
                  <a href={draft.profileUrl} target="_blank" rel="noopener noreferrer" className={pill}>
                    Open their profile
                  </a>
                )}
                <span className="text-xs text-faint">Nothing is sent from here.</span>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}
