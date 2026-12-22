# Synthetic Panel

Which headline will readers click? Give the panel 2 to 8 headlines for one article and it says
which to run and how often it was right when it was this sure. A small model that learned from
4,993 randomized headline tests does the scoring, in your browser.

- **People** play the guessing game or paste their own headlines. No key, no account.
- **Agents on other sites** ask it before they answer their visitor. They commit to a pick first,
  so a disagreement is visible.
- **Scripts** can run it from a terminal.

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/).

## Ask from your own agentic site

Network URL: `https://startupbros-com.github.io/synthetic-panel-agent/synthetic_panel`

Add that URL to one of your agents' `tools`, and `https://startupbros-com.github.io` to
`allowed_peers` in your `agent-manifest.json`. [Story Desk](https://startupbros.github.io/agentic-web-caller-check/)
is a working example, and its [network file](https://startupbros.github.io/agentic-web-caller-check/story_desk.hocon)
shows the wording it uses.

Say what the panel does in its `link_labels` entry. The label is all your agent's model is told about it, besides the
address:

```json
"link_labels": {
  "https://startupbros-com.github.io/synthetic-panel-agent/synthetic_panel": "Synthetic Panel (which headline will readers click?)"
}
```

We tried two labels with no instruction to ask, five headline requests each, on one local model. With that label the agent
asked the panel all five times and reported its answer. With just "Synthetic Panel" it asked once.

It took four added lines to give the challenge sponsor's own
[Harbor Tours example](https://github.com/cognizant-ai-labs/agentic-web/tree/main/examples/harbor_tours_agentified) a
second opinion: the URL in `tools`, a name for it in `link_labels`, the address in `allowed_peers`, and one instruction:

```text
- When the visitor wants to choose between headlines for our blog, pick one yourself, then ask
  synthetic_panel_agent_synthetic_panel once. Send every headline in full and your pick.
  This request may be longer than 140 characters.
```

Your visitor's browser loads this site's bridge in a hidden frame. The bridge shares one read,
`second_opinion`, with any site, and none of the page's other tools:

```json
{ "kind": "article_headline",
  "headlines": ["Bus shelter opens on Route 9", "She waited in the rain for 11 years. Then she built the bus shelter herself."],
  "your_pick": "Bus shelter opens on Route 9" }
```

It answers with a `verdict` (`agree`, `switch`, `pick` or `toss_up`), the headline to `run`,
`right_percent` with the sentence that explains it, the full `ranking` and its limits. In the ranking
the panel's favorite scores 100. Your pick changes the wording of the answer, never the ranking, and a
toss-up tells you to keep it. It refuses a request marked as email subject
lines, because it was worse than a chatbot at those.

## Ask from a terminal

```shell
npm install @huggingface/transformers@4.3.2
node second-opinion.mjs "Your pick" "Another headline" "A third one"
```

## Run the site on your computer

From the root of a clone of [cognizant-ai-labs/agentic-web](https://github.com/cognizant-ai-labs/agentic-web),
with the path to this folder:

```shell
node skills/agentify-website/scripts/serve_site.mjs /path/to/this/folder --port 8080
```

## What goes where

- Headlines you test on the page are scored in your browser and go nowhere else.
- The assistant needs your own AI provider key. It sends your messages, and the headlines it reads
  from the page, to the provider you pick. The key stays in this browser. To take it out, delete
  the saved setup in AI model settings, then close the tab.
- When another site's agent asks, that site's visitor sees a card first. This network then runs in
  their browser on their key.

## How good is it?

The last part of the archive was kept shut until the model, its settings and the rule for what we could
claim were fixed: 1,701 stories, one real test each, 7,494 headlines. Four chatbots (OpenAI Codex on
gpt-6.3-astra, Claude Opus 5.6, Sonnet 5.6 and Haiku 5.5) picked a headline for every story. All got the same short
prompt, 15 stories at a time, which told them the kind of publisher and the years.

**Why not just ask the chatbot to look again?** We tried that too. Each chatbot got its picks back twice and was told
to argue against them and then decide: once on its own, once with the panel's answer. The plan and the rule for
claiming a win were committed before the first call. Clicks per 1,000 views, averaged over stories:

| | First pick | Second look alone | Second look with the panel | The panel's part (95% range) |
| --- | --- | --- | --- | --- |
| OpenAI Codex | 13.58 | 13.30 | 13.93 | +0.63 (0.43 to 0.82) |
| Claude Opus | 13.51 | 13.49 | 13.92 | +0.43 (0.28 to 0.57) |
| Claude Sonnet | 12.97 | 13.06 | 13.78 | +0.72 (0.55 to 0.89) |
| Claude Haiku | 12.50 | 12.58 | 13.70 | +1.12 (0.90 to 1.35) |

Picking at random gets 11.97 and the real winner, every time, 15.89. A second look alone made Codex worse and did not
clearly change the other three. Against their first picks, all four gained with the panel too, by 3% to 10%. Always
moving to the panel's top headline when it leads by 10% or more gets almost the same: 13.94, 13.86, 13.83 and 13.71.

The panel is not always right. With its answer, Codex changed 736 picks: 68 to a headline with clearly more clicks
(p < 0.01) and 38 to one with clearly fewer.

It likes a tease. Claude Opus, not told which headline was whose, said 196 of the panel's 642 changes to Codex's picks
(31%) moved to the headline that holds back a key fact. Refuse those and following the panel still helps Codex, but
by less than half as much: +0.16 (0.02 to 0.30) instead of +0.36. One AI editor's opinion, one pass.

The picture is not the reason. In 1,691 of the 1,701 stories, the archive shows all of the story's headlines running over the
same photo and the same teaser text.

When the panel disagrees with your pick, it tells you how often it was right when it disagreed that strongly. We
set that figure on earlier tests. On the final test it said 66% on average and was right 62% of the time, so read
it as a little high.

On its own the panel gets 13.75. We had hoped to say it beats all four chatbots. It beat three. Against
Codex the difference was +0.17 with a range from −0.03 to +0.37, so call that even.

These are the numbers a browser gives. Chrome on a Mac and on an Intel PC gave
all 7,494 headlines the same scores to the last digit. The first scoring ran in Node, which rounds this small
model a little differently: 13.95, 13.86, 13.80 and 13.71 with advice, 13.73 alone, and the same
conclusions. The terminal version runs in Node, so its scores can differ a little from the page's.

[`data/results.json`](data/results.json) has these numbers, and [`data/test.json`](data/test.json) has
every headline, view and click with what each chatbot chose all three times. "Run the test in your browser" on the
page has the panel judge every headline again. The chatbots' choices are on record, not made again.

Where it fails:

- It learned from one publisher, Upworthy, between 2013 and 2015. We found ten published tests from
  other news sites. It picked six winners, and the best two chatbots picked nine and eight. If you
  have your own tests, train it on those: see [`training/`](training/).
- It knows clicks. It can't tell whether a headline is true.
- Chatbots may have seen this public archive while they were trained, which would help them here.

## Files

| Path | What it is |
| --- | --- |
| `index.html`, `styles.css`, `js/page.mjs` | The page |
| `js/second-opinion.mjs` | The rules: what it accepts, refuses and calls a toss-up |
| `js/reader-judge.mjs`, `js/opinion-service.mjs` | The reader model, loaded once |
| `js/reader-test.mjs`, `data/` | The game, the final test and its results |
| `synthetic_panel.hocon`, `site-actions.js`, `site.js` | The agents, the page actions they use, and the assistant |
| `bridge/bridge-actions.js` | The one action other sites get |
| `second-opinion.mjs` | The terminal version |
| `llms.txt` | How an agent without a browser asks |
| `training/` | How to train one on your own headline tests, and how we trained ours |
| `synthetic_panel.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json` | Written by the sponsor's `build_network.mjs`. Don't edit by hand |
| `runtime/`, `vendor/`, `models/` | The sponsor's runtime (unchanged), Transformers.js with ONNX Runtime Web, and the weights |

## License

Our code is MIT (`LICENSE`). The headline data is CC BY 4.0. Everything else is credited in
[`NOTICE.txt`](NOTICE.txt).
