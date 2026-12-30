// Simulated scores for six applicant tracking systems. No AI, no network.
//
// Adapted from ats-screener (MIT, see LICENSE-ats-screener.txt). The weights
// and pass marks are that project's estimates, not numbers any vendor
// published. Changed here: keywords are the job's real keywords, not every word
// of the ad, and education does not ask for a US GPA.

/**
 * @typedef {object} ScoreInput
 * @property {number | null} keywords       Share of the job's keywords present, 0-100, null without a keyword list.
 * @property {number | null} exactKeywords  The same, counting only the exact wording.
 * @property {string[]} sections
 * @property {string[]} bullets
 * @property {string} educationText
 * @property {string} text
 * @property {number} skills
 * @property {number} pages
 * @property {boolean} columns
 * @property {boolean} tables
 * @property {boolean} images
 */

const FULL = ["contact", "experience", "education", "skills"];
const missingOf = (need, input) => need.filter((s) => !input.sections.includes(s)).length;
const share = (list, test) => (list.length ? list.filter((x) => test(x)).length / list.length : 0);

// weights: layout, keywords, sections, experience, education, numbers
const SYSTEMS = [
  { id: "workday", name: "Workday", exact: true, strict: 0.9, pass: 70, w: [0.25, 0.3, 0.15, 0.15, 0.1, 0.05], need: FULL, adjust: (i) => (i.pages > 2 ? -8 : 0) },
  { id: "taleo", name: "Taleo", exact: true, strict: 0.85, pass: 65, w: [0.2, 0.35, 0.15, 0.15, 0.1, 0.05], need: FULL, adjust: (i) => (i.skills < 5 ? -10 : 0) + (missingOf(FULL, i) > 1 ? -8 : 0) },
  { id: "successfactors", name: "SuccessFactors", exact: true, strict: 0.85, pass: 65, w: [0.25, 0.25, 0.2, 0.15, 0.1, 0.05], need: FULL, adjust: (i) => (!/\b(19|20)\d{2}\b/.test(i.text) ? -10 : i.bullets.length ? 0 : -8) - 5 * missingOf(FULL, i) },
  { id: "icims", name: "iCIMS", exact: false, strict: 0.6, pass: 60, w: [0.15, 0.3, 0.15, 0.2, 0.1, 0.1], need: ["contact", "experience", "education"], adjust: (i) => (i.skills >= 10 ? 5 : 0) },
  { id: "greenhouse", name: "Greenhouse", exact: false, strict: 0.4, pass: 55, w: [0.1, 0.25, 0.1, 0.25, 0.1, 0.2], need: ["experience", "education"], adjust: (i) => (share(i.bullets, (b) => /\d+%|[$€][\d,.]+|\d+\s*(?:x|times)/i.test(b)) >= 0.4 ? 8 : 0) + (i.sections.includes("projects") ? 3 : 0) },
  {
    id: "lever", name: "Lever", exact: false, strict: 0.35, pass: 50, w: [0.08, 0.22, 0.1, 0.3, 0.1, 0.2], need: ["experience"],
    adjust: (i) => {
      const length = i.bullets.reduce((n, b) => n + b.length, 0) / Math.max(1, i.bullets.length);
      return (length >= 60 && length <= 150 ? 5 : 0) + (i.sections.includes("summary") ? 3 : 0);
    },
  },
];

const VERBS = new Set("achieved accelerated administered advanced analyzed architected automated boosted built centralized championed collaborated consolidated contributed converted coordinated created cut decreased delivered deployed designed developed directed drove eliminated enabled engineered ensured established exceeded executed expanded facilitated founded gave generated grew headed identified implemented improved increased influenced initiated integrated introduced launched led managed maximized mentored migrated modernized negotiated operated optimized orchestrated organized overhauled oversaw owned pioneered planned presented prevented prioritized produced programmed proposed published raised redesigned reduced refactored reorganized replaced researched resolved restructured revamped saved scaled secured shortened simplified spearheaded sped standardized streamlined strengthened supervised supported trained transformed unified upgraded".split(" "));
const NUMBERS = [/\d+\s?%/, /[$€]\s?[\d,.]+/, /\b\d+\s*(?:x|times)\b/i, /\d+\+?\s*(?:users?|customers?|clients?|employees?|members?|engineers?|providers?|projects?|products?|applications?|systems?|services?)/i, /\d+\s*(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)/i, /\d{1,3}(?:,\d{3})+/, /\d+\s*(?:million|billion|thousand|k|m)\b/i];
const hasNumber = (b) => NUMBERS.some((p) => p.test(b));
const COUNT_WORDS = /\b(two|three|four|five|six|seven|eight|nine|ten)\b/i;

function layout(input, strict) {
  const words = input.text.split(/\s+/).filter(Boolean).length;
  const odd = (input.text.match(/[^\p{L}\p{N}\s.,;:!?@#$€%&*()\-–—+=/\\'"’|•·]/gu) ?? []).length / Math.max(1, input.text.length);
  const off = (input.columns ? 15 : 0) + (input.tables ? 12 : 0) + (input.images ? 8 : 0) + (input.pages > 2 ? 5 : 0) + (words < 150 ? 10 : words > 1500 ? 3 : 0) + (odd > 0.05 ? 8 : 0);
  return Math.max(0, 100 - off * strict);
}

function experience(bullets) {
  if (!bullets.length) return 0;
  const verbs = share(bullets, (b) => VERBS.has(b.toLowerCase().match(/[a-z]+/)?.[0] ?? ""));
  const numbers = share(bullets, (b) => hasNumber(b) || COUNT_WORDS.test(b));
  return Math.min(1, numbers / 0.4) * 40 + Math.min(1, verbs / 0.7) * 30 + (bullets.length >= 8 ? 30 : bullets.length >= 5 ? 25 : bullets.length >= 3 ? 20 : 10);
}

function education(text) {
  if (!text.trim()) return 20;
  const degree = /\b(ph\.?\s?d|doctor|master|m\.?\s?sc|mba|m\.?\s?a\b|diplom|bachelor|b\.?\s?sc|b\.?\s?a\b|b\.?\s?eng)/i.test(text);
  const school = /universit|hochschule|college|institut|school|akademie|\b(TU|FH|FAU|LMU|RWTH|KIT)\b/i.test(text);
  const field = /\b(?:in|of)\s+\p{Lu}|science|engineering|informatik|wirtschaft|mathemati|physi|business/iu.test(text);
  return (degree ? 40 : 0) + (school ? 25 : 0) + (/\b(19|20)\d{2}\b/.test(text) ? 20 : 0) + (field ? 15 : 0);
}

/** @param {ScoreInput} input */
export function scoreSystems(input) {
  return SYSTEMS.map((s) => {
    const parts = {
      layout: layout(input, s.strict),
      keywords: (s.exact ? input.exactKeywords : input.keywords) ?? 100,
      sections: 100 - (missingOf(s.need, input) / s.need.length) * 100,
      experience: experience(input.bullets),
      education: education(input.educationText),
      numbers: share(input.bullets, hasNumber) * 100,
    };
    const sum = Object.values(parts).reduce((n, v, i) => n + v * s.w[i], 0);
    const score = Math.max(0, Math.min(100, Math.round(sum + s.adjust(input))));
    return { id: s.id, name: s.name, score, pass: s.pass, passes: score >= s.pass, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Math.round(v)])) };
  });
}
