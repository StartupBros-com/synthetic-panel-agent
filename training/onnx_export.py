"""Export the tuned judge for the browser: headline tokens in, one appeal score out. fp32 and int8.

python onnx_export.py SAVED_DIR OUT_DIR BUILT      (needs torch, transformers, onnx, onnxruntime)

Checks every development headline: exported scores against torch, and accuracy on clear pairs.
"""

import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoModel, AutoTokenizer

saved, out, built = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
(out / "onnx").mkdir(parents=True, exist_ok=True)


class Judge(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.body = AutoModel.from_pretrained(saved, attn_implementation="eager")
        self.head = torch.nn.Linear(self.body.config.hidden_size, 1)
        self.head.load_state_dict(torch.load(saved / "head.pt", map_location="cpu"))

    def forward(self, input_ids, attention_mask, token_type_ids):
        h = self.body(input_ids=input_ids, attention_mask=attention_mask, token_type_ids=token_type_ids).last_hidden_state
        m = attention_mask[..., None].to(h.dtype)
        v = (h * m).sum(1) / m.sum(1)
        v = v / v.norm(dim=-1, keepdim=True).clamp(min=1e-12)
        return self.head(v * 20).squeeze(-1), v


tok = AutoTokenizer.from_pretrained(saved)
model = Judge().eval()
names = ["input_ids", "attention_mask", "token_type_ids"]
probe = tok(["one two three", "a longer headline for the second row"], padding=True, return_tensors="pt")
axes = {n: {0: "batch", 1: "tokens"} for n in names} | {"score": {0: "batch"}, "vector": {0: "batch"}}
fp32, int8 = out / "onnx/model.onnx", out / "onnx/model_quantized.onnx"
torch.onnx.export(model, tuple(probe[n] for n in names), str(fp32), input_names=names, output_names=["score", "vector"], dynamic_axes=axes, opset_version=17, dynamo=False)
quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QUInt8, per_channel=False)
tok.save_pretrained(out)
(out / "config.json").write_text((saved / "config.json").read_text())

pairs = [p for p in map(json.loads, (built / "dev.pairs.jsonl").read_text().splitlines()) if p["p"] < 0.01]
texts = sorted({p[k] for p in pairs for k in "ab"})
got = {}
with torch.no_grad():
    for name, run in (("torch", None), ("fp32", ort.InferenceSession(str(fp32))), ("int8", ort.InferenceSession(str(int8)))):
        made = []
        for k in range(0, len(texts), 64):
            t = tok(texts[k : k + 64], padding=True, truncation=True, max_length=64, return_tensors="pt")
            made.append(model(*(t[n] for n in names))[0].numpy() if run is None else run.run(["score"], {n: t[n].numpy() for n in names})[0])
        got[name] = dict(zip(texts, np.concatenate(made), strict=True))
        good = np.mean([(got[name][p["a"]] > got[name][p["b"]]) == (p["ca"] / p["na"] > p["cb"] / p["nb"]) for p in pairs])
        gap = max(abs(got[name][t] - got["torch"][t]) for t in texts)
        print(name, "clear dev pairs", len(pairs), "accuracy", round(float(good), 4), "largest score change", round(float(gap), 4))
for f in (fp32, int8):
    print(f.name, round(f.stat().st_size / 1e6, 1), "MB")
