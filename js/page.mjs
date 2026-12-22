// The page: a guessing game on real headline tests, the visitor's own headlines, one chart.
// site-actions.js imports App, so the assistant and the page's buttons run the same code.
import { secondOpinion, warmUp } from "./opinion-service.mjs";
import { runTest } from "./reader-test.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
};
const ROUNDS = 5;
const PEOPLE = 100;

/** Of 100 clicks with equal views, how many went to each headline. */
export function shares({ views, clicks }) {
  const [a, b] = clicks.map((c, i) => c / views[i]);
  const first = Math.round((100 * a) / (a + b));
  return [first, 100 - first];
}

/** What the page says after a guess. */
export function verdict(right, panelRight) {
  if (right) return panelRight ? "Right. The panel got it too." : "Right. You beat the panel.";
  return panelRight ? "No. The panel got this one." : "No. The panel missed it too.";
}

class Game {
  constructor(rounds) {
    this.rounds = rounds;
    this.at = -1;
    this.you = 0;
    this.panel = 0;
    this.cards = ["a", "b"].map((side) => $(`card-${side}`));
    this.people = Array.from({ length: PEOPLE }, () => $("crowd").appendChild(el("i")));
    this.cards.forEach((card, side) => card.addEventListener("click", () => this.guess(side)));
    $("next-round").addEventListener("click", () => this.next());
    addEventListener("resize", () => this.place());
  }

  next() {
    this.at += 1;
    if (this.at % ROUNDS === 0) this.you = this.panel = 0;
    this.round = this.rounds[this.at % this.rounds.length];
    this.guessed = null;
    this.cards.forEach((card, side) => {
      card.className = "headline-card";
      card.disabled = false;
      card.querySelector("[data-text]").textContent = side ? this.round.b : this.round.a;
      card.querySelector("[data-count]").textContent = "";
      card.querySelector("[data-who]").textContent = "";
    });
    $("next-round").hidden = true;
    $("round-status").textContent = `Pair ${(this.at % ROUNDS) + 1} of ${ROUNDS}`;
    this.place();
    if (this.at) this.cards[0].focus();
  }

  guess(side) {
    if (this.guessed != null) return;
    this.guessed = side;
    const split = shares(this.round);
    const winner = split[0] > split[1] ? 0 : 1;
    const panel = this.round.panel === "a" ? 0 : 1;
    this.you += side === winner;
    this.panel += panel === winner;
    this.cards.forEach((card, i) => {
      card.disabled = true;
      card.classList.add(i === winner ? "won" : "lost");
      card.querySelector("[data-count]").textContent = `${split[i]} of 100 clicks`;
      card.querySelector("[data-who]").textContent = [side === i && "You", panel === i && "Panel"].filter(Boolean).join(" + ");
    });
    this.place();
    const last = this.at % ROUNDS === ROUNDS - 1;
    const right = this.rounds.filter((r) => (r.panel === "a") === (shares(r)[0] > 50)).length;
    $("round-status").textContent = verdict(side === winner, panel === winner)
      + ` You ${this.you}, panel ${this.panel}.`
      + (last ? ` Over all ${this.rounds.length} pairs here, the panel gets ${right}.` : "");
    $("next-round").textContent = last ? "Play five more" : "Next pair";
    $("next-round").hidden = false;
    $("next-round").focus({ preventScroll: true });
  }

  /** Stand everyone in the middle, or send them to the headline they clicked. */
  place() {
    if (!this.round) return;
    const box = $("round").getBoundingClientRect();
    const crowd = $("crowd").getBoundingClientRect();
    const split = shares(this.round);
    const trays = this.cards.map((card) => card.querySelector("[data-tray]").getBoundingClientRect());
    this.people.forEach((person, i) => {
      let x;
      let y;
      if (this.guessed == null) {
        const across = Math.min(50, Math.floor(crowd.width / 13));
        const rows = Math.ceil(PEOPLE / across);
        x = crowd.left + crowd.width / 2 + ((i % across) - (across - 1) / 2) * 13;
        y = crowd.top + crowd.height / 2 + (Math.floor(i / across) - (rows - 1) / 2) * 13;
      } else {
        // People alternate sides on the way out, so the crowd parts instead of peeling off.
        const side = (i * 61) % PEOPLE < split[0] ? 0 : 1;
        const place = this.people.slice(0, i).filter((_, j) => ((j * 61) % PEOPLE < split[0] ? 0 : 1) === side).length;
        const across = Math.max(1, Math.floor(trays[side].width / 13));
        x = trays[side].left + (place % across) * 13 + 5;
        y = trays[side].top + Math.floor(place / across) * 13 + 5;
      }
      person.style.transitionDelay = `${(i * 37) % 400}ms`;
      person.style.transform = `translate(${x - box.left - 4}px, ${y - box.top - 4}px)`;
    });
  }
}

const LEADS = {
  pick: "Run this one",
  switch: "Run this one instead",
  agree: "It would run your pick, too",
};

/** Draw one answer: the headline to run if one is clearly ahead, why, then the panel's score for each. */
export function drawAnswer(target, result) {
  target.replaceChildren();
  if (!result.ok) {
    target.append(el("p", "answer-refused", result.reason));
    return;
  }
  const clear = LEADS[result.verdict];
  target.append(el("p", "answer-label", clear ?? "Too close to call"));
  if (clear) target.append(el("p", "answer-pick", result.run));
  target.append(el("p", "answer-why", result.why));
  const list = el("ol", "bars");
  for (const row of result.ranking) {
    const item = el("li");
    const bar = el("span", "bar");
    bar.style.setProperty("--share", `${row.score}%`);
    item.append(el("span", "bar-text", row.headline), bar, el("span", "bar-count", String(row.score)));
    list.append(item);
  }
  target.append(list, el("p", "hint", "The panel’s scores. Its favorite gets 100. It learned from one publisher’s tests, 2013 to 2015."));
}

/** Clicks over random picks. One row per chatbot: its second look alone, and with the panel's answer. Then the panel by itself, and the most anyone could get. */
function drawLifts(target, { random, best, panel, chatbots }) {
  const gain = (clicks) => {
    const percent = Math.round((100 * clicks) / random - 100);
    return `${percent < 0 ? "−" : "+"}${Math.abs(percent)}%`;
  };
  const share = (clicks) => `${Math.max(0, (100 * (clicks - random)) / (best - random || 1))}%`;
  if (!target.firstChild) {
    const list = el("ul", "lifts");
    for (const name of [...chatbots.map((bot) => bot.name), "The panel, by itself", "Best headline, every time"]) {
      const item = el("li");
      item.append(el("span", "bot", name), el("span", "bar"), el("span", "gain"));
      list.append(item);
    }
    list.lastChild.className = "ceiling";
    target.append(list);
  }
  const rows = target.firstChild.children;
  chatbots.forEach(({ again, asked }, i) => {
    const [, bar, figures] = rows[i].children;
    bar.style.setProperty("--alone", share(again));
    bar.style.setProperty("--asked", share(asked));
    figures.replaceChildren(`${gain(again)} → `, el("strong", "", gain(asked)));
  });
  const [, bar, figure] = rows[chatbots.length].children;
  bar.style.setProperty("--asked", share(panel));
  figure.replaceChildren(el("strong", "", gain(panel)));
  rows[chatbots.length + 1].children[2].textContent = gain(best);
}

export class Page {
  headlines() {
    return { headlines: $("headlines").value.split("\n").map((h) => h.trim()).filter(Boolean) };
  }

  /** Answer one request and show it. The form and the assistant can ask at once: the page shows the newer question. */
  async opinion(args) {
    const target = $("answer");
    const line = el("p", "answer-empty", "The panel is reading…");
    this.latest = line;
    target.replaceChildren(line);
    try {
      const result = await secondOpinion(args, {
        progress: (share) => { line.textContent = `Fetching the panel… ${Math.round(100 * share)}%`; },
      });
      if (this.latest === line) drawAnswer(target, result);
      return result;
    } catch (error) {
      if (this.latest === line) target.replaceChildren(el("p", "answer-refused", "The panel could not load. Check your connection and try again."));
      throw error;
    }
  }

  async submit(event) {
    event.preventDefault();
    const button = $("ask");
    button.disabled = true;
    try {
      await this.opinion({ kind: "article_headline", ...this.headlines() });
    } catch (error) {
      console.error("The panel could not answer", error);
    } finally {
      button.disabled = false;
    }
  }

  async copyUrl() {
    const field = $("network-url");
    field.select();
    try {
      await navigator.clipboard.writeText(field.value);
      $("copy-url").textContent = "Copied";
    } catch {
      $("copy-url").textContent = "Press Ctrl+C";
    }
    setTimeout(() => { $("copy-url").textContent = "Copy"; }, 2000);
  }

  drawProof(results) {
    $("proof-stories").textContent = results.stories.toLocaleString("en-US");
    $("readers-share").textContent = `${results.simulated_readers.right_percent}%`;
    this.published = results;
    drawLifts($("proof-chart"), results);
    $("proof-key").hidden = false;
    $("rerun").hidden = false;
  }

  /** Take the test again in this browser, with the bars moving as the panel picks. Part of a test proves little, so a stopped one gives way to the published result. */
  async rerun() {
    const button = $("rerun");
    const status = $("rerun-status");
    if (this.running) {
      this.running.abort();
      return;
    }
    this.running = new AbortController();
    const { signal } = this.running;
    const stopped = new Promise((_, stop) => { signal.addEventListener("abort", () => stop(signal.reason), { once: true }); });
    stopped.catch(() => {});
    button.textContent = "Stop";
    status.setAttribute("aria-live", "off"); // it changes 20 times a second
    try {
      status.textContent = "Fetching the test and the panel…";
      const [test, rate] = await Promise.race([stopped, Promise.all([
        fetch(new URL("../data/test.json", import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`test: HTTP ${r.status}`)))),
        warmUp((share) => { if (!signal.aborted) status.textContent = `Fetching the panel… ${Math.round(100 * share)}%`; }),
      ])]);
      const began = performance.now();
      const count = (n) => n.toLocaleString("en-US");
      const tally = await runTest(test, rate, {
        signal,
        step: (now, pick) => {
          drawLifts($("proof-chart"), now.results());
          status.textContent = `Story ${count(now.stories)} of ${count(test.stories.length)}. Picked “${pick}”`;
        },
      });
      const all = tally.stories === test.stories.length;
      drawLifts($("proof-chart"), all ? tally.results() : this.published);
      status.setAttribute("aria-live", "polite");
      const same = Math.abs(tally.results().panel - this.published.panel) < 0.005;
      status.textContent = all
        ? `Done. Your browser just judged ${count(test.stories.flatMap((s) => s.headlines).length)} headlines in ${Math.round((performance.now() - began) / 1000)} seconds. The panel ${same ? "did exactly as well as we say" : "came out a little different from our own run"}.`
        : `Stopped after ${count(tally.stories)} stories. The bars show the full test again.`;
    } catch (error) {
      if (!signal.aborted) console.error("The test could not run", error);
      drawLifts($("proof-chart"), this.published);
      status.setAttribute("aria-live", "polite");
      status.textContent = signal.aborted ? "Stopped before the first story." : "The test could not load. Check your connection and try again.";
    } finally {
      this.running = null;
      button.textContent = "Run the test in your browser";
    }
  }

  async start() {
    $("yours-form").addEventListener("submit", (event) => this.submit(event));
    $("copy-url").addEventListener("click", () => this.copyUrl());
    $("rerun").addEventListener("click", () => this.rerun());
    const read = async (name) => {
      const response = await fetch(new URL(`../data/${name}.json`, import.meta.url));
      if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
      return response.json();
    };
    const [rounds, results] = await Promise.allSettled([read("rounds"), read("results")]);
    if (results.status === "fulfilled") this.drawProof(results.value);
    if (rounds.status === "fulfilled") {
      await document.fonts?.ready;
      new Game(rounds.value).next();
    } else {
      $("round-status").textContent = "The game could not load. You can still test your own headlines below.";
    }
  }
}

export const App = { page: new Page() };
if (typeof window !== "undefined") App.page.start();
