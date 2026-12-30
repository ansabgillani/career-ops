/**
 * Which Skills row a keyword belongs in.
 *
 * A German-style CV has one skills section, so there is no separate Core
 * Competencies grid: a keyword the user adds, or a competency the AI still
 * emits, is sorted into the row it fits, or into a new row when none does.
 *
 * Pure, so the page, the PDF run and node --test share it.
 *
 * ponytail: a fixed word list, not an AI call, so a click sorts at once. An
 * unknown word goes by shared words, then to the practices row; the Studio has
 * a row picker for the rest.
 *
 * @typedef {{id: string, label: string, items: string[], row?: string}} SkillRow `row` marks a new row the CV does not have yet
 */

const LANGUAGE = String.raw`python|typescript|javascript|java|kotlin|scala|golang|go|rust|c\+\+|c#|c|sql|php|ruby|swift|bash|r`;
const ONLY_LANGUAGES = new RegExp(`^(?:(?:${LANGUAGE})(?:\\s*(?:,|&|/|and)\\s*|\\s+|$))+(?:engineering|programming|development|\\(.*\\))?$`, "i");
const SPOKEN = /\b(english|german|deutsch|french|spanish|italian|dutch|polish|portuguese|turkish|arabic|urdu|hindi|punjabi|russian|ukrainian|chinese|mandarin|japanese)\b/i;

/** Tried in order: a specific tool name before the general words that surround it. */
const GROUPS = [
  ["enterprise", "Industry & Enterprise", /\b(sap|erp|plm|mes|cad|cam|crm|bim|ifc|nx|scada|plc|opc|iot|industrial|manufacturing|automotive|salesforce|geospatial|gis|3d|three\.js)\b/i],
  ["security", "Security & Compliance", /\b(security|secure (?!tool)\w+|gdpr|compliance|privacy|protection|pii|permissions?|authori[sz]ation|authentication|oauth|oidc|access (?:control|management)|least[- ]privilege|encryption|devsecops|anonymi[sz]ation)\b/i],
  ["tooling", "AI Coding Tools", /\b(claude code|cursor|codex|github copilot|windsurf|(?:ai )?coding (?:agents?|assistants?|tools?))\b/i],
  ["llm", "AI & LLMs", /\b(llms?|llmops|gen ?ai|generative|agents?|agentic|rag|retrieval|semantic|prompts?|mcp|lang(?:chain|graph|fuse|smith)|claude|anthropic|openai|gpt|copilot|gemini|embeddings?|vector|guardrail\w*|human[- ]in[- ]the[- ]loop|(?:tool|function)[ /-]?(?:function )?(?:calling|use|integration)|structured outputs?|evals?|eval sets?|evaluations?|benchmarks?|fine-?tuning|ai)\b/i],
  ["ml", "Machine Learning", /\b(machine learning|ml|mlops|deep learning|computer vision|ocr|nlp|natural language|pytorch|tensorflow|scikit\w*|hugging ?face|transformers?|bert|yolo|opencv|neural|models?|bias|data splits?|(?<!business )metrics|statistic\w*|experiment\w*|a\/b|recommend\w*|personali[sz]ation|forecasting|predictive|gradient boost\w*|learning[- ]to[- ]rank|algorithms?|operations research|(?:constraint|classical|mathematical|marketplace) optimi[sz]ation|optimi[sz]ation (?:models?|solvers?)|information extraction|document processing|fraud detection|or-tools|numpy|scipy|pandas|data science|training|inference)\b/i],
  ["quality", "Testing & Observability", /\b(tests?|testing|tdd|pytest|jest|vitest|playwright|cypress|selenium|observability|monitoring|incidents?|on-call|reliability|sre|sentry|datadog|new relic|grafana|prometheus|opentelemetry|sla|slos?|tracing|logging|profiling|troubleshooting|debugging|performance)\b/i],
  ["cloud", "Cloud & DevOps", /\b(aws|azure|gcp|google cloud|cloud|docker|kubernetes|k8s|helm|terraform|infrastructure|iac|ci\/cd|ci|jenkins|github actions|gitlab|devops|serverless|lambda|deployments?|linux|nginx|containers?|containeri[sz]ation)\b/i],
  ["frontend", "Frontend", /\b(react|angular|vue|svelte|next\.?js|css|html|tailwind|front-?end|ui|ux|redux|vite|web components?)\b/i],
  ["data", "Data & Databases", /\b(sql|postgres\w*|mysql|nosql|mongo\w*|redis|dynamodb|databases?|kafka|rabbitmq|streams?|streaming|etl|elt|airflow|spark|dbt|snowflake|bigquery|databricks|warehous\w*|elasticsearch|opensearch|search|power bi|business intelligence|kpis?|dashboards?|ingestion|analytics|data)\b/i],
  ["backend", "Backend & Architecture", /\b(apis?|rest\w*|graphql|grpc|openapi|microservices?|distributed|event-driven|fastapi|django|flask|nest\.?js|node\.?js|spring|back-?end|full-?stack|architecture|system design|systems?|fault|availability|async\w*|events?|webhooks?|idempoten\w*|scalab\w*|concurrency|integrations?|payments?|services?|multi-?tenan\w*|queues?|celery)\b/i],
  ["practices", "Engineering Practices", /\b(agile|scrum|kanban|leadership|mentor\w*|mvp|proof of concept|lifecycle|ownership|code reviews?|stakeholders?|collaboration|roadmaps?|rfcs?|documentation|product|git|version control|jira|engineering practices|tooling|tools|workflows?|automation)\b/i],
];

/** Where a keyword goes when the CV has no row of its own group. */
const RELATED = { llm: ["ml"], ml: ["llm"], data: ["backend"], backend: ["data", "frontend"], frontend: ["backend"], quality: ["cloud", "practices"], cloud: ["quality", "backend"], enterprise: [], languages: ["backend"], practices: ["quality"], spoken: [], security: ["practices", "backend", "data"], tooling: ["practices", "llm"] };
const LABELS = { ...Object.fromEntries(GROUPS.map(([id, label]) => [id, label])), languages: "Programming Languages", spoken: "Spoken Languages" };
const COMMON = new Set(["and", "the", "for", "with", "data", "systems", "system", "development", "engineering", "production", "software", "tools", "design", "services"]);
const MAX_ROWS = 6;

/** @param {string} text @returns {string|null} */
export function skillGroup(text) {
  const t = String(text).trim();
  if (SPOKEN.test(t)) return "spoken";
  if (ONLY_LANGUAGES.test(t)) return "languages";
  return GROUPS.find(([, , re]) => re.test(t))?.[0] ?? null;
}

/** Every group a row's name covers: "Backend & Databases" takes both. */
function labelGroups(label) {
  const l = label.trim();
  if (/\b(coding|developer|dev) (agents?|tools?|assistants?)\b/i.test(l)) return ["tooling"];
  const out = GROUPS.filter(([, , re]) => re.test(l)).map(([id]) => id);
  if (/^(programming|coding|languages?)\b/i.test(l)) out.push("languages");
  if (/^engineering\b/i.test(l) || (!out.length && /\b(engineering|delivery)\b/i.test(l))) out.push("practices");
  return out;
}

/** Items of a row, split on commas and bullets outside brackets. @param {string} text */
export function splitRow(text) {
  return String(text).replace(/&bull;/g, "•").split(/[,;•](?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
}

const wordsOf = (text) => new Set((text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#./-]*/gu) ?? []).filter((w) => w.length > 2 && !COMMON.has(w)).map((w) => w.replace(/(?<=\w{3})s$/, "")));

/** True when the rows, names included, already say every part of the text ("Docker & Kubernetes", "Python engineering"). */
export function rowsCover(rows, text) {
  const all = rows.flatMap((r) => [r.label, ...r.items]).join(" , ").toLowerCase();
  const has = (part) => new RegExp(`(?<![\\p{L}\\p{N}])${part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/i, "")}s?(?![\\p{L}\\p{N}+#])`, "iu").test(all);
  const parts = String(text).split(/\s*(?:&|,|\band\b)\s*/i).map((s) => s.replace(/(?<=\S)\s+(engineering|development|programming)$/i, "")).filter(Boolean);
  return parts.length > 0 && (has(text) || parts.every(has));
}

/** True when a row lists spoken languages rather than skills. @param {SkillRow} row */
export function isSpokenRow(row) {
  return row.items.length > 0 && row.items.every((i) => skillGroup(i) === "spoken");
}

/**
 * The row a keyword belongs in: an existing one, or the name of a new one.
 *
 * @param {string} keyword
 * @param {SkillRow[]} rows
 * @returns {{id: string|null, row: string|null}} `id` of an existing row, else the new `row`'s name
 */
export function pickRow(keyword, rows) {
  const group = skillGroup(keyword) ?? "practices";
  const known = skillGroup(keyword) !== null;
  const words = wordsOf(keyword);
  const scored = rows
    .filter((r) => isSpokenRow(r) === (group === "spoken"))
    .map((r) => {
      const labels = labelGroups(r.label);
      const near = (RELATED[group] ?? []).findIndex((g) => labels.includes(g));
      const share = r.items.length ? r.items.filter((i) => skillGroup(i) === group).length / r.items.length : 0;
      const shared = (text, each) => [...wordsOf(text)].filter((w) => words.has(w)).length * each;
      const overlap = Math.min(shared(r.label, 2) + shared(r.items.join(" "), 1), 3);
      return { r, own: (labels.includes(group) ? 3 : 0) + (share > 0 ? Math.max(2 * share, 0.5) : 0) + overlap, related: near < 0 ? 0 : 1 - near * 0.2 };
    });
  const best = (key) => scored.reduce((a, b) => (b[key] > (a?.[key] ?? 0) ? b : a), null)?.r;
  const own = best("own");
  if (own) return { id: own.id, row: null };
  const name = LABELS[group];
  const lines = rows.filter((r) => !isSpokenRow(r)).length;
  if (name && (lines < MAX_ROWS || !lines) && (known || !lines)) return { id: null, row: name };
  const fallback = best("related") ?? scored.findLast(({ r }) => !labelGroups(r.label).includes("tooling"))?.r ?? scored[0]?.r;
  return fallback ? { id: fallback.id, row: null } : { id: null, row: name ?? LABELS.practices };
}

/**
 * Move a payload's competencies into its skills rows. A competency the rows
 * already say is dropped; nothing is reworded.
 *
 * @param {{competencies?: unknown, skills?: unknown}} payload changed in place
 */
export function foldCompetencies(payload) {
  const tags = (Array.isArray(payload.competencies) ? payload.competencies : splitRow(payload.competencies ?? "")).map((t) => String(t ?? "").trim()).filter(Boolean);
  delete payload.competencies;
  if (!tags.length) return;
  const skills = (Array.isArray(payload.skills) ? payload.skills : []).filter((s) => s && typeof s === "object").map((s) => ({ ...s, items: Array.isArray(s.items) ? s.items.map(String) : splitRow(s.items ?? "") }));
  for (const tag of tags) {
    const rows = skills.map((s, i) => ({ id: String(i), label: String(s.category ?? ""), items: s.items }));
    // The CV's own Languages section already says it.
    if (skillGroup(tag) === "spoken" && Array.isArray(payload.languages) && payload.languages.length) continue;
    if (rowsCover(rows, tag)) continue;
    const { id, row } = pickRow(tag, rows);
    if (id !== null) skills[Number(id)].items.push(tag);
    else skills.push({ category: row, items: [tag] });
  }
  payload.skills = skills;
}
