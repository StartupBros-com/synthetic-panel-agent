"""Fine-tune a small encoder on real click tests.

uv run --with torch --with transformers --with scikit-learn python tune.py BUILT OUT_DIR MODEL [--epochs 3] [--lr 5e-5] [--save DIR] [--fold K]

Loss: within one test, predict each headline's log click rate relative to the test's own mean, weighted by
how well the clicks pin it down. Out-of-fold scores cover every training pair, so they can be checked
without touching the development stories or the holdout. The final model is the one trained on all folds.
"""

import argparse
import json
import random
import time
from pathlib import Path

import numpy as np
import torch
from transformers import AutoModel, AutoTokenizer, get_linear_schedule_with_warmup

ap = argparse.ArgumentParser()
ap.add_argument("built")
ap.add_argument("out")
ap.add_argument("model")
ap.add_argument("--epochs", type=int, default=3)
ap.add_argument("--lr", type=float, default=5e-5)
ap.add_argument("--fold", type=int, default=-1, help="held-out story fold; -1 trains on everything and scores dev")
ap.add_argument("--pool", default="mean", choices=["mean", "cls"])
ap.add_argument("--seed", type=int, default=0)
ap.add_argument("--save")
ap.add_argument("--split", help="train on stories last tested before this date, score stories first tested on or after it")
o = ap.parse_args()
DEV = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"


def rows(name):
    return [json.loads(x) for x in (Path(o.built) / name).read_text(encoding="utf-8").splitlines()]


class Judge(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.tok = AutoTokenizer.from_pretrained(o.model)
        self.body = AutoModel.from_pretrained(o.model)
        self.drop = torch.nn.Dropout(0.1)
        self.head = torch.nn.Linear(self.body.config.hidden_size, 1)
        torch.nn.init.zeros_(self.head.weight)

    def forward(self, texts):
        t = self.tok(texts, padding=True, truncation=True, max_length=64, return_tensors="pt").to(DEV)
        h = self.body(**t).last_hidden_state
        if o.pool == "cls":
            v = h[:, 0]
        else:
            m = t["attention_mask"][..., None].to(h.dtype)
            v = (h * m).sum(1) / m.sum(1)
        return self.head(self.drop(torch.nn.functional.normalize(v, dim=-1)) * 20).squeeze(-1)


def loss_of(score, y, w, g, n):
    total = torch.zeros(n, device=DEV).index_add(0, g, w)
    ybar = torch.zeros(n, device=DEV).index_add(0, g, w * y) / total
    sbar = torch.zeros(n, device=DEV).index_add(0, g, w * score) / total
    return (w * ((score - sbar[g]) - (y - ybar[g])) ** 2).sum() / len(score)


def main():
    torch.manual_seed(o.seed)
    rng = random.Random(o.seed)
    train, dev = rows("train.groups.jsonl"), rows("dev.groups.jsonl")
    held = [g for g in train if int(g["story"], 16) % 5 == o.fold] if o.fold >= 0 else dev
    train = [g for g in train if int(g["story"], 16) % 5 != o.fold]
    if o.split:
        first, last = {}, {}
        for g in rows("train.groups.jsonl"):
            first[g["story"]] = min(first.get(g["story"], "9"), g["date"])
            last[g["story"]] = max(last.get(g["story"], "0"), g["date"])
        every = rows("train.groups.jsonl")
        train = [g for g in every if last[g["story"]] < o.split]
        held = [g for g in every if first[g["story"]] >= o.split]
        print("older tests", len(train), "newer tests", len(held), flush=True)
    model = Judge().to(DEV)
    head = list(model.head.parameters())
    opt = torch.optim.AdamW([{"params": model.body.parameters(), "lr": o.lr}, {"params": head, "lr": 1e-3}], weight_decay=0.01)
    size = 16
    steps = o.epochs * (len(train) // size + 1)
    plan = get_linear_schedule_with_warmup(opt, steps // 10, steps)
    start = time.time()
    for _ in range(o.epochs):
        rng.shuffle(train)
        model.train()
        for k in range(0, len(train), size):
            part = train[k : k + size]
            texts = [a["text"] for g in part for a in g["arms"]]
            y = torch.tensor([np.log((a["clicks"] + 0.5) / (a["n"] + 1)) for g in part for a in g["arms"]], dtype=torch.float32, device=DEV)
            # noise variance of a log rate is about 1/clicks; 0.02 is the spread no headline model can explain
            w = torch.tensor([1 / (1 / (a["clicks"] + 0.5) + 0.02) for g in part for a in g["arms"]], dtype=torch.float32, device=DEV) / 20
            idx = torch.tensor([n for n, g in enumerate(part) for _ in g["arms"]], device=DEV)
            loss = loss_of(model(texts), y, w, idx, len(part))
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            plan.step()
            opt.zero_grad()
    model.eval()
    texts = sorted({a["text"] for g in held for a in g["arms"]})
    with torch.no_grad():
        made = torch.cat([model(texts[k : k + 256]).float().cpu() for k in range(0, len(texts), 256)]).numpy()
    out = Path(o.out)
    out.mkdir(parents=True, exist_ok=True)
    label = f"{o.model.split('/')[-1]}.e{o.epochs}.lr{o.lr}.s{o.seed}.f{o.fold}"
    if o.split:
        label += ".before" + o.split
    score = {t: float(s) for t, s in zip(texts, made, strict=True)}
    (out / f"{label}.json").write_text(json.dumps(score, ensure_ascii=False), encoding="utf-8")
    pairs = [p for p in rows("train.pairs.jsonl" if o.fold >= 0 or o.split else "dev.pairs.jsonl") if p["p"] < 0.01 and p["a"] in score and p["b"] in score]
    good = [(score[p["a"]] > score[p["b"]]) == (p["ca"] / p["na"] > p["cb"] / p["nb"]) for p in pairs]
    print(label, DEV, "held pairs", len(good), "accuracy", round(float(np.mean(good)), 4), round(time.time() - start), "s", flush=True)
    if o.save:
        model.body.save_pretrained(o.save)
        model.tok.save_pretrained(o.save)
        torch.save(model.head.state_dict(), Path(o.save) / "head.pt")


main()
