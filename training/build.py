"""Build headline comparisons from the Upworthy Research Archive (CC BY 4.0).

python3 -I build.py DATA_DIR OUT_DIR          -> train/dev only; holdout clicks are not used
python3 -I build.py DATA_DIR OUT_DIR --final  -> also writes the holdout, for one final scoring

Rules, fixed before any model was scored:
- Drop a whole test if any row was created 2013-06-25..2014-01-10 (Author Correction, 2024).
- Compare only rows of one test that share the same image AND excerpt, so only the headline differs.
- Same headline twice in such a group: add impressions and clicks.
- Every arm needs 1000+ impressions; a test with unequal traffic (chi-square p < 0.001) is dropped.
- "Clear" pair: two-sided pooled z test p < 0.01. Every headline pair is kept with its p.
- Stories were retested. Any train/dev test that shares an image or a normalized headline with a
  holdout test (transitively) is purged; train/dev are split by those same story groups.
"""

import csv
import hashlib
import html
import json
import math
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

csv.field_size_limit(10**9)
LOW, HIGH = "2013-06-25", "2014-01-10"


def norm(text):
    text = unicodedata.normalize("NFKC", html.unescape(re.sub(r"<[^>]+>", "", text)))
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def clean(text):
    text = html.unescape(re.sub(r"<[^>]+>", "", text))
    return re.sub(r"\s+", " ", text).strip()


def pvalue(c1, n1, c2, n2):
    pool = (c1 + c2) / (n1 + n2)
    se = math.sqrt(pool * (1 - pool) * (1 / n1 + 1 / n2))
    return 1.0 if se == 0 else math.erfc(abs(c1 / n1 - c2 / n2) / se / math.sqrt(2))


def srm(counts):
    """Upper-tail chi-square p for equal traffic (Wilson-Hilferty)."""
    mean = sum(counts) / len(counts)
    chi, k = sum((c - mean) ** 2 / mean for c in counts), len(counts) - 1
    if k == 0:
        return 1.0
    z = ((chi / k) ** (1 / 3) - (1 - 2 / (9 * k))) / math.sqrt(2 / (9 * k))
    return math.erfc(z / math.sqrt(2)) / 2


def load(path):
    tests = defaultdict(list)
    with open(path, encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            tests[row["clickability_test_id"]].append(row)
    return tests


class Union:
    def __init__(self):
        self.parent = {}

    def find(self, x):
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def join(self, a, b):
        self.parent[self.find(a)] = self.find(b)


def groups(tests, tally):
    for tid, rows in sorted(tests.items()):
        tally["tests"] += 1
        if any(LOW <= r["created_at"][:10] <= HIGH for r in rows):
            tally["dropped: allocation-risk window"] += 1
            continue
        if srm([int(r["impressions"]) for r in rows]) < 0.001:
            tally["dropped: unequal traffic"] += 1
            continue
        cells = defaultdict(dict)
        for r in rows:
            cell = cells[(r["eyecatcher_id"], clean(r["excerpt"]))]
            arm = cell.setdefault(norm(r["headline"]), [clean(r["headline"]), 0, 0])
            arm[1] += int(r["impressions"])
            arm[2] += int(r["clicks"])
        kept = 0
        for index, (_, arms) in enumerate(sorted(cells.items())):
            arms = [a for key, a in arms.items() if key and a[1] >= 1000]
            if len(arms) < 2:
                continue
            kept += 1
            # A hash fixes the display order, so it carries no outcome.
            arms.sort(key=lambda a: hashlib.sha256((tid + a[0]).encode()).hexdigest())
            yield {
                "id": f"{tid}-{index}",
                "test": tid,
                "date": min(r["created_at"] for r in rows)[:10],
                "arms": [{"text": t, "n": n, "clicks": c} for t, n, c in arms],
            }
        tally["kept" if kept else "dropped: no two headlines on one image and excerpt"] += 1


def pairs(group):
    for i, a in enumerate(group["arms"]):
        for b in group["arms"][i + 1 :]:
            yield {
                "group": group["id"],
                "story": group["story"],
                "date": group["date"],
                "a": a["text"],
                "b": b["text"],
                "ca": a["clicks"],
                "na": a["n"],
                "cb": b["clicks"],
                "nb": b["n"],
                "p": pvalue(a["clicks"], a["n"], b["clicks"], b["n"]),
            }


def main(data, out, final=False):
    data, out = Path(data), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    sources = {}
    for name in ("exploratory", "confirmatory", "holdout"):
        found = sorted(data.glob(f"*{name}*.csv"))
        if len(found) != 1:
            raise SystemExit(f"{data} should hold one CSV file with {name} in its name, and has {len(found)}")
        sources[name] = load(found[0])
    links = Union()
    for tests in sources.values():
        for tid, rows in tests.items():
            for r in rows:
                links.join("t:" + tid, "h:" + norm(r["headline"]))
                if r["eyecatcher_id"]:
                    links.join("t:" + tid, "e:" + r["eyecatcher_id"])
    held = {links.find("t:" + tid) for tid in sources["holdout"]}
    report, buckets = {}, {"train": [], "dev": []}
    for name in ("exploratory", "confirmatory"):
        tally = defaultdict(int)
        for g in groups(sources[name], tally):
            story = links.find("t:" + g["test"])
            if story in held:
                tally["purged groups: story also in holdout"] += 1
                continue
            g["story"] = hashlib.sha256(story.encode()).hexdigest()[:12]
            buckets["dev" if int(g["story"], 16) % 10 == 0 else "train"].append(g)
        report[name] = dict(tally)
    if final:
        tally, buckets["holdout"] = defaultdict(int), []
        for g in groups(sources["holdout"], tally):
            g["story"] = hashlib.sha256(links.find("t:" + g["test"]).encode()).hexdigest()[:12]
            buckets["holdout"].append(g)
        report["holdout"] = dict(tally)
    for name, rows in buckets.items():
        made = [p for g in rows for p in pairs(g)]
        for kind, items in (("groups", rows), ("pairs", made)):
            text = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in items)
            (out / f"{name}.{kind}.jsonl").write_text(text, encoding="utf-8")
        clear = [p for p in made if p["p"] < 0.01]
        report[name + " set"] = {
            "groups": len(rows),
            "stories": len({r["story"] for r in rows}),
            "headlines": sum(len(r["arms"]) for r in rows),
            "impressions": sum(a["n"] for r in rows for a in r["arms"]),
            "clicks": sum(a["clicks"] for r in rows for a in r["arms"]),
            "pairs": len(made),
            "clear pairs": len(clear),
            "groups with a clear pair": len({p["group"] for p in clear}),
        }
    (out / "report.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], "--final" in sys.argv[3:])
