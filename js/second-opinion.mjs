// The panel's rule: how the reader model's scores become one answer.
// Nothing here loads a model or touches a page, so the page, the bridge and the tests share it.

export const LIMITS = { min: 2, max: 8, chars: 200 };

// Fitted on stories outside the final test, scored by models that had not seen that story.
// WEIGHT shrinks a score gap to the click gap readers really showed. STEEP turns a lead into
// how often such a lead was real. AGAINST does the same for a lead over the caller's own pick:
// a pick is evidence too, so those leads hold up less often. Under TOSS_UP it is a coin flip.
const WEIGHT = 0.842;
const STEEP = 3.77;
const AGAINST = 2.6;
const TOSS_UP = 0.1;

export const KINDS = ["article_headline", "email_subject", "other"];

export const DESCRIPTION = `Which of ${LIMITS.min} to ${LIMITS.max} headlines for the same article will readers click? Answered by a small model trained on 4,993 randomized headline tests with 78 million views. On 1,701 tests it had not seen, a second look alone did not clearly help any of the four chatbots we tried, and a second look with its answer helped all four, so commit to your own pick first, send it, and take a disagreement seriously. Returns the headline to run and how often the panel was right when it was this sure. Article headlines only. The first call downloads the model (about 40 MB), so allow up to a minute.`;

const LIMITS_NOTE = "Clicks only, learned from one publisher's tests in 2013 to 2015. It does not judge whether a headline is true, fair or worth the reader's time.";

export const inputSchema = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "headlines"],
  properties: {
    kind: { type: "string", enum: KINDS, description: "What the lines are. Only article_headline gets an answer." },
    headlines: {
      type: "array",
      minItems: LIMITS.min,
      maxItems: LIMITS.max,
      items: { type: "string", minLength: 1, maxLength: LIMITS.chars },
      description: "Headlines for one article, each exactly as it would run.",
    },
    your_pick: {
      type: "string",
      maxLength: LIMITS.chars,
      description: "The one you would run, exactly as in headlines. Decide it before you call. It never changes the panel's scores.",
    },
  },
};

// Zero-width spaces, soft hyphens and the like: pasted text carries them and nobody sees them.
const tidy = (text) => text.replace(/[\u00AD\u200B\u200E\u200F\u2060\uFEFF]/g, "").replace(/\s+/g, " ").trim();
const straight = (text) => tidy(text).replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
const refuse = (reason) => ({ ok: false, reason });

/** Check a request. Returns {ok: true, headlines, pick}, with pick -1 when none was given. */
export function check({ kind, headlines, your_pick: given } = {}) {
  if (kind === "email_subject") {
    return refuse("This panel does not judge email subject lines. We tried it on 98 published email tests: it picked 64 winners and two chatbots picked 72 and 76. Trust your own pick there.");
  }
  if (kind !== "article_headline") return refuse("This panel only judges headlines for articles. It was never tested on anything else.");
  if (!Array.isArray(headlines) || headlines.some((h) => typeof h !== "string")) return refuse("Send the headlines as a list of text.");
  const clean = headlines.map(tidy);
  if (clean.length < LIMITS.min || clean.length > LIMITS.max) return refuse(`Send ${LIMITS.min} to ${LIMITS.max} headlines for the same article.`);
  if (clean.some((h) => !h)) return refuse("One of the headlines is empty.");
  if (clean.some((h) => h.length > LIMITS.chars)) return refuse(`Keep each headline to ${LIMITS.chars} characters.`);
  if (new Set(clean.map((h) => straight(h).toLowerCase())).size < clean.length) return refuse("Two of the headlines are the same.");
  if (given == null || given === "") return { ok: true, headlines: clean, pick: -1 };
  const pick = clean.findIndex((h) => straight(h) === straight(String(given)));
  if (pick < 0) return refuse("your_pick must be one of the headlines, word for word.");
  return { ok: true, headlines: clean, pick };
}

const percent = (x) => Math.round(100 * x);
/** How often, out of 100, a lead this size was real: over the next best headline, or against the caller's own pick. */
export const rightPercent = (lead, against = false) => percent(1 / (1 + Math.exp(-(against ? AGAINST : STEEP) * lead)));

/** Which headline to run after asking: the panel's best, unless its lead over your pick is a toss-up. */
export function follow(pick, scores) {
  const best = scores.reduce((top, score, i) => (score > scores[top] ? i : top), 0);
  return WEIGHT * (scores[best] - scores[pick]) >= TOSS_UP ? best : pick;
}

/**
 * Turn scores into the answer.
 *
 * :param headlines: From check().
 * :param pick: The caller's own pick, from check(). It decides the wording, and settles a toss-up. It never changes the ranking.
 * :param scores: The reader model's score per headline, on a log click-rate scale.
 */
export function decide(headlines, pick, scores) {
  const order = headlines.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
  const best = order[0];
  const rival = pick >= 0 && pick !== best ? pick : order[1];
  const lead = WEIGHT * (scores[best] - scores[rival]);
  const verdict = lead < TOSS_UP ? "toss_up" : pick < 0 ? "pick" : pick === best ? "agree" : "switch";
  const [run, other] = verdict === "toss_up" && pick === rival ? [rival, best] : [best, rival];
  const right = verdict === "toss_up" ? null : rightPercent(lead, verdict === "switch");
  const [ours, theirs] = [headlines[run], headlines[other]];
  const why = {
    toss_up: `The panel can’t separate “${ours}” from “${theirs}”.`,
    switch: `When the panel disagreed this strongly in our tests, its choice got more clicks ${right}% of the time.`,
  }[verdict] ?? `When the panel was this sure in our tests, its choice beat the next best ${right}% of the time.`;
  const advice = {
    toss_up: pick < 0 ? "Too close to call, so run the one you like." : "Too close to call, so keep your pick.",
    agree: `Run your pick, “${ours}”.`,
    switch: `Run “${ours}” instead.`,
    pick: `Run “${ours}”.`,
  }[verdict];
  return {
    ok: true,
    verdict,
    run: ours,
    instead_of: theirs,
    right_percent: right,
    why,
    ranking: order.map((i) => ({ headline: headlines[i], score: percent(Math.exp(WEIGHT * (scores[i] - scores[best]))) })),
    limits: LIMITS_NOTE,
    summary: `${advice} ${why}`,
  };
}
