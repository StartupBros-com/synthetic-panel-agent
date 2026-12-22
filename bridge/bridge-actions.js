// Changed by StartupBros from the starter template in cognizant-ai-labs/agentic-web (Apache-2.0, runtime/LICENSE.txt).
// The one action this site shares with other agent sites. Their runtime loads it in a hidden
// frame on this origin, so the headlines are read here, in the visitor's own browser.
import { secondOpinion } from "../js/opinion-service.mjs";
import { DESCRIPTION, inputSchema } from "../js/second-opinion.mjs";

export function registerActions(actions) {
  actions.register({
    name: "second_opinion",
    description: DESCRIPTION,
    effect: "read",
    availability: "bridge",
    // It returns a function of its input and nothing about any visitor, so any site may ask.
    callerOrigins: ["*"],
    timeoutMs: 85000,
    inputSchema,
    execute: (args) => secondOpinion(args),
  });
}
