/**
 * The CV Studio's domain: one tailored CV, the base CV it came from, and the
 * user's edits on top.
 *
 * StudioDoc is derived and never stored. It is rebuilt from the tailored HTML,
 * cv.md, and the report's keywords on every load. StudioEdits is the only thing
 * the Studio persists, and it is bound to the tailored HTML it was made
 * against through sourceHash, so a regenerated CV never inherits edits that
 * point at bullets it no longer has.
 *
 * Pure and dependency-free so the page, the API routes, and node --test all
 * share one implementation.
 *
 * @typedef {import("./html-blocks.mjs").BlockTree} BlockTree
 * @typedef {import("./base-cv.mjs").BaseCv} BaseCv
 *
 * @typedef {"same"|"edited"|"new"} Change
 * @typedef {{id: string, tailored: string, base: string|null, change: Change, similarity: number,
 *            keywords: {tailored: string[], base: string[]}, drivenBy: string[], rank?: Rank}} StudioBullet
 * @typedef {{score: number, need: string, why: string, skip?: string}} Rank how relevant the AI scored a cv.md bullet for this job
 * @typedef {{text: string, keywords: string[], rank?: Rank}} Restorable
 * @typedef {{id: string, kind: "entry"|"tag"|"text", label: string, ownKeywords: string[],
 *            bullets: StudioBullet[], restorable: Restorable[], skills?: string[]}} StudioItem `skills`: what a skills row lists
 * @typedef {{id: string, title: string, kind: string, items: StudioItem[]}} StudioSection
 * @typedef {{id: string, kind: string, context: string, text: string}} StudioTitle
 * @typedef {{sourceHash: string, keywords: string[], fixedKeywords: string[], sections: StudioSection[], titles?: StudioTitle[]}} StudioDoc
 *
 * @typedef {{kind: "tailored"}|{kind: "base"}|{kind: "custom", text: string, keywords: string[]}} BulletUse
 * @typedef {{length: "full"|"one-page", tone: "tailored"|"conservative"}} Preset
 * @typedef {{text: string, keywords: string[], row?: string}} Extra `row`: the new skills row this keyword opens or joins
 * @typedef {{v: 1, sourceHash: string, preset: Preset, use: Record<string, BulletUse>,
 *            hidden: string[], shown: string[], order: Record<string, string[]>, restored: Record<string, number[]>,
 *            extra: Record<string, Extra[]>, titles?: Record<string, string>}} StudioEdits
 */

import { isSpokenRow, pickRow, rowsCover, splitRow } from "./skill-rows.mjs";

export const DEFAULT_PRESET = Object.freeze({ length: "full", tone: "tailored" });
const MATCH_FLOOR = 0.3;
const HEAVY_EDIT = 0.6;
const ONE_PAGE = { firstEntryBullets: 3, otherEntryBullets: 2, projects: 2 };

const WORD = /[\p{L}\p{N}][\p{L}\p{N}+#.%$/-]*/gu;

/** @param {string} text */
function words(text) {
  return (text.toLowerCase().match(WORD) ?? []).map((w) => w.replace(/[.]+$/, ""));
}

/** Jaccard overlap of two texts' word sets, 0 to 1. */
export function similarity(a, b) {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both);
}

export function sameCompany(a, b) {
  const x = a.toLowerCase().trim();
  const y = b.toLowerCase().trim();
  return Boolean(x && y) && (x === y || x.includes(y) || y.includes(x));
}

/**
 * Pair each tailored bullet with the base bullet it was most likely rewritten
 * from. Greedy on the best remaining pair, so two tailored bullets never claim
 * the same original.
 *
 * @param {string[]} tailored
 * @param {string[]} base
 * @returns {{pairs: (number|null)[], scores: number[], unused: number[]}}
 */
export function alignBullets(tailored, base) {
  const cells = [];
  tailored.forEach((t, i) => base.forEach((b, j) => cells.push({ i, j, s: similarity(t, b) })));
  cells.sort((x, y) => y.s - x.s);
  const pairs = tailored.map(() => null);
  const scores = tailored.map(() => 0);
  const taken = new Set();
  for (const { i, j, s } of cells) {
    if (s < MATCH_FLOOR) break;
    if (pairs[i] !== null || taken.has(j)) continue;
    pairs[i] = j;
    scores[i] = s;
    taken.add(j);
  }
  return { pairs, scores, unused: base.map((_, j) => j).filter((j) => !taken.has(j)) };
}

/**
 * @param {{tree: BlockTree, base: BaseCv, keywords: string[], sourceHash: string,
 *          keywordsIn: (text: string) => string[], itemText: (itemId: string) => string, fixedText: string,
 *          rankOf?: (company: string, text: string) => Rank|undefined}} input
 * @returns {StudioDoc}
 */
export function buildStudioDoc({ tree, base, keywords, sourceHash, keywordsIn, itemText, fixedText, rankOf = () => undefined }) {
  const bullet = (b, original, score) => {
    const kt = keywordsIn(b.text);
    const kb = original === null ? [] : keywordsIn(original);
    const change = original === null ? "new" : original.trim() === b.text.trim() ? "same" : "edited";
    return { id: b.id, tailored: b.text, base: original, change, similarity: original === null ? 0 : score, keywords: { tailored: kt, base: kb }, drivenBy: kt.filter((k) => !kb.includes(k)) };
  };
  const sections = tree.sections.map((s) => ({
    id: s.id,
    title: s.title,
    kind: s.kind,
    items: s.items.map((item) => {
      const ownKeywords = item.kind === "text" ? [] : keywordsIn(itemText(item.id));
      if (s.kind === "summary") {
        const b = item.bullets[0];
        const original = base.summary;
        return { id: item.id, kind: item.kind, label: item.label, ownKeywords, bullets: [bullet(b, original, original ? similarity(b.text, original) : 0)], restorable: [] };
      }
      const entry = item.kind === "entry" && s.kind === "experience" ? base.entries.find((e) => sameCompany(e.company, item.label)) : undefined;
      const originals = entry?.bullets ?? [];
      const ranked = (text) => { const rank = entry && rankOf(entry.company, text); return rank ? { rank } : {}; };
      const { pairs, scores, unused } = alignBullets(item.bullets.map((b) => b.text), originals);
      return {
        id: item.id,
        kind: item.kind,
        label: item.label,
        ownKeywords,
        bullets: item.bullets.map((b, k) => (pairs[k] === null ? bullet(b, null, 0) : { ...bullet(b, originals[pairs[k]], scores[k]), ...ranked(originals[pairs[k]]) })),
        ...(s.kind === "skills" ? skillRow(item.label, itemText(item.id)) : {}),
        restorable: item.bullets.length ? unused.map((j) => ({ text: originals[j], keywords: keywordsIn(originals[j]), ...ranked(originals[j]) })) : [],
      };
    }),
  }));
  const titles = (tree.titles ?? []).map((t) => ({ id: t.id, kind: t.kind, context: t.context, text: t.text }));
  return { sourceHash, keywords, fixedKeywords: keywordsIn(fixedText), sections, titles };
}

/** A skills row's name and entries. A row with no name (spoken languages) is all entries. */
function skillRow(label, text) {
  const named = text.startsWith(`${label}:`);
  return { label: named ? label : "", skills: splitRow(named ? text.slice(label.length + 1) : text) };
}

/**
 * The skills rows a keyword can go to: the CV's own that are not hidden, with
 * the keywords already added to them, and the new rows added keywords opened.
 *
 * @param {StudioDoc} doc
 * @param {StudioEdits} edits
 * @returns {import("./skill-rows.mjs").SkillRow[]}
 */
export function skillRowsOf(doc, edits) {
  const hidden = hiddenSet(doc, edits);
  const sections = doc.sections.filter((s) => s.kind === "skills" && !hidden.has(s.id));
  return sections.flatMap((s) => [
    ...s.items.filter((i) => !hidden.has(i.id)).map((i) => ({ id: i.id, label: i.label, items: [...(i.skills ?? []), ...extrasOf(edits, i.id).map((e) => e.text)] })),
    ...newRowsOf(edits, s.id).map((r) => ({ id: s.id, label: r.row, items: r.extras.map((e) => e.text), row: r.row })),
  ]);
}

/** The new rows one skills section gained, each with its keywords. @param {StudioEdits} edits @param {string} sectionId */
export function newRowsOf(edits, sectionId) {
  /** @type {Map<string, ReturnType<typeof extrasOf>>} */
  const rows = new Map();
  for (const e of extrasOf(edits, sectionId)) if (e.row) rows.set(e.row, [...(rows.get(e.row) ?? []), e]);
  return [...rows].map(([row, extras]) => ({ row, extras }));
}

/**
 * Where an added keyword goes: the skills row it fits, or a new one. Null when
 * the CV shows no skills section.
 *
 * @param {StudioDoc} doc
 * @param {StudioEdits} edits
 * @param {string} keyword
 * @returns {{parent: string, row?: string} | null}
 */
export function placeKeyword(doc, edits, keyword) {
  const hidden = hiddenSet(doc, edits);
  const sections = doc.sections.filter((s) => s.kind === "skills" && s.items.length && !hidden.has(s.id));
  const home = sections.find((s) => !s.items.every((i) => isSpokenRow({ id: i.id, label: i.label, items: i.skills ?? [] }))) ?? sections[0];
  if (!home) return null;
  // Rows are addressed by position: a new row shares its section's id.
  const rows = skillRowsOf(doc, edits);
  const { id, row } = pickRow(keyword, rows.map((r, i) => ({ ...r, id: String(i) })));
  if (id === null) return { parent: home.id, row: row ?? undefined };
  const picked = rows[Number(id)];
  return picked.row ? { parent: picked.id, row: picked.row } : { parent: picked.id };
}

/**
 * The id an added-back bullet answers to in `order`, so it moves among the
 * tailored bullets like any other. Tailored bullets are `{item}b{n}`; the `r`
 * keeps the two from ever colliding.
 *
 * @param {string} itemId
 * @param {number} index into the item's `restorable`
 */
export function restoredId(itemId, index) {
  return `${itemId}r${index}`;
}

/**
 * An added-back bullet as an ordinary one, so the same rewording, AI rewrite
 * and keyword count work on it. Its tailored text is the cv.md text until the
 * user rewords it.
 *
 * @param {StudioItem} item
 * @param {number} index into the item's `restorable`
 * @returns {StudioBullet}
 */
export function restoredBullet(item, index) {
  const { text, keywords, rank } = item.restorable[index];
  return { id: restoredId(item.id, index), tailored: text, base: text, change: "same", similarity: 1, keywords: { tailored: keywords, base: keywords }, drivenBy: [], ...(rank ? { rank } : {}) };
}

/**
 * Id of the user's own bullet (under an entry) or keyword (under a
 * competencies section). Removing one blanks its text instead of splicing, so
 * later ids, and the order that names them, stay put.
 *
 * @param {string} parentId
 * @param {number} index into `edits.extra[parentId]`
 */
export function extraId(parentId, index) {
  return `${parentId}x${index}`;
}

/**
 * The user's own additions under one parent that still have text, with their ids.
 *
 * @param {StudioEdits} edits
 * @param {string} parentId
 * @returns {{id: string, index: number, text: string, keywords: string[]}[]}
 */
export function extrasOf(edits, parentId) {
  return (edits.extra?.[parentId] ?? []).map((e, index) => ({ id: extraId(parentId, index), index, ...e })).filter((e) => e.text.trim());
}

/** @param {string} sourceHash @returns {StudioEdits} */
export function emptyEdits(sourceHash) {
  return { v: 1, sourceHash, preset: { ...DEFAULT_PRESET }, use: {}, hidden: [], shown: [], order: {}, restored: {}, extra: {}, titles: {} };
}

/** True when Reset would change nothing. A fresh object here would still count as a new undo step. */
function isUntouched(edits) {
  return edits.preset.length === DEFAULT_PRESET.length
    && edits.preset.tone === DEFAULT_PRESET.tone
    && edits.hidden.length === 0
    && edits.shown.length === 0
    && Object.keys(edits.use).length === 0
    && Object.keys(edits.order).length === 0
    && Object.keys(edits.restored).length === 0
    && Object.keys(edits.titles ?? {}).length === 0
    && Object.values(edits.extra ?? {}).every((list) => list.every((e) => !e.text.trim()));
}

/**
 * Edits saved against another version of the tailored CV are dropped rather
 * than misapplied to whatever bullets now sit at the same ids. Null when `raw`
 * is not a v1 edits object at all.
 *
 * @param {unknown} raw
 * @param {string} sourceHash
 * @returns {{edits: StudioEdits, stale: boolean} | null}
 */
export function parseEdits(raw, sourceHash) {
  const r = /** @type {any} */ (raw);
  if (!r || r.v !== 1 || typeof r.sourceHash !== "string") return null;
  if (r.sourceHash !== sourceHash) return { edits: emptyEdits(sourceHash), stale: true };
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const record = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const use = Object.fromEntries(
    Object.entries(record(r.use))
      .filter(([, u]) => u && (u.kind === "base" || u.kind === "tailored" || (u.kind === "custom" && typeof u.text === "string")))
      .map(([k, u]) => [k, u.kind === "custom" ? { kind: "custom", text: u.text, keywords: strings(u.keywords) } : { kind: u.kind }]),
  );
  return {
    edits: {
      v: 1,
      sourceHash,
      preset: {
        length: r.preset?.length === "one-page" ? "one-page" : "full",
        tone: r.preset?.tone === "conservative" ? "conservative" : "tailored",
      },
      use,
      hidden: strings(r.hidden),
      shown: strings(r.shown),
      order: Object.fromEntries(Object.entries(record(r.order)).map(([k, v]) => [k, strings(v)])),
      restored: Object.fromEntries(Object.entries(record(r.restored)).map(([k, v]) => [k, Array.isArray(v) ? v.filter(Number.isInteger) : []])),
      titles: Object.fromEntries(Object.entries(record(r.titles)).filter(([, v]) => typeof v === "string" && v.trim())),
      extra: Object.fromEntries(
        Object.entries(record(r.extra)).map(([k, v]) => [
          k,
          (Array.isArray(v) ? v : []).map((e) => ({ text: typeof e?.text === "string" ? e.text : "", keywords: strings(e?.keywords), ...(typeof e?.row === "string" && e.row.trim() ? { row: e.row } : {}) })),
        ]),
      ),
    },
    stale: false,
  };
}

/**
 * @typedef {{type: "use", id: string, use: BulletUse}
 *   | {type: "toggle", id: string}
 *   | {type: "move", parent: string, id: string, by: -1|1, siblings: string[]}
 *   | {type: "restore", item: string, index: number}
 *   | {type: "unrestore", item: string, index: number}
 *   | {type: "add", parent: string, text: string, keywords: string[], row?: string}
 *   | {type: "refile", parent: string, index: number, to: {parent: string, row?: string}}
 *   | {type: "merge-tags", section: string}
 *   | {type: "remove", parent: string, index: number}
 *   | {type: "set", parent: string, index: number, text: string, keywords: string[]}
 *   | {type: "title", id: string, text: string}
 *   | {type: "preset", preset: Partial<Preset>}
 *   | {type: "reset"}
 *   | {type: "replace", edits: StudioEdits}} StudioAction
 */

/** @param {BulletUse} a @param {BulletUse} b */
function sameBulletUse(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind !== "custom") return true;
  if (a.text !== b.text) return false;
  const left = a.keywords;
  const right = b.keywords;
  return left.length === right.length && left.every((word, i) => word === right[i]);
}

/**
 * @param {StudioEdits} edits
 * @param {StudioAction} action
 * @param {StudioDoc} doc
 * @returns {StudioEdits}
 */
export function studioReducer(edits, action, doc) {
  switch (action.type) {
    case "use": {
      const chosen = edits.use[action.id];
      if (chosen && sameBulletUse(chosen, action.use)) return edits;
      return { ...edits, use: { ...edits.use, [action.id]: action.use } };
    }
    case "toggle": {
      const isHidden = hiddenSet(doc, edits).has(action.id);
      const presetHides = presetHidden(doc, edits.preset).has(action.id);
      const without = (list) => list.filter((x) => x !== action.id);
      if (isHidden) return { ...edits, hidden: without(edits.hidden), shown: presetHides ? [...without(edits.shown), action.id] : without(edits.shown) };
      return { ...edits, hidden: presetHides ? edits.hidden : [...without(edits.hidden), action.id], shown: without(edits.shown) };
    }
    case "move": {
      // Drop ids that are no longer siblings (an added-back bullet that was
      // removed again), or a click would swap with something not on screen.
      const order = (edits.order[action.parent] ?? action.siblings).filter((id) => action.siblings.includes(id));
      for (const id of action.siblings) if (!order.includes(id)) order.push(id);
      const from = order.indexOf(action.id);
      const to = from + action.by;
      if (from < 0 || to < 0 || to >= order.length) return edits;
      [order[from], order[to]] = [order[to], order[from]];
      return { ...edits, order: { ...edits.order, [action.parent]: order } };
    }
    case "restore": {
      const list = edits.restored[action.item] ?? [];
      return list.includes(action.index) ? edits : { ...edits, restored: { ...edits.restored, [action.item]: [...list, action.index] } };
    }
    case "unrestore": {
      const id = restoredId(action.item, action.index);
      const order = edits.order[action.item];
      const { [id]: _dropped, ...use } = edits.use;
      return {
        ...edits,
        use,
        restored: { ...edits.restored, [action.item]: (edits.restored[action.item] ?? []).filter((i) => i !== action.index) },
        order: order?.includes(id) ? { ...edits.order, [action.item]: order.filter((x) => x !== id) } : edits.order,
      };
    }
    case "add": {
      const text = action.text.trim();
      if (!text) return edits;
      const list = edits.extra?.[action.parent] ?? [];
      return { ...edits, extra: { ...edits.extra, [action.parent]: [...list, { text, keywords: action.keywords, ...(action.row ? { row: action.row } : {}) }] } };
    }
    case "refile": {
      const moved = edits.extra?.[action.parent]?.[action.index];
      if (!moved?.text.trim() || (action.parent === action.to.parent && (moved.row ?? "") === (action.to.row ?? ""))) return edits;
      const out = studioReducer(edits, { type: "remove", parent: action.parent, index: action.index }, doc);
      return studioReducer(out, { type: "add", parent: action.to.parent, row: action.to.row, text: moved.text, keywords: moved.keywords }, doc);
    }
    case "merge-tags": {
      // One undo step: every competency goes to the skills row it fits, except
      // what those rows already say, and the grid is hidden.
      const section = doc.sections.find((s) => s.id === action.section && s.kind === "competencies");
      const hidden = hiddenSet(doc, edits);
      if (!section || hidden.has(section.id) || !placeKeyword(doc, edits, "")) return edits;
      const tags = [...section.items.filter((i) => !hidden.has(i.id)).map((i) => ({ text: i.label, keywords: i.ownKeywords })), ...extrasOf(edits, section.id)];
      let next = edits;
      for (const { text, keywords } of tags) {
        const rows = skillRowsOf(doc, next);
        const said = rows.flatMap((r) => [r.label, ...r.items]).join(", ").toLowerCase();
        if (rowsCover(rows, text) && keywords.every((k) => said.includes(k.toLowerCase()))) continue;
        const spot = placeKeyword(doc, next, text);
        if (spot) next = studioReducer(next, { type: "add", ...spot, text, keywords }, doc);
      }
      return { ...next, hidden: [...next.hidden.filter((id) => id !== section.id), section.id], shown: next.shown.filter((id) => id !== section.id) };
    }
    case "set": {
      const list = edits.extra?.[action.parent] ?? [];
      const text = action.text.trim();
      if (!text || !list[action.index]?.text.trim() || list[action.index].text === text) return edits;
      return { ...edits, extra: { ...edits.extra, [action.parent]: list.map((e, i) => (i === action.index ? { text, keywords: action.keywords } : e)) } };
    }
    case "remove": {
      const list = edits.extra?.[action.parent] ?? [];
      if (!list[action.index]?.text.trim()) return edits;
      return { ...edits, extra: { ...edits.extra, [action.parent]: list.map((e, i) => (i === action.index ? { text: "", keywords: [] } : e)) } };
    }
    case "title": {
      // Blank, or back to the CV's own wording, clears the edit.
      const original = doc.titles?.find((t) => t.id === action.id)?.text;
      const text = action.text.replace(/\s+/g, " ").trim();
      const titles = { ...(edits.titles ?? {}) };
      if (!text || text === original) delete titles[action.id];
      else titles[action.id] = text;
      return (edits.titles ?? {})[action.id] === titles[action.id] ? edits : { ...edits, titles };
    }
    case "preset": {
      const preset = { ...edits.preset, ...action.preset };
      if (preset.length === edits.preset.length && preset.tone === edits.preset.tone) return edits;
      return { ...edits, preset };
    }
    case "reset":
      return isUntouched(edits) ? edits : emptyEdits(edits.sourceHash);
    case "replace":
      return action.edits;
  }
}

/**
 * The ids a length preset hides. Derived on every read instead of written into
 * `hidden`, so switching back to full length restores exactly what the preset
 * took away and nothing the user hid by hand.
 *
 * @param {StudioDoc} doc
 * @param {Preset} preset
 */
export function presetHidden(doc, preset) {
  const out = new Set();
  if (preset.length !== "one-page") return out;
  for (const s of doc.sections) {
    if (s.kind === "experience") {
      s.items.forEach((item, k) => {
        const keep = k === 0 ? ONE_PAGE.firstEntryBullets : ONE_PAGE.otherEntryBullets;
        item.bullets.slice(keep).forEach((b) => out.add(b.id));
      });
    }
    if (s.kind === "projects") s.items.slice(ONE_PAGE.projects).forEach((i) => out.add(i.id));
  }
  return out;
}

/** @param {StudioDoc} doc @param {StudioEdits} edits */
export function hiddenSet(doc, edits) {
  const out = presetHidden(doc, edits.preset);
  for (const id of edits.shown) out.delete(id);
  for (const id of edits.hidden) out.add(id);
  return out;
}

/**
 * Which wording a bullet shows. An explicit choice wins. Without one, the
 * conservative tone keeps the original wherever the tailor rewrote heavily.
 *
 * @param {StudioBullet} b
 * @param {StudioEdits} edits
 * @returns {{source: "tailored"|"base"|"custom", text: string, keywords: string[]}}
 */
export function bulletShown(b, edits) {
  const use = edits.use[b.id];
  if (use?.kind === "custom") return { source: "custom", text: use.text, keywords: use.keywords };
  const wantBase = use ? use.kind === "base" : edits.preset.tone === "conservative" && b.change === "edited" && b.similarity < HEAVY_EDIT;
  if (wantBase && b.base !== null) return { source: "base", text: b.base, keywords: b.keywords.base };
  return { source: "tailored", text: b.tailored, keywords: b.keywords.tailored };
}

/**
 * Everything the preview and the coverage meter need, from one walk.
 *
 * @param {StudioDoc} doc
 * @param {StudioEdits} edits
 * @returns {{view: import("./html-blocks.mjs").BlockView, added: Record<string, import("./html-blocks.mjs").AddedBullet[]>,
 *            tags: Record<string, import("./html-blocks.mjs").AddedBullet[]>,
 *            coverage: {present: string[], missing: string[], pct: number|null}}}
 */
export function resolveStudio(doc, edits) {
  const hidden = hiddenSet(doc, edits);
  const text = {};
  const added = {};
  const tags = {};
  const found = new Set(doc.fixedKeywords);
  // A headline or job title the user typed covers the keywords it spells out.
  const typed = ` ${Object.values(edits.titles ?? {}).join(" | ").toLowerCase().replace(/[|,;()]/g, " ").replace(/\s+/g, " ")} `;
  for (const k of doc.keywords) if (typed.includes(` ${k.toLowerCase()} `)) found.add(k);
  for (const s of doc.sections) {
    const visibleItems = s.items.filter((i) => !hidden.has(i.id));
    if (!hidden.has(s.id)) {
      if (s.kind === "competencies") {
        const own = extrasOf(edits, s.id);
        if (own.length) tags[s.id] = own.map(({ id, text }) => ({ id, text }));
        own.filter((e) => !hidden.has(e.id)).forEach((e) => e.keywords.forEach((k) => found.add(k)));
      }
      if (s.kind === "skills") {
        const rows = newRowsOf(edits, s.id);
        if (rows.length) tags[s.id] = rows.map((r) => ({ id: r.extras[0].id, row: r.row, text: r.extras.map((e) => e.text).join(", ") }));
        rows.forEach((r) => r.extras.forEach((e) => e.keywords.forEach((k) => found.add(k))));
      }
      for (const item of visibleItems) {
        item.ownKeywords.forEach((k) => found.add(k));
        for (const b of item.bullets) {
          const shown = bulletShown(b, edits);
          if (shown.source !== "tailored") text[b.id] = shown.text;
          if (!hidden.has(b.id)) shown.keywords.forEach((k) => found.add(k));
        }
        const restored = (edits.restored[item.id] ?? []).filter((i) => item.restorable[i]).map((i) => ({ id: restoredId(item.id, i), ...bulletShown(restoredBullet(item, i), edits) }));
        const own = item.kind === "entry" ? extrasOf(edits, item.id) : [];
        if (restored.length || own.length) {
          added[item.id] = [...restored.map(({ id, text }) => ({ id, text })), ...own.map(({ id, text }) => ({ id, text }))];
          restored.forEach((b) => b.keywords.forEach((k) => found.add(k)));
          own.filter((e) => !hidden.has(e.id)).forEach((e) => e.keywords.forEach((k) => found.add(k)));
        }
      }
    }
  }
  const present = doc.keywords.filter((k) => found.has(k));
  const missing = doc.keywords.filter((k) => !found.has(k));
  return {
    view: { hidden, order: edits.order, text, titles: edits.titles ?? {} },
    added,
    tags,
    coverage: { present, missing, pct: doc.keywords.length ? Math.round((present.length / doc.keywords.length) * 100) : null },
  };
}

/**
 * Word-level diff for the inline before and after view.
 *
 * @param {string} before
 * @param {string} after
 * @returns {{op: "same"|"del"|"ins", text: string}[]}
 */
export function wordDiff(before, after) {
  const tokens = (t) => t.match(/\s+|[,;:](?=\s|$)|[^\s,;:]+|[,;:]/g) ?? [];
  const a = tokens(before);
  const b = tokens(after);
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  const push = (op, text) => {
    const last = out[out.length - 1];
    if (last?.op === op) last.text += text;
    else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push("del", a[i++]);
    else push("ins", b[j++]);
  }
  while (i < a.length) push("del", a[i++]);
  while (j < b.length) push("ins", b[j++]);
  return readableRuns(out);
}

const SHORT_SAME = 2;

/**
 * A raw word diff of a rewrite interleaves small matches ("the", ",") between
 * changes and reads as noise. Short unchanged stretches between two changes
 * are folded into the change, and each change prints as all removed words,
 * then all inserted words.
 *
 * @param {{op: "same"|"del"|"ins", text: string}[]} parts
 */
function readableRuns(parts) {
  const isShort = (t) => t.trim().split(/\s+/).filter(Boolean).length <= SHORT_SAME;
  const out = [];
  let del = "";
  let ins = "";
  const flush = () => {
    if (del) out.push({ op: "del", text: del });
    // A removed word and the words that replace it are printed as two runs.
    // Without a space at that boundary the runs glue: "thewrites", "read.messy".
    if (del && ins && /\S$/.test(del) && /^\S/.test(ins)) out.push({ op: "same", text: " " });
    if (ins) out.push({ op: "ins", text: ins });
    del = "";
    ins = "";
  };
  parts.forEach((p, k) => {
    if (p.op === "del") del += p.text;
    else if (p.op === "ins") ins += p.text;
    else if (
      (del || ins) &&
      k < parts.length - 1 &&
      isShort(p.text) &&
      ((parts[k - 1]?.op === "del" && parts[k + 1]?.op === "ins") ||
        (parts[k - 1]?.op === "ins" && parts[k + 1]?.op === "del"))
    ) {
      del += p.text;
      ins += p.text;
    } else {
      flush();
      out.push(p);
    }
  });
  flush();
  return out;
}

/** How many earlier edit states Undo can step back through. */
export const UNDO_LIMIT = 30;

/**
 * The undo history after recording `state`: oldest first, so Undo pops the
 * most recent. Past the limit the oldest state is dropped.
 *
 * @param {StudioEdits[]} history
 * @param {StudioEdits} state - The edits from before the change being recorded.
 * @param {number} [limit]
 * @returns {StudioEdits[]}
 */
export function pushUndo(history, state, limit = UNDO_LIMIT) {
  return [...history, state].slice(-limit);
}

/**
 * Cmd+Z or Ctrl+Z steps back. Shift stays out so Cmd+Shift+Z and Ctrl+Shift+Z
 * remain redo. Caps Lock reports Z with shift off, so the letter is folded.
 *
 * @param {{ key?: string, shiftKey?: boolean, metaKey?: boolean, ctrlKey?: boolean }} event
 * @returns {boolean}
 */
export function isStudioUndoKey(event) {
  const key = typeof event?.key === "string" ? event.key.toLowerCase() : "";
  return key === "z" && event.shiftKey !== true && Boolean(event.metaKey || event.ctrlKey);
}

/**
 * Record one edit against the edits on screen now.
 *
 * A wording save can call this after an await. The edits argument has to be
 * the current ones, not the snapshot from when that request started, or Undo
 * drops a hide that happened in between.
 *
 * @param {StudioEdits} current
 * @param {StudioAction} action
 * @param {StudioDoc} doc
 * @param {StudioEdits[]} history
 */
export function applyRecordedEdit(current, action, doc, history) {
  const next = studioReducer(current, action, doc);
  if (next === current) return { edits: current, history, recorded: false };
  return { edits: next, history: pushUndo(history, current), recorded: true };
}
