/**
 * employer-redirect.mjs — point aggregator postings at the employer's own ATS (local, not upstream).
 *
 * AGENTS.md → "Aggregator Listings -- Confirm at the Employer": an aggregator row
 * (StepStone, XING, WTTJ, …) is unconfirmed until the employer lists it. This runs
 * confirm-at-employer.mjs over many offers at once, sharing board reads, and
 * swaps the URL to the employer posting on an exact (or employer-linked) title
 * match. Near/contained matches are left on the aggregator with the candidate
 * as a note: AGENTS.md wants those compared by a person first.
 */
import { confirmAtEmployer, makeBoardLister } from '../confirm-at-employer.mjs';
import { isAggregatorUrl } from '../url-key.mjs';

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };

// Some boards put their own name in the company cell; the employer is in the URL then.
const BOARD_NAME = /^(wellfound|angellist|welcome to the jungle|stepstone|xing|linkedin|arbeitnow|startup\.?jobs|germantechjobs)$/i;
export function employerOf(offer) {
  const c = String(offer?.company || '').trim();
  if (c && !BOARD_NAME.test(c)) return c;
  const m = String(offer?.url || '').match(/\/compan(?:y|ies)\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]).replace(/-/g, ' ') : '';
}

// germantechjobs appends " - City" to every title; the employer's board does not.
function titlesOf(offer) {
  const t = String(offer?.title || '').trim();
  const stripped = t.replace(/\s+-\s+[^-]+$/, '');
  return hostOf(offer?.url) === 'germantechjobs.de' && stripped !== t ? [t, stripped] : [t];
}

/**
 * @param {Array<{url:string, company?:string, title?:string}>} offers
 * @returns {Promise<Array<{offer:object, verdict:string, match:string, employerUrl:string, board:string, company:string}>>}
 *   one result per aggregator offer, in no particular order
 */
export async function confirmOffers(offers, { portalsText = '', historyText = '', concurrency = 4, listBoard = makeBoardLister() } = {}) {
  const boards = new Map();
  // An empty board counts as no board: SmartRecruiters answers 200 with no jobs for any slug,
  // and only a found role is acted on here, so an empty list is no evidence either way.
  const memo = (url, company) => {
    if (!boards.has(url)) boards.set(url, listBoard(url, company).then((jobs) => (jobs?.length ? jobs : null)));
    return boards.get(url);
  };
  const queue = offers.filter((o) => isAggregatorUrl(o?.url));
  const out = [];
  const worker = async () => {
    for (let o = queue.shift(); o; o = queue.shift()) {
      const company = employerOf(o);
      let r;
      for (const title of titlesOf(o)) {
        r = await confirmAtEmployer({ url: o.url, company, title }, { listBoard: memo, portalsText, historyText })
          .catch((e) => ({ verdict: 'no_board', match: '', employerUrl: '', board: '', evidence: String(e?.message || e) }));
        if (r.verdict === 'found' && r.match === 'exact') break;
      }
      out.push({ ...r, offer: o, company });
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}

/** Exact or employer-linked match: safe to treat as the same requisition. */
export const isRedirect = (r) => r.verdict === 'found' && (r.match === 'exact' || r.match === 'origin') && Boolean(r.employerUrl);
/** Near / contained title on the employer board: a candidate a person compares. */
export const isCandidate = (r) => r.verdict === 'found' && !isRedirect(r) && Boolean(r.employerUrl);

const addNote = (note, extra) => [note, extra].filter(Boolean).join('; ');

/**
 * Scanner hook: rewrite aggregator offers in place. Returns the aggregator
 * originals of redirected offers so the caller can record them as seen.
 */
export async function redirectOffers(offers, opts = {}) {
  const originals = [];
  for (const r of await confirmOffers(offers, opts)) {
    const o = r.offer;
    if (isRedirect(r)) {
      originals.push({ ...o });
      o.note = addNote(o.note, `via ${hostOf(o.url)}`);
      o.url = r.employerUrl;
      delete o.listingIdentity; // it named the aggregator's posting, not the employer's
    } else if (isCandidate(r)) {
      o.note = addNote(o.note, `employer candidate: ${r.employerUrl}`);
    }
  }
  return originals;
}
