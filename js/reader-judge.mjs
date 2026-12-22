// The reader judge: a small model trained on real randomized headline tests. It gives each
// headline one appeal score; only the difference between two scores means anything.
// The caller passes the transformers.js module, so Node tests and the browser run the same code.

export const JUDGE_ID = "reader-judge";
const MAX_TOKENS = 64;

/**
 * Fetch, telling `progress` how much of the model file has arrived. The library's own
 * progress_callback downloads a same-origin model once to learn its size, then again to use it.
 */
async function counted(url, init, progress) {
  const response = await fetch(url, init);
  const total = Number(response.headers.get("content-length"));
  if (!String(url).endsWith(".onnx") || !response.body || !total) return response;
  let loaded = 0;
  const count = new TransformStream({
    transform(chunk, out) {
      loaded += chunk.byteLength;
      progress(Math.min(1, loaded / total));
      out.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(count), response);
}

/**
 * Load the judge and return rate(texts) -> Promise<number[]>, one score per headline.
 *
 * :param lib: The transformers.js module.
 * :param options.localModelPath: Folder (path ending in "/") that holds JUDGE_ID.
 * :param options.wasmPaths: Browser only: this site's own onnxruntime-web files.
 * :param options.progress: Optional. Gets the share of the model file downloaded so far, 0 to 1.
 */
export async function loadJudge(lib, { localModelPath, wasmPaths, progress } = {}) {
  const { AutoTokenizer, AutoModel, Tensor, env } = lib;
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = localModelPath;
  if (wasmPaths && env.backends?.onnx?.wasm) env.backends.onnx.wasm.wasmPaths = wasmPaths;
  if (progress) env.fetch = (url, init) => counted(url, init, progress);
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(JUDGE_ID),
    AutoModel.from_pretrained(JUDGE_ID, { dtype: "q8" }),
  ]);

  // One headline per run: int8 ranges depend on the batch, so a headline scored next to a
  // longer one would get a slightly different score, and swapping A and B could change it.
  async function one(text) {
    let ids = Array.from(tokenizer(text, { add_special_tokens: true, padding: false, truncation: false, return_tensor: false }).input_ids, Number);
    if (ids.length > MAX_TOKENS) ids = [...ids.slice(0, MAX_TOKENS - 1), ids[ids.length - 1]];
    const dims = [1, ids.length];
    const out = await model({
      input_ids: new Tensor("int64", BigInt64Array.from(ids, BigInt), dims),
      attention_mask: new Tensor("int64", new BigInt64Array(ids.length).fill(1n), dims),
      token_type_ids: new Tensor("int64", new BigInt64Array(ids.length), dims),
    });
    const score = Number(out.score.data[0]);
    if (!Number.isFinite(score)) throw new Error("The judge returned no score.");
    return score;
  }

  return async (texts) => {
    const scores = [];
    for (const text of texts) scores.push(await one(text));
    return scores;
  };
}
