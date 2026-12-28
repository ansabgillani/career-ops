/**
 * Which cv.md bullets a tailored CV uses, decided by a relevance score.
 *
 * The AI scores every cv.md bullet 0-100 against the job. The server then holds
 * the CV to those scores: a role's bullets print best first, and a bullet that
 * an unused one clearly outscores is replaced. Without this, a bullet with a
 * big number (a faster CI run) kept beating one that fits the job better.
 *
 * @typedef {import("./cv-studio/base-cv.mjs").BaseCv} BaseCv
 * @typedef {{company: string, text: string, score: number, need: string, why: string, used: boolean, skip?: string}} RankRow
 */
import { alignBullets, sameCompany } from "./cv-studio/studio.mjs";

/** An unused bullet must beat a used one by more than this to take its place. */
const MARGIN = 5;
/** Highest score for a bullet that names no job requirement it proves. */
const NO_NEED_CAP = 40;

const idOf = (role, bullet) => `R${role + 1}.${bullet + 1}`;
const str = (v) => (typeof v === "string" ? v.trim() : "");

/** Every cv.md bullet with the id the AI scores it under. @param {BaseCv} base */
export function bulletList(base) {
  return base.entries.flatMap((e, r) => e.bullets.map((text, b) => `${idOf(r, b)} [${e.company}] ${text}`)).join("\n");
}

function readScores(raw) {
  const scores = new Map();
  for (const row of Array.isArray(raw) ? raw : []) {
    const value = Number(row?.score);
    if (!str(row?.id) || row.score === null || !Number.isFinite(value)) continue;
    const need = str(row.need);
    const score = Math.round(Math.min(need ? 100 : NO_NEED_CAP, Math.max(0, value)));
    scores.set(str(row.id), { score, need, why: str(row.why), skip: str(row.skip) });
  }
  return scores;
}

/**
 * @param {any} input the AI's CV JSON; its bullets are strings or `{from, text}`
 * @param {BaseCv} base
 * @returns {{payload: any, rows: RankRow[], warnings: string[]}}
 */
export function applyRanking(input, base) {
  const { bullet_scores: raw, ...payload } = input;
  const scores = readScores(raw);
  /** @type {RankRow[]} */
  const rows = [];
  const warnings = [];
  const ranked = scores.size > 0;
  if (!ranked && base.entries.some((e) => e.bullets.length)) warnings.push("Bullets were not ranked: the AI returned no relevance scores. Its own choice and order were kept.");
  if (!Array.isArray(payload.experience)) return { payload, rows, warnings };

  payload.experience = payload.experience.map((entry) => {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.bullets)) return entry;
    const picked = entry.bullets
      .map((b) => (typeof b === "string" ? { from: "", text: b } : { from: str(b?.from), text: str(b?.text) }))
      .filter((b) => b.text.trim());
    const role = base.entries.findIndex((e, r) => sameCompany(e.company, String(entry.company ?? "")) && picked.some((b) => b.from.startsWith(`R${r + 1}.`)));
    const r = role >= 0 ? role : base.entries.findIndex((e) => sameCompany(e.company, String(entry.company ?? "")));
    if (!ranked || r < 0) return { ...entry, bullets: picked.map((b) => b.text) };

    const originals = base.entries[r].bullets;
    const ids = originals.map((_, b) => idOf(r, b));
    const taken = new Set();
    const slots = picked.map((b) => {
      const id = ids.includes(b.from) && !taken.has(b.from) ? b.from : "";
      if (id) taken.add(id);
      return { id, text: b.text };
    });
    // A bullet without a usable id is matched to cv.md by its wording.
    const loose = slots.filter((s) => !s.id);
    const free = ids.filter((id) => !taken.has(id));
    alignBullets(loose.map((s) => s.text), free.map((id) => originals[ids.indexOf(id)])).pairs.forEach((j, k) => {
      if (j !== null) { loose[k].id = free[j]; taken.add(free[j]); }
    });

    const points = (id) => scores.get(id)?.score ?? -1;
    const waiting = ids.filter((id) => !taken.has(id) && scores.has(id) && !scores.get(id).skip).sort((a, b) => points(b) - points(a));
    for (const id of waiting) {
      const weakest = slots.filter((s) => scores.has(s.id)).sort((a, b) => points(a.id) - points(b.id))[0];
      if (!weakest || points(id) <= points(weakest.id) + MARGIN) break;
      const text = originals[ids.indexOf(id)];
      warnings.push(`${base.entries[r].company}: replaced a bullet scoring ${points(weakest.id)} with one scoring ${points(id)} for this job, in cv.md's wording: "${text}"`);
      Object.assign(weakest, { id, text });
    }
    slots.sort((a, b) => (scores.has(a.id) && scores.has(b.id) ? points(b.id) - points(a.id) : Number(scores.has(b.id)) - Number(scores.has(a.id))));

    const used = new Set(slots.map((s) => s.id));
    rows.push(...ids.filter((id) => scores.has(id)).sort((a, b) => points(b) - points(a)).map((id) => {
      const { score, need, why, skip } = scores.get(id);
      return { company: base.entries[r].company, text: originals[ids.indexOf(id)], score, need, why, used: used.has(id), ...(skip && !used.has(id) ? { skip } : {}) };
    }));
    return { ...entry, bullets: slots.map((s) => s.text) };
  });
  return { payload, rows, warnings };
}

/** The saved ranking's rows, or none when the file is not one. @param {unknown} saved @returns {RankRow[]} */
export function rankingRows(saved) {
  const rows = /** @type {any} */ (saved)?.rows;
  return Array.isArray(rows) ? rows.filter((r) => r && typeof r.text === "string" && Number.isFinite(r.score)) : [];
}
