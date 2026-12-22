"""Turn your own headline tests into the files tune.py and onnx_export.py read.

python3 own.py TESTS.csv BUILT/

TESTS.csv has one row per headline shown, with these columns: test, headline, views, clicks.
Rows with the same `test` ran at the same time on the same article, and readers saw one at random.
Tests that share a headline stay together. About one in ten goes to the development set, which training never sees.
"""

import csv
import hashlib
import json
import sys
from collections import defaultdict
from pathlib import Path

from build import Union, clean, norm, pairs


def main(source, out):
    arms, links, buckets = defaultdict(lambda: defaultdict(lambda: [0, 0])), Union(), {"train": [], "dev": []}
    with open(source, encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            text, views, clicks = clean(row["headline"]), int(row["views"]), int(row["clicks"])
            if not 0 <= clicks <= views:
                raise SystemExit(f"{clicks} clicks from {views} views in test {row['test']}: {text}")
            if not views:
                continue
            arm = arms[row["test"]][text]
            arm[0] += views
            arm[1] += clicks
            links.join("t:" + row["test"], "h:" + norm(text))
    for test, shown in arms.items():
        if len(shown) < 2:
            continue
        story = hashlib.sha256(links.find("t:" + test).encode()).hexdigest()[:12]
        group = {"id": test, "test": test, "date": "", "story": story}
        group["arms"] = [{"text": t, "n": n, "clicks": c} for t, (n, c) in shown.items()]
        buckets["dev" if int(story, 16) % 10 == 0 else "train"].append(group)
    if not all(buckets.values()):
        raise SystemExit(f"Only {sum(map(len, buckets.values()))} tests with two or more headlines. That is too few to set some aside.")
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    for name, groups in buckets.items():
        made = [p for g in groups for p in pairs(g)]
        for kind, items in (("groups", groups), ("pairs", made)):
            text = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in items)
            (out / f"{name}.{kind}.jsonl").write_text(text, encoding="utf-8")
        print(name, len(groups), "tests,", sum(p["p"] < 0.01 for p in made), "pairs with a clear winner")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
