// This is a presentation threshold on the 1–5 SSR scale, not a significance test.
const CLOSE_GAP = 0.10;

/** Interpret a run without changing the scores or ranking returned to callers. */
export function readDecision({ result, full, handoff }) {
  const [lead, second] = full.ranking;
  if (result.verdict !== "comparable" || !lead || !second ||
      !Number.isFinite(lead.score) || !Number.isFinite(second.score)) {
    return { kind: "invalid" };
  }

  const gap = lead.score - second.score;
  const kind = lead.score.toFixed(2) === second.score.toFixed(2) ? "tie" :
    gap < CLOSE_GAP ? "close" : "lead";
  const leadId = lead.variant_id;
  const secondId = second.variant_id;
  let dissent = null;
  let largestReversal = 0;
  for (const personaId of handoff.personas) {
    const leadingScore = full.per_variant[leadId].persona_scores[personaId];
    const otherScore = full.per_variant[secondId].persona_scores[personaId];
    const reversal = otherScore - leadingScore;
    if (!Number.isFinite(reversal) || reversal <= largestReversal ||
        otherScore.toFixed(2) === leadingScore.toFixed(2)) continue;

    const group = full.per_persona_variant[`${leadId}:${personaId}`];
    let record;
    let lowest = otherScore;
    for (const candidate of handoff.records) {
      if (candidate.variant_id !== leadId || candidate.persona_id !== personaId ||
          typeof candidate.reaction !== "string" || !candidate.reaction.trim()) continue;
      const score = group?.sample_scores[candidate.sample_index];
      if (score < lowest) {
        lowest = score;
        record = candidate;
      }
    }
    if (!record) continue;
    largestReversal = reversal;
    dissent = { personaId, leadingScore, otherScore, reaction: record.reaction };
  }
  const testIds = full.ranking.filter((row, i) => i < 2 || lead.score - row.score < CLOSE_GAP)
    .map((row) => row.variant_id);
  return { kind, leadId, secondId, gap, dissent, testIds };
}
