#!/usr/bin/env node
// The panel from a terminal, with the same model and the same rule as the website.
//   npm install @huggingface/transformers@4.3.2
//   node second-opinion.mjs "Your pick" "Another headline" ["A third headline" ...]
// Prints the answer as JSON. For article headlines only: it was worse than a chatbot on email subject lines.
import { fileURLToPath } from "node:url";
import * as transformers from "@huggingface/transformers";
import { loadJudge } from "./js/reader-judge.mjs";
import { check, decide } from "./js/second-opinion.mjs";

const headlines = process.argv.slice(2);
const request = check({ kind: "article_headline", headlines, your_pick: headlines[0] });
if (!request.ok) {
  console.error(request.reason);
  process.exit(1);
}
const rate = await loadJudge(transformers, { localModelPath: fileURLToPath(new URL("./models/", import.meta.url)) });
console.log(JSON.stringify(decide(request.headlines, request.pick, await rate(request.headlines)), null, 2));
