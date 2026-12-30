"use client";

import { Search, X } from "lucide-react";
import { FRESHNESS_WINDOWS, PLACES, ROLE_TYPES, SENIORITY_LABEL, SENIORITY_ORDER, type Place, type RoleType, type Seniority } from "@/lib/inbox";
import { CostBadge } from "@/components/cost/cost-badge";
import { cn } from "@/lib/cn";
import { useT } from "@/components/i18n-provider";
import type { T } from "@/lib/i18n";

function translateWindow(t: T, label: string): string {
  switch (label) {
    case "24h":
      return t("24h");
    case "3d":
      return t("3d");
    case "7d":
      return t("7d");
    case "14d":
      return t("14d");
    case "30d":
      return t("30d");
    default:
      return label;
  }
}

function translateSeniority(t: T, s: Seniority): string {
  switch (s) {
    case "lead":
      return t("Lead");
    case "staff":
      return t("Staff");
    case "senior":
      return t("Senior");
    case "mid":
      return t("Mid");
    case "junior":
      return t("Junior");
    case "intern":
      return t("Intern");
  }
}

// Local (2026-12-10): one filter object, persisted per browser. Chips show how
// many inbox rows each would keep, and a chip with no rows is not offered.
export type InboxFilters = {
  q: string;
  within: number | null;
  minFit: number | null;
  roles: RoleType[];
  levels: Seniority[];
  places: Place[];
  where: "company" | "board" | null;
  site: string;
  hideGerman: boolean;
};
export const NO_FILTERS: InboxFilters = { q: "", within: null, minFit: null, roles: [], levels: [], places: [], where: null, site: "", hideGerman: false };

export type FacetCounts = {
  roles: Partial<Record<RoleType, number>>;
  levels: Partial<Record<Seniority, number>>;
  places: Partial<Record<Place, number>>;
  sites: [string, number][];
  company: number;
  board: number;
  german: number;
};

export function filtersActive(f: InboxFilters): boolean {
  return f.q.trim() !== "" || f.within != null || f.minFit != null || f.roles.length > 0 || f.levels.length > 0 || f.places.length > 0 || f.where != null || f.site !== "" || f.hideGerman;
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function FacetChips({
  filters: f,
  setFilters,
  counts,
  resultCount,
  totalCount,
}: {
  filters: InboxFilters;
  setFilters: (next: InboxFilters) => void;
  counts: FacetCounts;
  resultCount: number;
  totalCount: number;
}) {
  const t = useT();
  const set = (patch: Partial<InboxFilters>) => setFilters({ ...f, ...patch });
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder="Search company, role, place…  e.g.  ai, llm -sales"
            title={"Words must all match · a comma means OR · -word excludes"}
            className="w-full rounded-lg border border-border bg-surface/60 py-2 pl-9 pr-3 text-sm outline-none transition-colors placeholder:text-faint focus:border-brand/50 focus-visible:ring-2 focus-visible:ring-brand/40 max-sm:min-h-[44px]"
          />
        </div>
        <span className="shrink-0 text-xs text-muted">
          <span className="tabular-nums text-foreground">{resultCount}</span>
          <span className="text-faint">/{totalCount}</span>
        </span>
        {filtersActive(f) && (
          <button type="button" onClick={() => setFilters(NO_FILTERS)} className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 text-xs text-faint transition-colors hover:text-foreground max-sm:min-h-[44px]">
            <X className="size-3" /> Clear all
          </button>
        )}
      </div>

      <Row label="Posted">
        <div className="inline-flex shrink-0 rounded-lg border border-border bg-surface/40 p-0.5">
          {FRESHNESS_WINDOWS.map((w) => (
            <button
              key={w.days}
              type="button"
              onClick={() => set({ within: f.within === w.days ? null : w.days })}
              className={cn("rounded-md px-2.5 py-1 text-xs font-medium transition-colors max-sm:min-h-[44px]", f.within === w.days ? "bg-brand-soft text-brand-text" : "text-muted hover:text-foreground")}
            >
              {translateWindow(t, w.label)}
            </button>
          ))}
        </div>
        {[3, 4].map((n) => (
          <Pill key={`fit-${n}`} on={f.minFit === n} onClick={() => set({ minFit: f.minFit === n ? null : n })} hint="Free fit score: title, place and pay against your profile">
            Fit {n}+
          </Pill>
        ))}
      </Row>

      <Row label="Role">
        {ROLE_TYPES.filter((r) => counts.roles[r.key] || f.roles.includes(r.key)).map((r) => (
          <Pill key={r.key} on={f.roles.includes(r.key)} onClick={() => set({ roles: toggle(f.roles, r.key) })} count={counts.roles[r.key]}>{r.label}</Pill>
        ))}
      </Row>

      <Row label="Level">
        {SENIORITY_ORDER.filter((s) => counts.levels[s] || f.levels.includes(s)).map((s) => (
          <Pill key={s} on={f.levels.includes(s)} onClick={() => set({ levels: toggle(f.levels, s) })} count={counts.levels[s]}>{SENIORITY_LABEL[s]}</Pill>
        ))}
      </Row>

      <Row label="Place">
        {PLACES.filter((p) => counts.places[p.key] || f.places.includes(p.key)).map((p) => (
          <Pill key={p.key} on={f.places.includes(p.key)} onClick={() => set({ places: toggle(f.places, p.key) })} count={counts.places[p.key]}>{p.label}</Pill>
        ))}
        {(counts.german > 0 || f.hideGerman) && (
          <Pill on={f.hideGerman} onClick={() => set({ hideGerman: !f.hideGerman })} count={counts.german} hint="Hide postings whose title is written in German">
            Hide German titles
          </Pill>
        )}
      </Row>

      <Row label="Source">
        <Pill on={f.where === "company"} onClick={() => set({ where: f.where === "company" ? null : "company" })} count={counts.company} hint="The company's own careers site or ATS: apply here">
          Company site
        </Pill>
        <Pill on={f.where === "board"} onClick={() => set({ where: f.where === "board" ? null : "board" })} count={counts.board} hint="A job board listing not yet confirmed at the company">
          Job board
        </Pill>
        <select
          value={f.site}
          onChange={(e) => set({ site: e.target.value })}
          className={cn("shrink-0 rounded-full border bg-surface/40 px-2.5 py-1 text-xs outline-none max-sm:min-h-[44px]", f.site ? "border-brand/40 text-brand-text" : "border-border text-muted")}
        >
          <option value="">Any site</option>
          {counts.sites.map(([label, n]) => (
            <option key={label} value={label}>{label} ({n})</option>
          ))}
        </select>
      </Row>

      <div className="flex items-center gap-1.5">
        <CostBadge kind="free" size="xs" />
        <span className="text-[11px] text-faint">Filtering is free — only scoring uses tokens. Your filters are kept in this browser.</span>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
      <span className="w-14 shrink-0 text-[11px] uppercase tracking-wide text-faint">{label}</span>
      {children}
    </div>
  );
}

function Pill({ on, onClick, children, count, hint }: { on: boolean; onClick: () => void; children: React.ReactNode; count?: number; hint?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-pressed={on}
      className={cn(
        "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors max-sm:min-h-[44px]",
        on ? "border-brand/40 bg-brand-soft text-brand-text" : "border-border text-muted hover:text-foreground",
      )}
    >
      {children}
      {count != null && <span className="ml-1 tabular-nums text-faint">{count}</span>}
    </button>
  );
}
