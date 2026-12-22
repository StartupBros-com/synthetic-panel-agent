// The final test, run again by whoever asks. data/test.json holds one real headline test per
// story, with the archive's own views and clicks, and what each chatbot chose: at first (picks),
// after a second look (again), and after a second look with the panel's answer (asked). What the
// panel says is not in the file: it is worked out here, by the model this site ships.
import { follow } from "./second-opinion.mjs";

const top = (values) => values.reduce((best, value, i) => (value > values[best] ? i : best), 0);

/** Clicks per 1,000 views, averaged over the stories added so far. */
export class Tally {
  constructor(chatbots) {
    this.stories = 0;
    this.sums = { random: 0, best: 0, panel: 0 };
    this.chatbots = chatbots.map((name) => ({ name, alone: 0, advised: 0, again: 0, asked: 0 }));
  }

  /** Add one story. `scores` are the panel's, one per headline. Returns the panel's own pick. */
  add({ views, clicks, picks, again, asked }, scores) {
    const rates = clicks.map((c, i) => (1000 * c) / views[i]);
    const pick = top(scores);
    this.stories += 1;
    this.sums.random += rates.reduce((a, b) => a + b) / rates.length;
    this.sums.best += Math.max(...rates);
    this.sums.panel += rates[pick];
    this.chatbots.forEach((bot, i) => {
      bot.alone += rates[picks[i]];
      bot.advised += rates[follow(picks[i], scores)];
      bot.again += rates[again[i]];
      bot.asked += rates[asked[i]];
    });
    return pick;
  }

  /** The averages, in the shape of data/results.json. */
  results() {
    const mean = (sum) => sum / this.stories;
    return {
      stories: this.stories,
      random: mean(this.sums.random),
      best: mean(this.sums.best),
      panel: mean(this.sums.panel),
      chatbots: this.chatbots.map(({ name, ...sums }) => ({ name, ...Object.fromEntries(Object.entries(sums).map(([k, sum]) => [k, mean(sum)])) })),
    };
  }
}

/**
 * Score every story and report as it goes.
 *
 * :param test: data/test.json.
 * :param rate: The reader model, from warmUp().
 * :param options.step: Called with (tally, headline the panel just picked) about 20 times a second.
 * :param options.signal: Stops the run.
 */
export async function runTest({ chatbots, stories }, rate, { step, signal } = {}) {
  const tally = new Tally(chatbots);
  let drawn = 0;
  for (const story of stories) {
    if (signal?.aborted) break;
    const pick = tally.add(story, await rate(story.headlines));
    if (performance.now() - drawn > 50) {
      step?.(tally, story.headlines[pick]);
      await new Promise((resolve) => { setTimeout(resolve); });
      drawn = performance.now();
    }
  }
  return tally;
}
