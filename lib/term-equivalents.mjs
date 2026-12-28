/**
 * Names that mean the same thing on a CV and in a job ad, one group per line,
 * lowercase. The keyword check reads it to see that a CV's "RAG" covers a job's
 * "retrieval-augmented generation"; the fact check reads it so the spelled-out
 * name is not reported as a skill the CV never mentions.
 *
 * Only true equivalents belong here. "GCP" and a single Google Cloud product
 * are not, and neither are two tools of one kind.
 */
export const TERM_EQUIVALENTS = [
  ['javascript', 'js'],
  ['typescript', 'ts'],
  ['kubernetes', 'k8s'],
  ['machine learning', 'ml'],
  ['ci/cd', 'cicd', 'continuous integration and continuous delivery', 'continuous integration and continuous deployment'],
  ['infrastructure as code', 'infrastructure-as-code', 'iac'],
  ['natural language processing', 'nlp'],
  ['large language model', 'large language models', 'llm'],
  ['amazon web services', 'aws'],
  ['google cloud platform', 'gcp'],
  ['postgresql', 'postgres'],
  ['retrieval-augmented generation', 'retrieval augmented generation', 'rag'],
  ['model context protocol', 'mcp'],
  ['optical character recognition', 'ocr'],
  ['convolutional neural network', 'cnn'],
  ['personally identifiable information', 'pii'],
  ['role-based access control', 'role based access control', 'rbac'],
  ['openid connect', 'oidc'],
  ['json web token', 'jwt'],
  ['application programming interface', 'api'],
  ['restful api', 'rest api'],
];

/** A part of a pair is backed by the pair, but does not back it. */
const PART_OF = { 'continuous integration': 'ci/cd', 'continuous delivery': 'ci/cd', 'continuous deployment': 'ci/cd' };

const forms = (term) => (term.length < 3 ? [term] : term.endsWith('s') ? [term, ...(term.length > 3 ? [term.slice(0, -1)] : [])] : [term, `${term}s`]);

/**
 * Other names that back `value` when a source uses them, singular and plural.
 *
 * @param {string} value a normalized (lowercase) name
 * @returns {string[]}
 */
export function equivalentNames(value) {
  const own = forms(value);
  const names = TERM_EQUIVALENTS.filter((group) => group.some((name) => own.includes(name))).flat();
  if (Object.hasOwn(PART_OF, value)) names.push(...TERM_EQUIVALENTS.find((group) => group.includes(PART_OF[value])));
  return [...new Set(names.flatMap(forms))].filter((name) => name !== value);
}
