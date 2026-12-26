// Shaping for the ATS keyword-coverage panel.
//
// Pure .mjs so the report view can import it and `node --test` can cover it,
// matching funnel-tiles.mjs / awaiting.mjs.
//
// keyword-match.mjs performs the matching. Display its present and missing
// lists directly, even when an older core also sends a frequency breakdown.

/**
 * @typedef {{term: string}} Kw
 * @typedef {{key: "covered"|"missing"|"gained"|"dropped", label: string, hint: string, terms: string[]}} Tier
 * @typedef {{available: boolean, reason: string|null, total: number, presentCount: number,
 *            coveragePct: number|null, tiers: Tier[], cvKind: "tailored"|"base",
 *            cvFile: string, baseCoveragePct: number|null}} CoverageModel
 */

/**
 * Present the keyword set as covered and missing.
 *
 * @param {{present?: string[], missing?: string[]}} result
 * @returns {Tier[]}
 */
export function splitTiers(result) {
  return [
    {
      key: "covered",
      label: "Covered",
      hint: "matched in the CV",
      terms: arr(result?.present),
    },
    {
      key: "missing",
      label: "Missing",
      hint: "keyword unmatched. Your CV may describe the skill in other words.",
      terms: arr(result?.missing),
    },
  ];
}

/**
 * The panel's model from the route's payload.
 *
 * Accepts null/undefined so a failed fetch can call it directly — an
 * unavailable panel is a normal state here, not an exception.
 *
 * @param {{available?: boolean, reason?: string|null, result?: object|null}|null|undefined} payload
 * @returns {CoverageModel}
 */
export function coverageModel(payload) {
  if (!payload?.available || !payload.result) {
    return {
      available: false,
      reason: typeof payload?.reason === "string" ? payload.reason : "unavailable",
      total: 0,
      presentCount: 0,
      coveragePct: null,
      tiers: [],
      cvKind: "base",
      cvFile: "cv.md",
      baseCoveragePct: null,
    };
  }

  const r = payload.result;
  const total = num(r.total);
  return {
    available: true,
    reason: null,
    total,
    presentCount: num(r.presentCount),
    // A percentage over no keywords is not 0% coverage, it is no measurement —
    // the same rule the analytics rates follow.
    coveragePct: total > 0 && Number.isFinite(r.coveragePct) ? r.coveragePct : null,
    tiers: [...splitTiers(r), ...tailoringDelta(r, payload.base)],
    cvKind: payload.cv?.kind === "tailored" ? "tailored" : "base",
    cvFile: typeof payload.cv?.file === "string" ? payload.cv.file : "cv.md",
    baseCoveragePct: payload.base && num(payload.base.total) > 0 && Number.isFinite(payload.base.coveragePct) ? payload.base.coveragePct : null,
  };
}

/**
 * What tailoring changed: keywords the tailored CV has that cv.md lacks, and
 * keywords cv.md has that the tailored CV lost. Empty when there is no base.
 *
 * @param {{present?: string[]}} tailored
 * @param {{present?: string[]}|null|undefined} base
 * @returns {Tier[]}
 */
export function tailoringDelta(tailored, base) {
  if (!base) return [];
  const now = new Set(arr(tailored?.present));
  const before = new Set(arr(base.present));
  return [
    { key: "gained", label: "Added by tailoring", hint: "not matched in cv.md", terms: [...now].filter((t) => !before.has(t)) },
    { key: "dropped", label: "Dropped by tailoring", hint: "matched in cv.md, missing from the tailored CV", terms: [...before].filter((t) => !now.has(t)) },
  ];
}

/**
 * A coarse band for colouring, never a pass/fail.
 *
 * Deliberately three wide bands rather than a threshold: keyword-match.mjs is
 * explicitly DIAGNOSTIC, and a red "fail" badge would push the reader toward
 * stuffing the CV with terms — the exact behaviour the project rule
 * ("Keywords get reformulated, never fabricated") exists to prevent.
 *
 * @param {number|null} pct
 * @returns {"unknown"|"low"|"mid"|"high"}
 */
export function coverageBand(pct) {
  if (pct === null || !Number.isFinite(pct)) return "unknown";
  if (pct >= 75) return "high";
  if (pct >= 50) return "mid";
  return "low";
}

function arr(v) {
  return Array.isArray(v) ? v.filter((t) => typeof t === "string" && t.trim() !== "") : [];
}
function num(v) {
  return Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0;
}
