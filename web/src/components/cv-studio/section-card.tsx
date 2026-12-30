"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Loader2, Pencil, Plus, Sparkles, TriangleAlert, Undo2 } from "lucide-react";
import { readSavedCliId } from "@/lib/saved-cli";
import { cn } from "@/lib/cn";
import { arrange } from "@/lib/cv-studio/html-blocks.mjs";
import { isSpokenRow } from "@/lib/cv-studio/skill-rows.mjs";
import { TAILOR_INSTRUCTION } from "@/lib/cv-studio/rewrite.mjs";
import { bulletShown, extrasOf, newRowsOf, placeKeyword, restoredBullet, skillRowsOf, wordDiff, type Rank, type StudioAction, type StudioBullet, type StudioDoc, type StudioEdits, type StudioItem, type StudioSection } from "@/lib/cv-studio/studio.mjs";

type Dispatch = (a: StudioAction) => void;
/** A bullet the tailor dropped and the user added back; `index` points into the item's `restorable`. */
type AddedRow = StudioBullet & { index: number };
/** A bullet the user wrote; `own` index points into `edits.extra[item.id]`. */
type OwnRow = { id: string; own: number; text: string };

/** The report's job keywords that `text` contains, so the coverage meter counts the user's own words. */
export async function keywordsFor(n: string, text: string): Promise<string[]> {
  return fetch(`/api/cv-studio/${encodeURIComponent(n)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "keywords", text }) })
    .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
    .then((b) => b.keywords, () => []);
}

/** One-line or multi-line input that hands its trimmed text to `onAdd`, then clears. */
function AddForm({ label, placeholder, multiline, onAdd }: { label: string; placeholder: string; multiline?: boolean; onAdd: (text: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    await onAdd(text.trim());
    setBusy(false);
    setText("");
    setOpen(false);
  };
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs text-muted hover:border-brand/40 hover:text-brand-text">
        <Plus className="size-3" /> {label}
      </button>
    );
  const field = "w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-brand focus:outline-none";
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (!multiline || e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); }
    if (e.key === "Escape") setOpen(false);
  };
  return (
    <div className="mt-1.5">
      {multiline
        ? <textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} placeholder={placeholder} aria-label={label} className={field} />
        : <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={keys} placeholder={placeholder} aria-label={label} className={field} />}
      <div className="mt-1.5 flex items-center gap-2">
        <button type="button" disabled={busy || !text.trim()} onClick={submit} className="rounded-full bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground disabled:opacity-60">Add</button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full px-3 py-0.5 text-xs text-muted hover:text-foreground">Cancel</button>
        <span className="text-[11px] text-faint">Used as you write it, with no fact check. Make sure it is true.</span>
      </div>
    </div>
  );
}

// Below this overlap a word diff is mostly red and green; the original reads better as its own line.
const REWRITE_FLOOR = 0.45;
type Common = { n: string; doc: StudioDoc; edits: StudioEdits; hidden: Set<string>; dispatch: Dispatch; missing: string[] };

/** POST to the Studio's AI route; the error message the route gives, or a generic one. */
async function askAi<T>(n: string, body: object): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const cliId = readSavedCliId();
  if (!cliId) return { ok: false, error: "No AI CLI is set up. Choose one in Config." };
  try {
    const r = await fetch(`/api/cv-studio/${encodeURIComponent(n)}/rewrite`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, cliId }) });
    const data = (await r.json().catch(() => ({}))) as T & { error?: string };
    return r.ok ? { ok: true, data } : { ok: false, error: data.error ?? "The AI request failed." };
  } catch {
    return { ok: false, error: "The AI request failed. Is the dashboard still running?" };
  }
}

const iconButton = "inline-flex size-7 items-center justify-center rounded-md text-faint transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-30 max-sm:size-11";

function MoveButtons({ parent, id, siblings, first, last, dispatch, label }: { parent: string; id: string; siblings: string[]; first: boolean; last: boolean; dispatch: Dispatch; label: string }) {
  return (
    <>
      <button className={iconButton} disabled={first} aria-label={`Move ${label} up`} onClick={() => dispatch({ type: "move", parent, id, by: -1, siblings })}>
        <ArrowUp className="size-3.5" />
      </button>
      <button className={iconButton} disabled={last} aria-label={`Move ${label} down`} onClick={() => dispatch({ type: "move", parent, id, by: 1, siblings })}>
        <ArrowDown className="size-3.5" />
      </button>
    </>
  );
}

/** How relevant the AI scored this bullet for the job, with the reason on hover. */
function RankBadge({ rank }: { rank: Rank }) {
  const reason = [rank.need && `Job need: ${rank.need}`, rank.why, rank.skip && `Left out: ${rank.skip}`].filter(Boolean).join(". ");
  return (
    <span title={reason} className={cn("mr-1.5 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums", rank.score >= 70 ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300" : "bg-surface-hover text-muted")}>
      Relevance {rank.score}
    </span>
  );
}

function HideButton({ id, hidden, dispatch, label }: { id: string; hidden: boolean; dispatch: Dispatch; label: string }) {
  return (
    <button className={iconButton} aria-label={hidden ? `Show ${label}` : `Hide ${label}`} aria-pressed={hidden} onClick={() => dispatch({ type: "toggle", id })}>
      {hidden ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
    </button>
  );
}

export function SectionCard({ section, siblings, first, last, ...common }: Common & { section: StudioSection; siblings: string[]; first: boolean; last: boolean }) {
  const { hidden, dispatch, edits } = common;
  const isHidden = hidden.has(section.id);
  const items = arrange(section.items, edits.order[section.id]);
  return (
    <section aria-label={section.title} className={cn("rounded-2xl border border-border bg-surface/40 px-4 py-3 transition-opacity", isHidden && "opacity-50")}>
      <header className="flex items-center gap-1">
        <h2 className="flex-1 font-mono text-xs uppercase tracking-[0.16em] text-faint">{section.title || "Section"}</h2>
        <MoveButtons parent="root" id={section.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label={`${section.title} section`} />
        <HideButton id={section.id} hidden={isHidden} dispatch={dispatch} label={`${section.title} section`} />
      </header>
      {!isHidden && section.kind === "competencies" && (
        <>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((t) => (
            <button
              key={t.id}
              aria-pressed={!hidden.has(t.id)}
              onClick={() => dispatch({ type: "toggle", id: t.id })}
              className={cn("rounded-full border px-2.5 py-0.5 text-xs transition-colors", hidden.has(t.id) ? "border-dashed border-border text-faint line-through" : "border-brand/30 bg-brand-soft text-brand-text")}
            >
              {t.label}
            </button>
          ))}
          {extrasOf(edits, section.id).map((t) => (
            <span key={t.id} className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
              {t.text}
              <button type="button" aria-label={`Remove ${t.text}`} onClick={() => dispatch({ type: "remove", parent: section.id, index: t.index })} className="rounded-full px-1 text-faint hover:text-foreground">
                ×
              </button>
            </span>
          ))}
        </div>
        {placeKeyword(common.doc, edits, "") ? (
          <button type="button" onClick={() => dispatch({ type: "merge-tags", section: section.id })} className="mt-2 rounded-full bg-brand px-3 py-1 text-xs font-medium text-brand-foreground hover:opacity-90">
            Merge into Skills
          </button>
        ) : (
          <AddForm label="Add keyword" placeholder="e.g. CI/CD" onAdd={async (text) => dispatch({ type: "add", parent: section.id, text, keywords: await keywordsFor(common.n, text) })} />
        )}
        </>
      )}
      {!isHidden && section.kind === "skills" && <SkillsBody section={section} items={items} {...common} />}
      {!isHidden && section.kind !== "competencies" && section.kind !== "skills" && (
        <div className="mt-1 divide-y divide-border/60">
          {items.map((item, k) => (
            <ItemBlock key={item.id} item={item} section={section} siblings={items.map((i) => i.id)} first={k === 0} last={k === items.length - 1} {...common} />
          ))}
        </div>
      )}
    </section>
  );
}

/** The skills rows with their entries. An added keyword sits in the row it was sorted into and can be moved to another. */
function SkillsBody({ section, items, n, doc, edits, hidden, dispatch }: Common & { section: StudioSection; items: StudioItem[] }) {
  const rows = skillRowsOf(doc, edits).filter((r) => !isSpokenRow(r));
  const spoken = section.items.every((i) => isSpokenRow({ id: i.id, label: i.label, items: i.skills ?? [] }));
  const siblings = items.map((i) => i.id);
  const chips = (parent: string, extras: ReturnType<typeof extrasOf>, row?: string) => extras.map((e) => (
    <span key={e.id} className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
      {e.text}
      {!spoken && rows.length > 1 && (
        <select
          aria-label={`Row for ${e.text}`}
          title="Move to another row"
          value={`${parent}|${row ?? ""}`}
          onChange={(ev) => {
            const to = rows.find((r) => `${r.id}|${r.row ?? ""}` === ev.target.value);
            if (to) dispatch({ type: "refile", parent, index: e.index, to: { parent: to.id, row: to.row } });
          }}
          className="max-w-28 rounded bg-transparent text-[11px] text-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-brand"
        >
          {rows.map((r) => <option key={`${r.id}|${r.row ?? ""}`} value={`${r.id}|${r.row ?? ""}`}>{r.label || "Skills"}</option>)}
        </select>
      )}
      <button type="button" aria-label={`Remove ${e.text}`} onClick={() => dispatch({ type: "remove", parent, index: e.index })} className="rounded-full px-1 text-faint hover:text-foreground">×</button>
    </span>
  ));
  return (
    <div className="mt-1 divide-y divide-border/60">
      {items.map((item, k) => {
        const name = item.label || section.title;
        const off = hidden.has(item.id);
        return (
          <div key={item.id} className={cn("py-2", off && "opacity-50")}>
            <div className="flex items-start gap-1">
              <p className="flex-1 text-sm text-foreground">
                {item.label && <span className="font-medium">{item.label}: </span>}
                {(item.skills ?? []).join(", ")}
              </p>
              {items.length > 1 && <MoveButtons parent={section.id} id={item.id} siblings={siblings} first={k === 0} last={k === items.length - 1} dispatch={dispatch} label={name} />}
              <HideButton id={item.id} hidden={off} dispatch={dispatch} label={name} />
            </div>
            {!off && <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">{chips(item.id, extrasOf(edits, item.id))}</div>}
          </div>
        );
      })}
      {newRowsOf(edits, section.id).map((r) => (
        <div key={r.row} className="py-2">
          <p className="text-sm font-medium text-foreground">{r.row} <span className="text-xs font-normal text-faint">new row</span></p>
          <div className="mt-1 flex flex-wrap gap-1.5">{chips(section.id, r.extras, r.row)}</div>
        </div>
      ))}
      {!spoken && (
        <AddForm
          label="Add keyword"
          placeholder="e.g. CI/CD. It is sorted into the row it fits."
          onAdd={async (text) => {
            const keywords = await keywordsFor(n, text);
            const spot = placeKeyword(doc, edits, text);
            if (spot) dispatch({ type: "add", ...spot, text, keywords });
          }}
        />
      )}
    </div>
  );
}

function ItemBlock({ item, section, siblings, first, last, ...common }: Common & { item: StudioItem; section: StudioSection; siblings: string[]; first: boolean; last: boolean }) {
  const { hidden, dispatch, edits } = common;
  const isHidden = hidden.has(item.id);
  const restored = edits.restored[item.id] ?? [];
  // Added-back bullets join the tailored ones in one ordered list, so they move like any other.
  const added: AddedRow[] = restored.filter((idx) => item.restorable[idx]).map((idx) => ({ ...restoredBullet(item, idx), index: idx }));
  const own: OwnRow[] = item.kind === "entry" ? extrasOf(edits, item.id).map((e) => ({ id: e.id, own: e.index, text: e.text })) : [];
  const rows = arrange([...item.bullets, ...added, ...own] as (StudioBullet | AddedRow | OwnRow)[], edits.order[item.id]);
  const rowIds = rows.map((r) => r.id);
  const movable = item.kind === "entry";
  const showHeader = item.kind === "entry";
  return (
    <div className={cn("py-2", isHidden && "opacity-50")}>
      {showHeader && (
        <div className="flex items-center gap-1">
          <p className="flex-1 truncate text-sm font-medium text-foreground">{item.label}</p>
          {section.items.length > 1 && <MoveButtons parent={section.id} id={item.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label={item.label} />}
          <HideButton id={item.id} hidden={isHidden} dispatch={dispatch} label={item.label} />
        </div>
      )}
      {!isHidden && (
        <ul className="mt-1 space-y-1.5">
          {rows.map((b, k) =>
            "own" in b ? (
              <OwnBulletRow key={b.id} row={b} parent={item.id} siblings={rowIds} first={k === 0} last={k === rows.length - 1} n={common.n} missing={common.missing} dispatch={dispatch} />
            ) : "index" in b ? (
              <BulletRow key={b.id} bullet={b} parent={item.id} siblings={rowIds} first={k === 0} last={k === rows.length - 1} movable={movable} onRemove={() => dispatch({ type: "unrestore", item: item.id, index: b.index })} {...common} />
            ) : (
              <BulletRow key={b.id} bullet={b} parent={item.id} siblings={rowIds} first={k === 0} last={k === rows.length - 1} movable={movable} {...common} />
            ),
          )}
          {item.restorable
            .map((r, idx) => ({ r, idx }))
            .sort((a, b) => (b.r.rank?.score ?? -1) - (a.r.rank?.score ?? -1))
            .map(({ r, idx }) =>
            restored.includes(idx) ? null : (
              <li key={`r${idx}`} className="flex items-start gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-faint">
                <span className="flex-1">
                  <span className="mr-1.5 text-[10px] font-medium uppercase tracking-wide">Dropped by the tailor</span>
                  {r.rank && <RankBadge rank={r.rank} />}
                  {r.text}
                  {r.rank && (r.rank.skip || r.rank.why) && <span className="mt-1 block text-xs">{r.rank.skip || r.rank.why}</span>}
                </span>
                <button className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted hover:border-brand/40 hover:text-brand-text" onClick={() => dispatch({ type: "restore", item: item.id, index: idx })}>
                  <Plus className="size-3" /> Add back
                </button>
              </li>
            ),
          )}
          {item.kind === "entry" && item.bullets.length > 0 && (
            <li>
              <AddForm label="Add a bullet" placeholder="A responsibility or result from this role. Cmd/Ctrl+Enter adds it." multiline onAdd={async (text) => dispatch({ type: "add", parent: item.id, text, keywords: await keywordsFor(common.n, text) })} />
              <SuggestBullets n={common.n} itemId={item.id} missing={common.missing} dispatch={dispatch} />
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

const tailorPill = "inline-flex items-center gap-1 rounded-full border border-brand/40 px-2.5 py-0.5 text-xs text-brand-text hover:bg-brand-soft disabled:opacity-60";

/** `onRemove` marks a bullet the user added back: it can be taken out again instead of hidden. */
function BulletRow({ n, bullet, parent, siblings, first, last, movable, edits, hidden, missing, dispatch, onRemove }: Common & { bullet: StudioBullet; parent: string; siblings: string[]; first: boolean; last: boolean; movable: boolean; onRemove?: () => void }) {
  const shown = bulletShown(bullet, edits);
  const isHidden = hidden.has(bullet.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(shown.text);
  const [busy, setBusy] = useState(false);
  const [rewriting, setRewriting] = useState<false | "open" | "tailor">(false);

  const saveDraft = async () => {
    if (busy) return;
    const text = draft.trim();
    if (!text || text === shown.text) return setEditing(false);
    setBusy(true);
    const keywords = await fetch(`/api/cv-studio/${encodeURIComponent(n)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op: "keywords", text }) })
      .then((r) => (r.ok ? (r.json() as Promise<{ keywords: string[] }>) : { keywords: [] }))
      .then((b) => b.keywords, () => []);
    dispatch({ type: "use", id: bullet.id, use: { kind: "custom", text, keywords } });
    setBusy(false);
    setEditing(false);
  };

  return (
    <li data-bullet={bullet.id} className={cn("group rounded-lg border px-3 py-2 text-sm transition-colors", isHidden ? "border-dashed border-border opacity-50" : onRemove ? "border-emerald-500/30 bg-emerald-500/5" : "border-transparent hover:border-border")}>
      {editing ? (
        <div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveDraft();
              if (e.key === "Escape") setEditing(false);
            }}
            rows={3}
            aria-label="Edit bullet"
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-brand focus:outline-none"
          />
          <div className="mt-1.5 flex gap-2">
            <button disabled={busy} onClick={saveDraft} className="rounded-full bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground disabled:opacity-60">
              Use this wording
            </button>
            <button onClick={() => setEditing(false)} className="rounded-full px-3 py-0.5 text-xs text-muted hover:text-foreground">
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <p className={cn("leading-relaxed", isHidden ? "text-faint line-through" : "text-foreground")}>
          {shown.source === "tailored" && bullet.change === "edited" && bullet.base !== null && bullet.similarity >= REWRITE_FLOOR ? <Diff before={bullet.base} after={bullet.tailored} /> : shown.text}
        </p>
      )}
      {!editing && shown.source === "tailored" && bullet.change === "edited" && bullet.base !== null && bullet.similarity < REWRITE_FLOOR && (
        <p className="mt-1 text-xs text-faint">
          <span className="font-medium uppercase tracking-wide">Rewritten from</span> {bullet.base}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {bullet.rank && <RankBadge rank={bullet.rank} />}
        {bullet.rank?.why && <span className="text-xs text-faint">{bullet.rank.why}</span>}
        {bullet.change === "new" && shown.source === "tailored" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-800 dark:text-amber-300" title="No matching bullet in cv.md. Make sure it is true before you send it.">
            <TriangleAlert className="size-3" /> Not in your base CV
          </span>
        )}
        {shown.source === "tailored" &&
          bullet.drivenBy.map((k) => (
            <span key={k} className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] text-brand-text" title="Job keyword this rewrite added">
              +{k}
            </span>
          ))}
        {shown.source === "custom" && <span className="rounded-full bg-surface-hover px-2 py-0.5 text-[11px] text-muted">Your wording</span>}
        {onRemove && !editing && (
          <button type="button" className={tailorPill} disabled={rewriting === "tailor"} onClick={() => setRewriting("tailor")}>
            <Sparkles className="size-3" /> Tailor to this job
          </button>
        )}
        <span className="flex-1" />
        {bullet.base !== null && bullet.change !== "same" && (
          <div role="radiogroup" aria-label="Wording" className="inline-flex rounded-full border border-border p-0.5 text-[11px]">
            {(["tailored", "base"] as const).map((kind) => (
              <button
                key={kind}
                role="radio"
                aria-checked={shown.source === kind}
                onClick={() => dispatch({ type: "use", id: bullet.id, use: { kind } })}
                className={cn("rounded-full px-2 py-0.5 transition-colors", shown.source === kind ? "bg-brand-soft font-medium text-brand-text" : "text-muted hover:text-foreground")}
              >
                {kind === "tailored" ? "Tailored" : "Original"}
              </button>
            ))}
          </div>
        )}
        <button className={iconButton} aria-label="Rewrite with AI" aria-expanded={rewriting !== false} onClick={() => setRewriting((v) => (v ? false : "open"))}>
          <Sparkles className="size-3.5" />
        </button>
        <button
          className={iconButton}
          aria-label="Edit wording"
          onClick={() => {
            setDraft(shown.text);
            setEditing(true);
          }}
        >
          <Pencil className="size-3.5" />
        </button>
        {movable && <MoveButtons parent={parent} id={bullet.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label={onRemove ? "added-back bullet" : "bullet"} />}
        {onRemove ? (
          <button className={iconButton} aria-label="Remove the added-back bullet" onClick={onRemove}>
            <Undo2 className="size-3.5" />
          </button>
        ) : movable && <HideButton id={bullet.id} hidden={isHidden} dispatch={dispatch} label="bullet" />}
      </div>
      {rewriting && <RewritePanel key={rewriting} n={n} bullet={bullet} current={shown.text} missing={missing} tailorNow={rewriting === "tailor"} onUse={(text, keywords) => { dispatch({ type: "use", id: bullet.id, use: { kind: "custom", text, keywords } }); setRewriting(false); }} />}
    </li>
  );
}

type Proposal = { kind: "idle" } | { kind: "running" } | { kind: "ready"; text: string; keywords: string[]; warning: string | null } | { kind: "failed"; error: string };
const TAILOR = "Tailor to this job";
const QUICK = [TAILOR, "Shorter", "Lead with the result", "Plainer wording", "Use a job keyword only if it is true"];

function RewritePanel({ n, bullet, current, missing, tailorNow, onUse }: { n: string; bullet: StudioBullet; current: string; missing: string[]; tailorNow: boolean; onUse: (text: string, keywords: string[]) => void }) {
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<Proposal>({ kind: "idle" });
  const run = async (text: string) => {
    if (proposal.kind === "running") return;
    const cliId = readSavedCliId();
    if (!cliId) return setProposal({ kind: "failed", error: "No AI CLI is set up. Choose one in Config, or edit the wording by hand." });
    setProposal({ kind: "running" });
    try {
      const r = await fetch(`/api/cv-studio/${encodeURIComponent(n)}/rewrite`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bulletId: bullet.id, instruction: text === TAILOR ? TAILOR_INSTRUCTION : text, missing, cliId }) });
      const body = (await r.json().catch(() => ({}))) as { text?: string; keywords?: string[]; warning?: string | null; error?: string };
      setProposal(r.ok && body.text ? { kind: "ready", text: body.text, keywords: body.keywords ?? [], warning: body.warning ?? null } : { kind: "failed", error: body.error ?? "The rewrite failed." });
    } catch {
      setProposal({ kind: "failed", error: "The rewrite failed. Is the dashboard still running?" });
    }
  };
  const started = useRef(false);
  useEffect(() => {
    if (!tailorNow || started.current) return;
    started.current = true;
    run(TAILOR);
  });
  return (
    <div className="mt-2 rounded-lg border border-brand/30 bg-brand-soft/40 p-2.5" data-testid="rewrite-panel">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (instruction.trim()) run(instruction.trim());
        }}
      >
        <input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          maxLength={300}
          placeholder="How should this bullet change?"
          aria-label="Rewrite instruction"
          className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground focus:border-brand focus:outline-none"
        />
        <button type="submit" disabled={proposal.kind === "running" || !instruction.trim()} className="inline-flex items-center gap-1 rounded-full bg-brand px-3 py-1 text-xs font-medium text-brand-foreground disabled:opacity-50">
          {proposal.kind === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Rewrite
        </button>
      </form>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={proposal.kind === "running"} onClick={() => { setInstruction(q); run(q); }} className="rounded-full border border-border bg-background px-2 py-0.5 text-[11px] text-muted hover:border-brand/40 hover:text-brand-text disabled:opacity-50">
            {q}
          </button>
        ))}
      </div>
      {proposal.kind === "running" && <p className="mt-2 text-xs text-muted">Your AI CLI is drafting a rewrite. This uses tokens and can take a minute.</p>}
      {proposal.kind === "failed" && <p role="alert" className="mt-2 text-xs text-red-700 dark:text-red-300">{proposal.error}</p>}
      {proposal.kind === "ready" && (
        <div className="mt-2 rounded-md border border-border bg-background p-2 text-sm">
          <p className="leading-relaxed text-foreground" aria-label="Suggested rewrite">
            <Diff before={current} after={proposal.text} />
          </p>
          {proposal.warning && <p role="status" className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">{proposal.warning}. It could read or change files while drafting this.</p>}
          <div className="mt-1.5 flex gap-2">
            <button onClick={() => onUse(proposal.text, proposal.keywords)} className="rounded-full bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground">Accept</button>
            <button onClick={() => setProposal({ kind: "idle" })} className="rounded-full px-3 py-0.5 text-xs text-muted hover:text-foreground">Reject</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Diff({ before, after }: { before: string; after: string }) {
  return (
    <>
      {wordDiff(before, after).map((part, k) =>
        part.op === "same" ? (
          <span key={k}>{part.text}</span>
        ) : part.op === "del" ? (
          <del key={k} className="rounded bg-red-500/10 text-red-700 decoration-red-400/70 dark:text-red-300">{part.text}</del>
        ) : (
          <ins key={k} className="rounded bg-emerald-500/15 text-emerald-800 no-underline dark:text-emerald-300">{part.text}</ins>
        ),
      )}
    </>
  );
}

type Polish = { kind: "idle" } | { kind: "running" } | { kind: "ready"; text: string; keywords: string[]; warning: string | null } | { kind: "failed"; error: string };

/** A bullet the user wrote: edit it, let AI fix only its format, or tailor its wording to the job. */
function OwnBulletRow({ row, parent, siblings, first, last, n, missing, dispatch }: { row: OwnRow; parent: string; siblings: string[]; first: boolean; last: boolean; n: string; missing: string[]; dispatch: Dispatch }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [polish, setPolish] = useState<Polish>({ kind: "idle" });
  const saveDraft = async () => {
    const text = draft?.trim();
    if (text && text !== row.text) dispatch({ type: "set", parent, index: row.own, text, keywords: await keywordsFor(n, text) });
    setDraft(null);
  };
  const ask = async (mode: "polish" | "tailor") => {
    if (polish.kind === "running") return;
    setPolish({ kind: "running" });
    const r = await askAi<{ text: string; keywords: string[]; warning: string | null }>(n, { mode, text: row.text, missing });
    setPolish(r.ok ? { kind: "ready", ...r.data } : { kind: "failed", error: r.error });
  };
  return (
    <li data-bullet={row.id} className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm">
      <div className="flex items-start gap-2">
        <span className="flex-1 text-foreground">
          <span className="mr-1.5 text-[10px] font-medium uppercase tracking-wide text-faint">Yours</span>
          {row.text}
        </span>
        <button className={iconButton} aria-label="Fix format with AI" title="Fix format with AI (keeps your facts)" disabled={polish.kind === "running"} onClick={() => ask("polish")}>
          {polish.kind === "running" ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        </button>
        <button className={iconButton} aria-label="Edit your bullet" onClick={() => setDraft(row.text)}>
          <Pencil className="size-3.5" />
        </button>
        <MoveButtons parent={parent} id={row.id} siblings={siblings} first={first} last={last} dispatch={dispatch} label="your bullet" />
        <button className={iconButton} aria-label="Remove your bullet" onClick={() => dispatch({ type: "remove", parent, index: row.own })}>
          <Undo2 className="size-3.5" />
        </button>
      </div>
      {draft !== null ? (
        <div className="mt-1.5">
          <textarea
            autoFocus
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveDraft();
              if (e.key === "Escape") setDraft(null);
            }}
            aria-label="Edit your bullet"
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground focus:border-brand focus:outline-none"
          />
          <div className="mt-1.5 flex gap-2">
            <button type="button" onClick={saveDraft} className="rounded-full bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground">Use this wording</button>
            <button type="button" onClick={() => setDraft(null)} className="rounded-full px-3 py-0.5 text-xs text-muted hover:text-foreground">Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" className={cn(tailorPill, "mt-1.5")} disabled={polish.kind === "running"} onClick={() => ask("tailor")}>
          <Sparkles className="size-3" /> Tailor to this job
        </button>
      )}
      {polish.kind === "running" && <p className="mt-1.5 text-xs text-muted">Your AI CLI is working on this bullet. This uses tokens and can take a minute.</p>}
      {polish.kind === "failed" && <p role="alert" className="mt-1.5 text-xs text-red-700 dark:text-red-300">{polish.error}</p>}
      {polish.kind === "ready" && (
        <div className="mt-2 rounded-md border border-border bg-background p-2">
          <p className="leading-relaxed text-foreground" aria-label="Suggested wording"><Diff before={row.text} after={polish.text} /></p>
          {polish.warning && <p role="status" className="mt-1.5 text-xs text-amber-800 dark:text-amber-300">{polish.warning}</p>}
          <div className="mt-1.5 flex gap-2">
            <button onClick={() => { dispatch({ type: "set", parent, index: row.own, text: polish.text, keywords: polish.keywords }); setPolish({ kind: "idle" }); }} className="rounded-full bg-brand px-3 py-0.5 text-xs font-medium text-brand-foreground">Accept</button>
            <button onClick={() => setPolish({ kind: "idle" })} className="rounded-full px-3 py-0.5 text-xs text-muted hover:text-foreground">Reject</button>
          </div>
        </div>
      )}
    </li>
  );
}

type Suggest = { kind: "idle" } | { kind: "running" } | { kind: "ready"; suggestions: { text: string; keywords: string[] }[]; warning: string | null } | { kind: "failed"; error: string };

/** AI-proposed bullets for this role that cover missing job keywords, drawn from the CV's own evidence. */
function SuggestBullets({ n, itemId, missing, dispatch }: { n: string; itemId: string; missing: string[]; dispatch: Dispatch }) {
  const [state, setState] = useState<Suggest>({ kind: "idle" });
  const [taken, setTaken] = useState<Set<string>>(new Set());
  if (!missing.length) return null;
  const run = async () => {
    if (state.kind === "running") return;
    setState({ kind: "running" });
    setTaken(new Set());
    const r = await askAi<{ suggestions: { text: string; keywords: string[] }[]; warning: string | null }>(n, { mode: "suggest", itemId, missing });
    setState(r.ok ? { kind: "ready", ...r.data } : { kind: "failed", error: r.error });
  };
  return (
    <div className="mt-1.5 w-full">
      <button type="button" onClick={run} disabled={state.kind === "running"} className="inline-flex items-center gap-1 rounded-full border border-dashed border-brand/40 px-2.5 py-0.5 text-xs text-brand-text hover:bg-brand-soft disabled:opacity-60">
        {state.kind === "running" ? <Loader2 className="size-3 animate-spin" /> : <Sparkles className="size-3" />} Suggest bullets for missing keywords
      </button>
      {state.kind === "running" && <p className="mt-1.5 text-xs text-muted">Your AI CLI is reading this role in your CV. This uses tokens and can take a minute.</p>}
      {state.kind === "failed" && <p role="alert" className="mt-1.5 text-xs text-red-700 dark:text-red-300">{state.error}</p>}
      {state.kind === "ready" && (
        <ul className="mt-2 space-y-1.5">
          {state.suggestions.length === 0 && <li className="text-xs text-muted">Nothing in your CV for this role backs the missing keywords.</li>}
          {state.suggestions.map((sg) => (
            <li key={sg.text} className="flex items-start gap-2 rounded-lg border border-dashed border-brand/30 px-3 py-2 text-sm">
              <span className="flex-1 text-foreground">
                {sg.text}
                {sg.keywords.length > 0 && <span className="ml-1.5 text-[11px] text-brand-text">{sg.keywords.map((k) => `+${k}`).join(" ")}</span>}
              </span>
              <button
                type="button"
                disabled={taken.has(sg.text)}
                onClick={() => { dispatch({ type: "add", parent: itemId, text: sg.text, keywords: sg.keywords }); setTaken((t) => new Set(t).add(sg.text)); }}
                className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted hover:border-brand/40 hover:text-brand-text disabled:opacity-50"
              >
                <Plus className="size-3" /> {taken.has(sg.text) ? "Added" : "Add"}
              </button>
            </li>
          ))}
          {state.warning && <li role="status" className="text-xs text-amber-800 dark:text-amber-300">{state.warning}</li>}
        </ul>
      )}
    </div>
  );
}
