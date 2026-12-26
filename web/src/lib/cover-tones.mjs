/** Step 6D's tone choices, keyed by the id the form submits. */
export const COVER_TONES = Object.freeze({
  founder: "Founder-direct (TL;DR first, specific, no fluff)",
  formal: "Formal",
  direct: "Direct",
  conversational: "Conversational",
  mirror: "Mirror the JD",
});

/** Extra writing rules a tone carries into the cover prompt. */
export const COVER_TONE_GUIDES = Object.freeze({
  founder: `Write it like a sharp engineer's short email to a busy founder, not a formal letter. This overrides Step 8's paragraph lengths and the Step 10 word target: 200-300 words in total.
   - opening = a one or two sentence TL;DR: who the candidate is, the single strongest proof for THIS company, and what they would do for it. Do not write the word "TL;DR" or start with "I am applying for".
   - profile_intro = two or three plain sentences connecting what the candidate has built to this company's product. Name the actual systems, stacks and numbers from cv.md.
   - achievements = at most three bullets, chosen for this company's problems, never a tour of the CV.
   - problems_section = two or three concrete things the candidate would build, fix or test in the first weeks, grounded in the JD and the Step 3 research. Phrase them as proposals ("I'd start by..."), never as claims about the company's internals.
   - closing = one specific, low-friction ask (a short call, or walking through one named system). No "thank you for your consideration".
   - Plain words, short sentences, first person, contractions are fine. Every sentence must say something only this candidate could say to this company.
   - Banned: "I am writing to", "excited", "thrilled", "passionate", "I believe I would be a great fit", "proven track record", "leverage", "synergy", "fast-paced", "dynamic", "delve", "seamless", "cutting-edge", "robust", "spearheaded", "innovative", "in today's", "not only... but also", rhetorical questions, lists of three adjectives, em dashes, generic praise of the company, and restating the job description back to them.`,
});
