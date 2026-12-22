// Changed by StartupBros from the starter template in cognizant-ai-labs/agentic-web (Apache-2.0, runtime/LICENSE.txt).
// What the assistant on this page can do. agent-manifest.json loads this file and lists the
// names in actions.agentTools; each becomes the model tool website_<name>.
import { App } from "./js/page.mjs";
import { DESCRIPTION, inputSchema } from "./js/second-opinion.mjs";

export function registerActions(actions) {
  actions.register({
    name: "get_headlines",
    description: "Read the headlines the visitor typed in the form on this page. Call it when they say \"mine\", \"my headlines\" or \"the ones on the page\".",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: () => App.page.headlines(),
  });
  actions.register({
    name: "second_opinion",
    description: DESCRIPTION,
    // A write because it replaces the answer shown on the page.
    effect: "write",
    timeoutMs: 85000,
    inputSchema,
    execute: (args) => App.page.opinion(args),
  });
}
