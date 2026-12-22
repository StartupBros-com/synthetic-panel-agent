// The second opinion as the page and the bridge both run it: check the request, load the
// reader model once from this origin, score, answer. It keeps nothing and calls no server.
import { loadJudge } from "./reader-judge.mjs";
import { check, decide } from "./second-opinion.mjs";

const SITE = new URL("../", import.meta.url);
let loading = null;
let tries = 0;
const listeners = new Set();

/** Load the reader model once. `progress` gets a share from 0 to 1 while files download. */
export async function warmUp(progress) {
  if (progress) listeners.add(progress);
  loading ??= start();
  try {
    return await loading;
  } catch (error) {
    // The next call tries again instead of keeping a failed download.
    loading = null;
    throw error;
  } finally {
    listeners.delete(progress);
  }
}

async function start() {
  // A browser may remember a script that failed to load. A new address makes it ask again.
  const again = tries ? `?try=${tries}` : "";
  tries += 1;
  const lib = await import(`../vendor/transformers/transformers.min.js${again}`);
  return loadJudge(lib, {
    // A path, not a URL: transformers.js treats an http(s) localModelPath as remote and,
    // with remote models off, refuses it. The path keeps the model on this origin.
    localModelPath: new URL("models/", SITE).pathname,
    wasmPaths: {
      mjs: new URL("vendor/onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs", SITE).href,
      wasm: new URL("vendor/onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm", SITE).href,
    },
    progress: (share) => { for (const tell of listeners) tell(share); },
  });
}

/** Answer one request, in the shape second-opinion.mjs describes. */
export async function secondOpinion(args, { progress } = {}) {
  const request = check(args);
  if (!request.ok) return request;
  const rate = await warmUp(progress);
  return decide(request.headlines, request.pick, await rate(request.headlines));
}
