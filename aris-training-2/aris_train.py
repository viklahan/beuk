"""Train Aris, Beuk's editor, on the labelling sheet.

    python aris_train.py check     read the sheet and list anything to fix
    python aris_train.py rehearse  prove the machine works, on made-up labels
    python aris_train.py train     train on the real labels, score, and shrink
    python aris_train.py try "Mara dropped the key."   ask the newest model

Training runs on this computer. The only download is the free base model.
Every run gets its own folder under runs/ and nothing is overwritten.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import re
import sys
import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

HERE = Path(__file__).resolve().parent
RUNS = HERE / "runs"
BASE = "answerdotai/ModernBERT-base"
REVISION = "8949b909ec900327062f0ebf497f51aef5e6f0c8"  # pinned, so every run starts from the same model

CHANGES = ["has", "puts down", "gives", "hurt", "healed", "sits", "stands",
           "lies down", "arrives", "leaves", "learns", "tells"]
WHENS = ["now", "earlier", "only said"]
KINDS = ["dialogue", "action", "thought", "backstory", "summary", "description", "other"]
WEATHER = ["no", "yes"]
VERDICTS = ["cut", "keep", "not one"]
PARTS = ["who", "what", "to"]
# Fewer rows than this and a score says nothing, so the skill is left out.
MIN_ROWS = 100
MAX_TOKENS = 512
CUT_PRECISION = 0.70
CREDIT = ("Training text includes LitBank (github.com/dbamman/litbank), CC BY 4.0. "
          "Base model: ModernBERT-base by Answer.AI and LightOn, Apache 2.0.")


# ---------------------------------------------------------------- the sheet

@dataclass
class Event:
    change: str
    when: str | None
    spans: dict[str, tuple[int, int]]


@dataclass
class Row:
    id: str
    book: str
    text: str
    before: str = ""
    word: str = ""
    kind: str | None = None
    weather: str | None = None
    verdict: str | None = None
    changes: list[str] | None = None
    events: list[Event] = field(default_factory=list)


@dataclass
class Sheet:
    change: list[Row]
    passage: list[Row]
    filter: list[Row]
    blank: Counter
    unsure: Counter
    problems: list[str]
    notes: list[str]
    agreement: dict[str, tuple[int, int]]
    sha256: str


def clean(value) -> str:
    return "" if value is None else str(value).strip()


def find_span(phrase: str, sentence: str) -> tuple[int, int] | None:
    """Where the words typed in the sheet sit in the sentence."""
    if not phrase:
        return None
    m = re.search(r"(?<!\w)" + re.escape(phrase) + r"(?!\w)", sentence, re.I)
    return m.span() if m else None


def find_sheet() -> Path:
    """The one labelling sheet in this folder, whatever the browser named the download."""
    found = [p for p in HERE.glob("*labelling sheet*.xlsx") if not p.name.startswith("~$")]
    if len(found) == 1:
        return found[0]
    if not found:
        sys.exit(f"Save your labelling sheet into {HERE} and run this again.")
    sys.exit("More than one labelling sheet is here: " + ", ".join(sorted(p.name for p in found))
             + ". Leave only the one to use.")


def read_sheet(path: Path) -> Sheet:
    from openpyxl import load_workbook
    if not path.exists():
        sys.exit(f"I can't find the sheet at {path}. Put it beside this script or pass --sheet.")
    try:
        data = path.read_bytes()
    except PermissionError:
        sys.exit("The sheet is locked. Close it in Excel and run this again.")
    book = load_workbook(path, data_only=True, read_only=True)
    need = ["What changed", "Passages", "Filter words", "Second reader"]
    missing = [n for n in need if n not in book.sheetnames]
    if missing:
        sys.exit("The workbook has no sheet named: " + ", ".join(missing))
    out = Sheet([], [], [], Counter(), Counter(), [], [], {}, hashlib.sha256(data).hexdigest())
    first: dict[str, str] = {}

    def rows(name: str, width: int):
        for r in book[name].iter_rows(min_row=2, max_col=width, values_only=True):
            r = [clean(v) for v in list(r) + [None] * (width - len(r))]
            if r[0]:
                yield r

    def allowed(value: str, options: list[str], where: str) -> bool:
        if value in options:
            return True
        out.problems.append(f'{where}: "{value}" is not on the list')
        return False

    for r in rows("What changed", 13):
        rid, title, before, text = r[:4]
        pairs = [r[4:8], r[8:12]]
        first[rid] = pairs[0][1]
        labels = [p[1] for p in pairs if p[1]]
        if not labels:
            out.blank["change"] += 1
            if any(any(p) for p in pairs):
                out.problems.append(f"{rid}: details are filled in but Change is empty")
            continue
        if "unsure" in labels:
            out.unsure["change"] += 1
            continue
        if not pairs[0][1]:
            out.problems.append(f"{rid}: the second change is filled in but the first is empty")
            continue
        if not all(allowed(v, CHANGES + ["none"], rid) for v in labels):
            continue
        if "none" in labels and len(labels) > 1:
            out.problems.append(f'{rid}: "none" sits beside another change')
            continue
        row = Row(rid, title, text, before, changes=[v for v in labels if v != "none"])
        for who, change, what, when in pairs:
            if change in ("", "none"):
                continue
            if when and not allowed(when, WHENS, rid):
                when = ""
            if not when:
                out.problems.append(f"{rid}: When is empty for \"{change}\"")
            what, _, to = (s.strip() for s in re.sub(r"->|=>|→", "→", what).partition("→"))
            spans = {}
            for part, phrase in zip(PARTS, (who, what, to)):
                span = find_span(phrase, text)
                if span:
                    spans[part] = span
                elif phrase:
                    out.notes.append(f'{rid}: "{phrase}" is not in the sentence word for word, so its place can\'t be learned')
            row.events.append(Event(change, when or None, spans))
        out.change.append(row)

    for r in rows("Passages", 6):
        rid, title, text, kind, weather = r[:5]
        first[rid] = kind
        if not kind:
            out.blank["passage"] += 1
            continue
        if kind == "unsure":
            out.unsure["passage"] += 1
            continue
        if not allowed(kind, KINDS, rid):
            continue
        if weather and not allowed(weather, WEATHER, rid):
            weather = ""
        out.passage.append(Row(rid, title, text, kind=kind, weather=weather or None))

    for r in rows("Filter words", 7):
        rid, title, before, text, word, verdict = r[:6]
        first[rid] = verdict
        if not verdict:
            out.blank["filter"] += 1
            continue
        if verdict == "unsure":
            out.unsure["filter"] += 1
            continue
        if allowed(verdict, VERDICTS, rid):
            out.filter.append(Row(rid, title, text, before, word, verdict=verdict))

    same = {"C": "change", "P": "passage", "F": "filter"}
    for r in rows("Second reader", 4):
        rid, label = r[0], r[3]
        if label and first.get(rid) and rid[0] in same:
            hit, seen = out.agreement.get(same[rid[0]], (0, 0))
            out.agreement[same[rid[0]]] = (hit + (label == first[rid]), seen + 1)
    book.close()
    return out


def describe(sheet: Sheet) -> list[str]:
    lines = []
    names = {"change": "What changed", "passage": "Passages", "filter": "Filter words"}
    for key, name in names.items():
        rows = getattr(sheet, key)
        lines.append(f"{name}: {len(rows)} labelled, {sheet.unsure[key]} unsure, {sheet.blank[key]} blank")
        if key == "change":
            counts = Counter(c for r in rows for c in (r.changes or ["none"]))
        else:
            counts = Counter(r.kind if key == "passage" else r.verdict for r in rows)
        if counts:
            lines.append("  " + ", ".join(f"{k} {v}" for k, v in counts.most_common()))
        if key in sheet.agreement:
            hit, seen = sheet.agreement[key]
            low = "  <- under 80%: fix the rule before training" if hit / seen < 0.8 else ""
            lines.append(f"  the two readers agree on {hit} of {seen} ({hit / seen:.0%}){low}")
        elif rows:
            lines.append("  no second reader yet, so nobody knows if the rule is clear")
    return lines


# ---------------------------------------------------------------- the model

def mark_word(text: str, word: str) -> str:
    """Point at the word being judged: the first one outside quotation marks."""
    bare = re.sub(r'“[^”]*”|"[^"]*"', lambda m: "\0" * len(m[0]), text)
    m = find_span(word, bare) or find_span(word, text)
    return text if not m else f"{text[:m[0]]}<<{text[m[0]:m[1]]}>>{text[m[1]:]}"


def heads() -> dict[str, int]:
    out = {"change": len(CHANGES), "kind": len(KINDS), "weather": 2,
           "verdict": len(VERDICTS), "when": len(WHENS)}
    return out


def revision_of(base: str) -> str | None:
    return REVISION if base == BASE else None


def build(base: str, seed: int):
    import torch
    from torch import nn
    from transformers import AutoModel

    class Aris(nn.Module):
        """One reader shared by every skill, with a small answer layer for each."""

        def __init__(self):
            super().__init__()
            self.encoder = AutoModel.from_pretrained(base, revision=revision_of(base), attn_implementation="sdpa", dtype=torch.float32)
            size = self.encoder.config.hidden_size
            self.drop = nn.Dropout(0.1)
            self.answers = nn.ModuleDict({k: nn.Linear(size, n) for k, n in heads().items()})
            self.spans = nn.Linear(size, 2 * len(PARTS))

        def forward(self, input_ids, attention_mask, focus):
            hidden = self.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
            weight = focus.unsqueeze(-1).to(hidden.dtype)
            pooled = self.drop((hidden * weight).sum(1) / weight.sum(1).clamp(min=1))
            spans = self.spans(self.drop(hidden)).float()
            spans = spans.masked_fill(focus.unsqueeze(-1) == 0, -1e4)
            return tuple(self.answers[k](pooled).float() for k in heads()) + (spans,)

    torch.manual_seed(seed)
    return Aris()


@dataclass
class Item:
    task: str                      # change | event | passage | filter
    row: Row
    left: str | None
    text: str
    target: dict


def items_for(rows: dict[str, list[Row]]) -> list[Item]:
    out = []
    for r in rows.get("change", []):
        out.append(Item("change", r, r.before or None, r.text, {"change": r.changes}))
        by_change: dict[str, list[Event]] = {}
        for e in r.events:
            by_change.setdefault(e.change, []).append(e)
        for change, events in by_change.items():
            out.append(Item("event", r, change, r.text, {"events": events}))
    for r in rows.get("passage", []):
        out.append(Item("passage", r, None, r.text, {"kind": r.kind, "weather": r.weather}))
    for r in rows.get("filter", []):
        out.append(Item("filter", r, r.before or None, mark_word(r.text, r.word), {"verdict": r.verdict}))
    return out


def encode(tok, items: list[Item], pad_to: int = 8):
    """Tokens, plus a mask of the part being judged and each token's place in it."""
    import torch
    rows = []
    for it in items:
        if it.left:
            enc = tok(it.left, it.text, truncation="longest_first", max_length=MAX_TOKENS, return_offsets_mapping=True)
            focus = [int(s == 1) for s in enc.sequence_ids()]
        else:
            enc = tok(it.text, truncation=True, max_length=MAX_TOKENS, return_offsets_mapping=True)
            focus = [int(s == 0) for s in enc.sequence_ids()]
        rows.append((enc["input_ids"], focus, enc["offset_mapping"]))
    width = max(len(r[0]) for r in rows)
    width += -width % pad_to
    ids = torch.full((len(rows), width), tok.pad_token_id)
    mask, focus = torch.zeros(len(rows), width, dtype=torch.long), torch.zeros(len(rows), width, dtype=torch.long)
    for i, (a, f, _) in enumerate(rows):
        ids[i, :len(a)] = torch.tensor(a)
        mask[i, :len(a)] = 1
        focus[i, :len(f)] = torch.tensor(f)
    return ids, mask, focus, [r[2] for r in rows]


def token_span(offsets, focus, span) -> tuple[int, int] | None:
    inside = [i for i, (a, b) in enumerate(offsets) if focus[i] and b > a and a < span[1] and b > span[0]]
    return (inside[0], inside[-1]) if inside else None


def loss_for(model_out, batch: list[Item], offsets, focus, weights):
    import torch
    import torch.nn.functional as F
    names = list(heads())
    out = dict(zip(names, model_out))
    spans = model_out[-1]
    dev = spans.device
    losses = []

    def choice(head, options, picks):
        idx = [i for i, p in enumerate(picks) if p is not None]
        if idx:
            y = torch.tensor([options.index(picks[i]) for i in idx], device=dev)
            losses.append(F.cross_entropy(out[head][idx], y, weight=weights.get(head)))

    task = batch[0].task
    if task == "change":
        y = torch.zeros(len(batch), len(CHANGES), device=dev)
        for i, it in enumerate(batch):
            for c in it.target["change"]:
                y[i, CHANGES.index(c)] = 1
        losses.append(F.binary_cross_entropy_with_logits(out["change"], y, pos_weight=weights["change"]))
    elif task == "event":
        choice("when", WHENS, [it.target["events"][0].when for it in batch])
        logp = F.log_softmax(spans, dim=1)
        found = []
        for i, it in enumerate(batch):
            for p, part in enumerate(PARTS):
                places = [token_span(offsets[i], focus[i].tolist(), e.spans[part])
                          for e in it.target["events"] if part in e.spans]
                for a, b in (x for x in places if x):
                    found.append(-(logp[i, a, 2 * p] + logp[i, b, 2 * p + 1]) / 2)
        if found:
            losses.append(torch.stack(found).mean())
    elif task == "passage":
        choice("kind", KINDS, [it.target["kind"] for it in batch])
        choice("weather", WEATHER, [it.target["weather"] for it in batch])
    else:
        choice("verdict", VERDICTS, [it.target["verdict"] for it in batch])
    return sum(losses) if losses else None


def class_weights(items: list[Item], device):
    """Rare answers count for more, so Aris can't win by always giving the common one."""
    import torch

    def balanced(options, picks):
        n = Counter(p for p in picks if p is not None)
        total = sum(n.values())
        w = [min(5.0, (total / (len(n) * n[o])) ** 0.5) if n[o] else 1.0 for o in options]
        return torch.tensor(w, device=device)

    get = lambda task, key: [it.target[key] for it in items if it.task == task]
    ch = get("change", "change")
    pos = Counter(c for row in ch for c in row)
    pw = [min(10.0, ((len(ch) - pos[c]) / pos[c]) ** 0.5) if pos[c] else 1.0 for c in CHANGES]
    whens = [it.target["events"][0].when for it in items if it.task == "event"]
    return {"change": torch.tensor(pw, device=device), "kind": balanced(KINDS, get("passage", "kind")),
            "weather": balanced(WEATHER, get("passage", "weather")),
            "verdict": balanced(VERDICTS, get("filter", "verdict")), "when": balanced(WHENS, whens)}


def fit(tok, items: list[Item], opt):
    import torch
    random.seed(opt.seed)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = build(opt.base, opt.seed).to(device)
    weights = class_weights(items, device)
    fresh = [p for n, p in model.named_parameters() if not n.startswith("encoder.")]
    optim = torch.optim.AdamW([{"params": model.encoder.parameters(), "lr": opt.lr},
                               {"params": fresh, "lr": opt.lr * 20}], weight_decay=0.01)
    by_task: dict[str, list[Item]] = {}
    for it in items:
        by_task.setdefault(it.task, []).append(it)
    per_epoch = sum(-(-len(v) // opt.batch) for v in by_task.values())
    total = per_epoch * opt.epochs
    warm = max(1, total // 10)
    sched = torch.optim.lr_scheduler.LambdaLR(
        optim, lambda s: min((s + 1) / warm, max(0.0, (total - s) / max(1, total - warm))))
    model.train()
    for _ in range(opt.epochs):
        batches = []
        for group in by_task.values():
            random.shuffle(group)
            batches += [group[i:i + opt.batch] for i in range(0, len(group), opt.batch)]
        random.shuffle(batches)
        for batch in batches:
            ids, mask, focus, offsets = encode(tok, batch)
            with torch.autocast(device, dtype=torch.bfloat16, enabled=device == "cuda"):
                out = model(ids.to(device), mask.to(device), focus.to(device))
            loss = loss_for(out, batch, offsets, focus, weights)
            if loss is not None:
                if not torch.isfinite(loss):
                    sys.exit("Training blew up (the loss is not a number). Try again with --lr 1e-5.")
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optim.step()
                optim.zero_grad(set_to_none=True)
            sched.step()
    return model.eval()


def torch_runner(model):
    import torch
    device = next(model.parameters()).device

    def run(ids, mask, focus):
        with torch.no_grad():
            return [o.float().cpu().numpy() for o in model(ids.to(device), mask.to(device), focus.to(device))]
    return run


def onnx_runner(path: Path):
    import onnxruntime as ort
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    return lambda ids, mask, focus: session.run(
        None, {"input_ids": ids.numpy(), "attention_mask": mask.numpy(), "focus": focus.numpy()})


def best_span(scores, start_col: int, focus, offsets, text: str) -> str:
    """The likeliest run of words, at most 12 tokens long."""
    best, pick = -1e9, (0, 0)
    live = [i for i in range(len(offsets)) if focus[i]]
    for i in live:
        for j in range(i, min(i + 12, live[-1] + 1)):
            s = scores[i, start_col] + scores[j, start_col + 1]
            if s > best:
                best, pick = s, (i, j)
    return text[offsets[pick[0]][0]:offsets[pick[1]][1]].strip()


def softmax(x):
    import numpy as np
    e = np.exp(x - x.max(-1, keepdims=True))
    return e / e.sum(-1, keepdims=True)


def predict(run, tok, items: list[Item], batch: int = 16) -> list[dict]:
    import numpy as np
    names, out = list(heads()), []
    for k in range(0, len(items), batch):
        part = items[k:k + batch]
        ids, mask, focus, offsets = encode(tok, part)
        raw = run(ids, mask, focus)
        for i, it in enumerate(part):
            a = {n: raw[h][i] for h, n in enumerate(names)}
            if it.task == "change":
                p = 1 / (1 + np.exp(-a["change"]))
                out.append({"change": p})
            elif it.task == "event":
                f = focus[i].tolist()
                got = {q: best_span(raw[-1][i], 2 * n, f, offsets[i], it.text) for n, q in enumerate(PARTS)}
                out.append({"when": softmax(a["when"]), **got})
            elif it.task == "passage":
                out.append({"kind": softmax(a["kind"]), "weather": softmax(a["weather"])})
            else:
                out.append({"verdict": softmax(a["verdict"])})
    return out


# ---------------------------------------------------------------- the scores

def folds_by_book(rows: dict[str, list[Row]], k: int) -> dict[str, int]:
    """Whole books are held back, so Aris is always scored on books it never read."""
    size = Counter(r.book for group in rows.values() for r in group)
    if len(size) < k:
        sys.exit(f"The labelled rows come from {len(size)} books. Scoring needs at least {k}.")
    load, where = [0] * k, {}
    for book, n in sorted(size.items(), key=lambda x: (-x[1], x[0])):
        f = load.index(min(load))
        where[book] = f
        load[f] += n
    return where


def macro_f1(truth: list, guess: list) -> float:
    scores = []
    for c in sorted(set(truth)):
        tp = sum(t == g == c for t, g in zip(truth, guess))
        wrong = sum((t == c) != (g == c) for t, g in zip(truth, guess))
        scores.append(2 * tp / (2 * tp + wrong) if tp else 0.0)
    return sum(scores) / len(scores)


def micro_f1(truth: list[set], guess: list[set]) -> float:
    tp = sum(len(t & g) for t, g in zip(truth, guess))
    total = sum(len(t) + len(g) for t, g in zip(truth, guess))
    return 2 * tp / total if total else 0.0


def interval(metric, truth: list, *guesses: list, draws: int = 1000) -> tuple[float, float]:
    """95% range for a score, or for the gap between two sets of answers."""
    rng, n, vals = random.Random(0), len(truth), []
    for _ in range(draws):
        idx = [rng.randrange(n) for _ in range(n)]
        t = [truth[i] for i in idx]
        s = [metric(t, [g[i] for i in idx]) for g in guesses]
        vals.append(s[0] if len(s) == 1 else s[0] - s[1])
    vals.sort()
    return vals[int(draws * 0.025)], vals[int(draws * 0.975) - 1]


def simple_guess(texts: list[str], labels: list, fold: list[int], multi: bool) -> list:
    """A word-counting model: the bar Aris has to clear to be worth a download."""
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    out = [set() if multi else None for _ in texts]
    options = sorted({c for s in labels for c in s}) if multi else [None]
    for f in sorted(set(fold)):
        tr = [i for i in range(len(texts)) if fold[i] != f]
        te = [i for i in range(len(texts)) if fold[i] == f]
        vec = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
        a, b = vec.fit_transform([texts[i] for i in tr]), vec.transform([texts[i] for i in te])
        for option in options:
            y = [option in labels[i] for i in tr] if multi else [labels[i] for i in tr]
            if len(set(y)) < 2:
                answer = [y[0]] * len(te)
            else:
                answer = LogisticRegression(max_iter=2000, class_weight="balanced").fit(a, y).predict(b).tolist()
            for i, v in zip(te, answer):
                if multi and v:
                    out[i].add(option)
                elif not multi:
                    out[i] = v
    return out


def cut_line(probs: list[float], truth: list[str]) -> float | None:
    """Lowest confidence at which at least 7 in 10 'cut' flags are right (10 flags or more)."""
    best = None
    ranked = sorted(zip(probs, truth), reverse=True)
    hits = 0
    for n, (p, t) in enumerate(ranked, 1):
        hits += t == "cut"
        tied = n < len(ranked) and ranked[n][0] == p
        if n >= 10 and not tied and hits / n >= CUT_PRECISION:
            best = p
    return best


def answers(task: str, item: Item, p: dict):
    if task == "change":
        return {CHANGES[i] for i, v in enumerate(p["change"]) if v >= 0.5}
    key, options = ("kind", KINDS) if task == "passage" else ("verdict", VERDICTS)
    return options[int(p[key].argmax())]


def truth_of(task: str, item: Item):
    if task == "change":
        return set(item.target["change"])
    return item.target["kind" if task == "passage" else "verdict"]


def evaluate(tok, rows: dict[str, list[Row]], opt) -> dict:
    import torch
    where = folds_by_book(rows, opt.folds)
    all_items = items_for(rows)
    full: dict[int, dict] = {}
    half: dict[int, dict] = {}
    rng = random.Random(opt.seed)
    for f in range(opt.folds):
        test = [i for i, it in enumerate(all_items) if where[it.row.book] == f]
        train_ids = sorted({it.row.id for it in all_items if where[it.row.book] != f})
        some = {t[0]: [r for r in train_ids if r[0] == t[0]] for t in train_ids}
        kept = {r for group in some.values() for r in rng.sample(group, len(group) // 2)}
        for name, store, use in (("half the labels", half, kept), ("all the labels", full, set(train_ids))):
            t0 = time.time()
            train = [it for it in all_items if where[it.row.book] != f and it.row.id in use]
            model = fit(tok, train, opt)
            for i, p in zip(test, predict(torch_runner(model), tok, [all_items[i] for i in test])):
                store[i] = p
            del model
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
            print(f"  round {f + 1} of {opt.folds}, {name}: {time.time() - t0:.0f}s", flush=True)

    result = {}
    for task in rows:
        idx = [i for i, it in enumerate(all_items) if it.task == task]
        its = [all_items[i] for i in idx]
        fold = [where[it.row.book] for it in its]
        truth = [truth_of(task, it) for it in its]
        guess = [answers(task, it, full[i]) for i, it in zip(idx, its)]
        less = [answers(task, it, half[i]) for i, it in zip(idx, its)]
        multi = task == "change"
        metric = micro_f1 if multi else macro_f1
        simple = simple_guess([it.text for it in its], truth, fold, multi)
        gap = interval(metric, truth, guess, simple)
        climb = interval(metric, truth, guess, less)
        r = {"rows": len(its), "books": len({it.row.book for it in its}),
             "score": metric(truth, guess), "range": interval(metric, truth, guess),
             "right": sum(t == g for t, g in zip(truth, guess)) / len(its),
             "simple": metric(truth, simple), "gap_range": gap,
             "half": metric(truth, less), "climb_range": climb}
        options = CHANGES if multi else (KINDS if task == "passage" else VERDICTS)
        r["each"] = {}
        for c in options:
            t = [(c in x) if multi else (x == c) for x in truth]
            g = [(c in x) if multi else (x == c) for x in guess]
            tp = sum(a and b for a, b in zip(t, g))
            r["each"][c] = {"in_sheet": sum(t), "flagged": sum(g), "right": tp}
        by_source = {}
        for name, test_ in (("The Meridian Ledger", True), ("older books", False)):
            pick = [i for i, it in enumerate(its) if (it.row.book == "The Meridian Ledger") == test_]
            if pick:
                by_source[name] = {"rows": len(pick), "score": metric([truth[i] for i in pick], [guess[i] for i in pick])}
        r["by_source"] = by_source
        if task == "filter":
            probs = [float(full[i]["verdict"][0]) for i in idx]
            shown = hits = 0
            for f in range(opt.folds):
                line = cut_line([p for p, g in zip(probs, fold) if g != f], [t for t, g in zip(truth, fold) if g != f])
                if line is not None:
                    flags = [t for p, t, g in zip(probs, truth, fold) if g == f and p >= line]
                    shown += len(flags)
                    hits += sum(t == "cut" for t in flags)
            r["cut"] = {"line": cut_line(probs, truth), "shown": shown, "right": hits, "in_sheet": truth.count("cut")}
        if multi:
            ev = [i for i, it in enumerate(all_items) if it.task == "event"]
            r["details"] = {}
            timed = [i for i in ev if all_items[i].target["events"][0].when]
            r["details"]["when"] = [sum(WHENS[int(full[i]["when"].argmax())] == all_items[i].target["events"][0].when for i in timed), len(timed)]
            for part in PARTS:
                hit = seen = 0
                for i in ev:
                    it = all_items[i]
                    want = [it.text[slice(*e.spans[part])].lower() for e in it.target["events"] if part in e.spans]
                    if want:
                        seen += 1
                        hit += full[i][part].lower().strip(" ,.;:!?'\"“”") in want
                r["details"][part] = [hit, seen]
        if task == "passage":
            w = [i for i in idx if all_items[i].target["weather"]]
            r["weather"] = {"yes_in_sheet": sum(all_items[i].target["weather"] == "yes" for i in w),
                            "flagged": sum(full[i]["weather"].argmax() == 1 for i in w),
                            "right": sum(full[i]["weather"].argmax() == 1 and all_items[i].target["weather"] == "yes" for i in w)}
        result[task] = r
    return result


# ---------------------------------------------------------------- shrinking

def export(model, tok, items: list[Item], folder: Path) -> dict:
    """Write the browser model at one byte per number and check it still agrees."""
    import torch
    import logging

    import onnx
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer
    folder.mkdir(parents=True)
    model = model.cpu().float().eval()
    ids, mask, focus, _ = encode(tok, items[:2])
    full, small = folder / "aris-full.onnx", folder / "aris.onnx"
    names = list(heads()) + ["spans"]
    batch, seq = torch.export.Dim("batch"), torch.export.Dim("seq", max=MAX_TOKENS)
    axes = {0: batch, 1: seq}
    torch.onnx.export(model, (ids, mask, focus), str(full), dynamo=True, external_data=False, verbose=False,
                      input_names=["input_ids", "attention_mask", "focus"], output_names=names,
                      dynamic_shapes={"input_ids": axes, "attention_mask": axes, "focus": axes})
    # Only the stored weights are rounded; the arithmetic stays exact. Rounding the arithmetic
    # too gives a slightly smaller file, but it changed about a quarter of the answers in testing.
    logging.getLogger("onnxruntime.quantization.matmul_nbits_quantizer").setLevel(logging.WARNING)
    layers = MatMulNBitsQuantizer(onnx.load(str(full)), bits=8, block_size=32, is_symmetric=True,
                                  op_types_to_quantize=("MatMul",))
    layers.process()
    half = folder / "aris-half.onnx"
    layers.model.save_model_to_file(str(half))
    quantize_dynamic(str(half), str(small), weight_type=QuantType.QInt8, op_types_to_quantize=["Gather"],
                     extra_options={"DefaultTensorType": 1})
    half.unlink()
    tok.save_pretrained(folder)

    def flat(preds):
        out = []
        for it, p in zip(items, preds):
            if it.task == "event":
                out.append((WHENS[int(p["when"].argmax())], *(p[q] for q in PARTS)))
            else:
                a = answers(it.task, it, p)
                out.append(tuple(sorted(a)) if isinstance(a, set) else a)
        return out
    a = flat(predict(torch_runner(model), tok, items))
    b = flat(predict(onnx_runner(full), tok, items))
    c = flat(predict(onnx_runner(small), tok, items))
    return {"answers": len(a), "full_same": sum(x == y for x, y in zip(a, b)),
            "small_same": sum(x == y for x, y in zip(a, c)),
            "full_mb": full.stat().st_size / 1e6, "small_mb": small.stat().st_size / 1e6}


# ---------------------------------------------------------------- the report

def verdict_line(r: dict) -> str:
    if r["gap_range"][0] > 0:
        return "Aris beats simple word counting on books it never read."
    if r["gap_range"][1] < 0:
        return "Aris is worse than simple word counting. Do not ship this skill."
    return "Can't tell Aris from simple word counting yet. Do not ship this skill."


def climb_line(r: dict) -> str:
    lo, hi = r["climb_range"]
    if lo > 0:
        return "Still learning: all the labels beat half of them, so labelling more should help."
    if hi < 0.02 and r["gap_range"][0] > 0:
        return "Levelled off: more labels of the same kind are unlikely to help. Check the rule or the rare labels."
    return "Can't tell yet if more labels help."


def write_report(path: Path, sheet: Sheet, scores: dict, skipped: list[str], shrunk: dict, opt, seconds: float):
    names = {"change": "What changed", "passage": "Passages", "filter": "Filter words"}
    L = ["# Aris training report", ""]
    if opt.rehearsal:
        L += ["**REHEARSAL. The labels were made up by a script, so every score below is meaningless.** "
              "This run only proves that the machine can train Aris.", ""]
    L += [f"Base model: {opt.base}. Took {seconds / 60:.0f} minutes. Sheet fingerprint: {sheet.sha256[:12]}.", "",
          "Scores run from 0 to 1. Each comes from books held back from training. "
          "The range shows how far luck alone could move it.", "",
          "| Skill | Rows | Aris | Range | Word counting | Half the labels |", "|---|---|---|---|---|---|"]
    for k, r in scores.items():
        L.append(f"| {names[k]} | {r['rows']} | {r['score']:.2f} | {r['range'][0]:.2f} to {r['range'][1]:.2f} | {r['simple']:.2f} | {r['half']:.2f} |")
    L.append("")
    for s in skipped:
        L.append(f"- Not trained: {s}")
    for k, r in scores.items():
        L += ["", f"## {names[k]}", "", f"- {verdict_line(r)}", f"- {climb_line(r)}"]
        for n, s in r["by_source"].items():
            L.append(f"- On {n}: {s['score']:.2f} over {s['rows']} rows.")
        if "cut" in r:
            c = r["cut"]
            if c["line"] is None or not c["shown"]:
                L.append("- \"Cut\" flags: no confidence level gets 7 in 10 right, so Aris should stay silent here.")
            else:
                L.append(f"- \"Cut\" flags: showing only confident ones, {c['right']} of {c['shown']} were right, "
                         f"out of {c['in_sheet']} the sheet marks cut. The target is 7 in 10.")
        if "details" in r:
            for d, (hit, seen) in r["details"].items():
                if seen:
                    L.append(f"- Given the change, got \"{d}\" right {hit} of {seen} times.")
        if "weather" in r:
            w = r["weather"]
            L.append(f"- Weather openings: {w['yes_in_sheet']} in the sheet, {w['flagged']} flagged, {w['right']} right.")
        L += ["", "| Label | In the sheet | Aris said it | Right |", "|---|---|---|---|"]
        for c, e in r["each"].items():
            few = " (too few to judge)" if e["in_sheet"] < 20 else ""
            L.append(f"| {c}{few} | {e['in_sheet']} | {e['flagged']} | {e['right']} |")
    L += ["", "## The browser model", "",
          f"- Size: {shrunk['small_mb']:.0f} MB, down from {shrunk['full_mb']:.0f} MB.",
          f"- After shrinking it gives the same answer {shrunk['small_same']} of {shrunk['answers']} times."
          + ("" if shrunk["small_same"] >= 0.95 * shrunk["answers"] else " That is under 95%, so do not ship the small file."),
          "", "## What this does not prove", "",
          "These scores are for single sentences and paragraphs. Whether Aris catches real mistakes in a book "
          "is decided by the planted-error chapters, which this script does not run.", "", CREDIT, ""]
    path.write_text("\n".join(L), encoding="utf-8")


# ---------------------------------------------------------------- commands

def pretend_labels(src: Path, dst: Path):
    """Fill a copy of the sheet from keywords, only to exercise the machine."""
    from openpyxl import load_workbook
    rng = random.Random(1)
    book = load_workbook(src)
    words = {"has": "took|held|carried|picked", "puts down": "put|set|laid|dropped", "gives": "gave|handed",
             "sits": "sat", "stands": "stood|rose", "arrives": "came|entered|arrived", "leaves": "left|went",
             "learns": "learned|discovered|found", "tells": "told|confessed", "hurt": "wounded|broke"}
    w = book["What changed"]
    for r in range(2, w.max_row + 1):
        text = clean(w.cell(r, 4).value)
        hit = next(((c, m) for c, p in words.items() if (m := re.search(rf"\b({p})\b", text))), None)
        for col in range(5, 13):
            w.cell(r, col).value = None
        w.cell(r, 6).value = hit[0] if hit else "none"
        if hit:
            who = re.search(r"\b(He|She|I|They|he|she|they|Mara|Tomas)\b", text)
            after = text[hit[1].end():].split()
            w.cell(r, 5).value = who[0] if who else None
            w.cell(r, 7).value = " ".join(after[:2]).strip(",.;:") or None
            w.cell(r, 8).value = "only said" if text[0] in "“\"'‘" else "now"
    w = book["Passages"]
    for r in range(2, w.max_row + 1):
        t = clean(w.cell(r, 3).value)
        w.cell(r, 4).value = ("dialogue" if t[0] in "“\"'‘" else "backstory" if " had " in t
                              else "description" if " was " in t else rng.choice(["action", "thought"]))
        w.cell(r, 5).value = "yes" if re.search(r"\b(rain|wind|sun|fog|storm)\b", t[:120]) else "no"
    w = book["Filter words"]
    for r in range(2, w.max_row + 1):
        v = clean(w.cell(r, 5).value).lower()
        w.cell(r, 6).value = "not one" if v.startswith("look") else "cut" if v in ("saw", "heard", "felt", "noticed") else "keep"
    book.save(dst)


def machine() -> list[str]:
    import torch
    out = [f"Python {sys.version.split()[0]}, PyTorch {torch.__version__}"]
    if torch.cuda.is_available():
        p = torch.cuda.get_device_properties(0)
        out.append(f"Graphics card: {p.name}, {p.total_memory / 2**30:.0f} GB")
    else:
        out.append("NO GRAPHICS CARD FOUND. Training would run on the processor and be very slow.")
    return out


def cmd_check(opt):
    sheet = read_sheet(opt.sheet)
    print("\n".join(describe(sheet)))
    if sheet.problems:
        print(f"\nTo fix ({len(sheet.problems)}):")
        print("\n".join("  " + p for p in sheet.problems[:40]))
        if len(sheet.problems) > 40:
            print(f"  and {len(sheet.problems) - 40} more")
    if sheet.notes:
        print(f"\nGood to know ({len(sheet.notes)}):")
        print("\n".join("  " + p for p in sheet.notes[:15]))
    try:
        print("\n" + "\n".join(machine()))
    except ImportError:
        print("\nPyTorch is not installed yet. Run setup.bat.")


def cmd_train(opt):
    import torch
    from transformers import AutoTokenizer
    started = time.time()
    print("\n".join(machine()))
    if not torch.cuda.is_available() and not opt.allow_cpu:
        sys.exit("Stopping. Run setup.bat again, or add --allow-cpu if you really want the slow way.")
    folder = RUNS / (time.strftime("%Y-%m-%d_%H%M%S") + ("_rehearsal" if opt.rehearsal else ""))
    folder.mkdir(parents=True)
    path = opt.sheet
    if opt.rehearsal:
        path = folder / "made-up labels.xlsx"
        pretend_labels(opt.sheet, path)
    sheet = read_sheet(path)
    print("\n".join(describe(sheet)))
    if sheet.problems:
        print(f"{len(sheet.problems)} things to fix in the sheet. Run check to see them. Rows with a bad label are left out.")
    rows, skipped = {}, []
    for key, name in (("change", "What changed"), ("passage", "Passages"), ("filter", "Filter words")):
        group = getattr(sheet, key)
        if len(group) >= MIN_ROWS:
            rows[key] = group
        else:
            skipped.append(f"{name} has {len(group)} labelled rows and needs {MIN_ROWS}.")
    if not rows:
        folder.rmdir()
        sys.exit("Nothing to train yet. " + " ".join(skipped))
    tok = AutoTokenizer.from_pretrained(opt.base, revision=revision_of(opt.base))
    try:
        print(f"Scoring: {opt.folds} rounds, each holding back whole books.")
        scores = evaluate(tok, rows, opt)
        print("Training the final Aris on every label.")
        items = items_for(rows)
        model = fit(tok, items, opt)
    except torch.cuda.OutOfMemoryError:
        sys.exit(f"The graphics card ran out of memory. Run again with --batch {max(1, opt.batch // 2)}.")
    print("Shrinking it for the browser.")
    shrunk = export(model, tok, items, folder / "model")
    card = {"made": time.strftime("%Y-%m-%d %H:%M"), "rehearsal": opt.rehearsal, "base": opt.base,
            "skills": list(rows), "labels": {"change": CHANGES, "when": WHENS, "kind": KINDS, "weather": WEATHER,
                                             "verdict": VERDICTS, "parts": PARTS},
            "outputs": list(heads()) + ["spans"], "max_tokens": MAX_TOKENS,
            "cut_line": scores.get("filter", {}).get("cut", {}).get("line"),
            "sheet_sha256": sheet.sha256, "seed": opt.seed, "credit": CREDIT}
    (folder / "model" / "aris.json").write_text(json.dumps(card, indent=2), encoding="utf-8")
    (folder / "scores.json").write_text(json.dumps({"scores": scores, "shrunk": shrunk}, indent=2, default=float), encoding="utf-8")
    write_report(folder / "report.md", sheet, scores, skipped, shrunk, opt, time.time() - started)
    print(f"\nDone in {(time.time() - started) / 60:.0f} minutes. Read {folder / 'report.md'}")


def cmd_try(opt):
    from transformers import AutoTokenizer
    done = sorted(p.parent for p in RUNS.glob("*/model/aris.json"))
    real = [p for p in done if "_rehearsal" not in p.parent.name]
    if not done:
        sys.exit("No trained model yet. Run train first.")
    folder = (real or done)[-1]
    card = json.loads((folder / "aris.json").read_text(encoding="utf-8"))
    if card["rehearsal"]:
        print("This is the rehearsal model. Its answers mean nothing.")
    tok, run = AutoTokenizer.from_pretrained(folder), onnx_runner(folder / "aris.onnx")
    row = Row("X", "", opt.text)
    if "change" in card["skills"]:
        p = predict(run, tok, [Item("change", row, None, opt.text, {})])[0]["change"]
        found = [c for i, c in enumerate(CHANGES) if p[i] >= 0.5]
        print("What changed:", "nothing" if not found else "")
        for c in found:
            e = predict(run, tok, [Item("event", row, c, opt.text, {})])[0]
            print(f"  {c} ({WHENS[int(e['when'].argmax())]}): who = {e['who']!r}, what = {e['what']!r}")
    if "passage" in card["skills"]:
        p = predict(run, tok, [Item("passage", row, None, opt.text, {})])[0]["kind"]
        print(f"Kind of passage: {KINDS[int(p.argmax())]} ({p.max():.0%} sure)")
    if "filter" in card["skills"]:
        for m in re.finditer(r"\b(saw|felt|heard|noticed|watched|wondered|knew|reali[sz]ed|thought|looked|seemed)\b", opt.text, re.I):
            marked = f"{opt.text[:m.start()]}<<{m[0]}>>{opt.text[m.end():]}"
            p = predict(run, tok, [Item("filter", row, None, marked, {})])[0]["verdict"]
            print(f"Filter word {m[0]!r}: {VERDICTS[int(p.argmax())]} ({p.max():.0%} sure)")


def main():
    ap = argparse.ArgumentParser(description="Train Aris on the labelling sheet.")
    ap.add_argument("command", choices=["check", "rehearse", "train", "try"])
    ap.add_argument("text", nargs="?", default="")
    ap.add_argument("--sheet", type=Path, help="the labelling sheet, if it is not in this folder")
    ap.add_argument("--base", default=BASE)
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--allow-cpu", action="store_true")
    opt = ap.parse_args()
    opt.rehearsal = opt.command == "rehearse"
    if opt.rehearsal:
        opt.epochs, opt.folds = min(opt.epochs, 2), min(opt.folds, 2)
    if opt.command == "try" and not opt.text:
        ap.error('give me a sentence, like: try "Mara dropped the key."')
    if opt.command != "try":
        opt.sheet = opt.sheet or find_sheet()
    {"check": cmd_check, "rehearse": cmd_train, "train": cmd_train, "try": cmd_try}[opt.command](opt)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main()
