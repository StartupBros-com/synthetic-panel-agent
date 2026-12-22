# Train a judge on your own readers

The panel learned from one publisher's readers. If you have headline tests of your own, these are the
scripts that made it, and they work on yours. The site never loads them.

Put your tests in a spreadsheet, one row per headline shown, and save it as `tests.csv`:

```csv
test,headline,views,clicks
bus-1,Bus shelter opens on Route 9,4120,61
bus-1,She waited in the rain for 11 years. Then she built the bus shelter herself.,4087,118
```

Then, from this folder. Step 2 needs a GPU or Apple silicon to be quick:

```shell
# 1. Sort the tests. About one in ten is set aside, and training never sees it
python3 own.py tests.csv BUILT/

# 2. Fine-tune e5-small-v2 on your click rates
uv run --with torch --with transformers --with scikit-learn python tune.py BUILT/ TUNED/ intfloat/e5-small-v2 --epochs 2 --save TUNED/saved

# 3. Make the small file for the browser, and check it on the tests set aside
uv run --with torch --with transformers --with onnx --with onnxruntime python onnx_export.py TUNED/saved MODEL/ BUILT/
```

Step 3 prints how often each file picks the clear winner among the tests set aside. A coin gets 0.5. To use
the model, copy `config.json`, `tokenizer.json`, `tokenizer_config.json` and `onnx/model_quantized.onnx` from
`MODEL/` over the ones in `../models/reader-judge/`.

## How many tests is enough?

About 1,600, going by ours. We trained on part of our tests, five times at each size with a different draw. Then each
model picked a headline for the 1,701 stories of the final test. The sizes count sets of headlines compared under one
picture. Most tests hold one set, so our 4,993 tests make 5,201:

| Trained on | Clicks per 1,000 views |
| --- | --- |
| 200 comparisons | 13.27 |
| 400 | 13.36 |
| 800 | 13.52 |
| 1,600 | 13.62 |
| 3,200 | 13.71 |
| 5,201, the one on this site | 13.75 |
| *Claude Opus, no training* | *13.51* |
| *OpenAI Codex, no training* | *13.58* |

At 800 it only draws level. 1,600 is the first size ahead of both, and even that lead is too small to be sure of.

**Can't you paste your tests into the chatbot instead?** We tried that with 200 of them. It made no clear difference to
either chatbot (Codex 13.52, Opus 13.47). What did help was asking both. Letting a panel trained on the same 200
overrule the chatbot when it was sure added 0.15 for Codex and 0.22 for Opus. That is one draw of 200, worked out on paper.

All of this is one publisher's readers. Yours may need more tests or fewer.

The percentages in the panel's answers come from our tests. For yours, refit `WEIGHT`, `STEEP` and `AGAINST` in
`../js/second-opinion.mjs`, or leave them out of your answers.

## Repeat our training

Get the three CSV files of the [Upworthy Research Archive](https://osf.io/jd64p/) (CC BY 4.0) into one
folder. Use this in place of step 1:

```shell
python3 build.py DATA/ BUILT/
```

It keeps only tests where nothing but the headline differs, and splits them by story so no story is on both
sides. It reads the archive's holdout file only for headlines and pictures, to keep those
stories out of training. It uses none of the holdout's clicks unless you add `--final`. Fix your settings before you do.
