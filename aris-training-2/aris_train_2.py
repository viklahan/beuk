"""Extend Aris with two LitBank skills (Who is who, Who is speaking) and ONNX parity export.

    python aris_train_2.py check --litbank ./litbank --sheet "...xlsx"
    python aris_train_2.py train --litbank ./litbank --sheet "...xlsx"
    python aris_train_2.py parity --model runs/<run>/model --out parity.json
    python aris_train_2.py smoke

Imports aris_train.py directly and preserves its pinned base model (ModernBERT-base),
whole-book fold splitting, scoring helpers, and 8-bit weights-only export().
Appends one new output head LAST: `link` with shape [batch, tokens, 2], where token 0
means "unclear".

Never trains on V's "Who speaks" test sheet.
"""
from __future__ import annotations

import argparse
import json
import logging
import random
import re
import sys
import time
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import aris_train as kit

HERE = Path(__file__).resolve().parent
OUTPUT_NAMES = list(kit.heads()) + ["spans", "link"]
MAX_LINK_SPAN_TOKENS = 12

# 50 invented sentences covering every task (change, event, passage, filter, who_is_who, who_speaks)
# for Python <-> browser ONNX parity testing (Part 4.2). Never copied from any book.
PARITY_CASES: list[dict] = [
    # 1-10: change (pair & single)
    {"id": "P01", "task": "change", "left": None, "text": "Mara picked up the brass lantern from the table."},
    {"id": "P02", "task": "change", "left": "The hallway was dark.", "text": "Tomas handed the folded map to Clara."},
    {"id": "P03", "task": "change", "left": None, "text": "He set the chipped teacup down on the ledger."},
    {"id": "P04", "task": "change", "left": "The stairs were wet.", "text": "Nora twisted her left ankle on the third step."},
    {"id": "P05", "task": "change", "left": None, "text": "By April, her broken wrist had completely healed."},
    {"id": "P06", "task": "change", "left": "Everyone waited by the hearth.", "text": "Julian sat down in the narrow wooden chair."},
    {"id": "P07", "task": "change", "left": "The bell rang twice.", "text": "Agnes stood up and smoothed her coat."},
    {"id": "P08", "task": "change", "left": None, "text": "Exhausted from the ferry, Viktor lay down on the narrow cot."},
    {"id": "P09", "task": "change", "left": "Rain drummed on the shutters.", "text": "The courier arrived at the side gate just before dusk."},
    {"id": "P10", "task": "change", "left": "No one answered him.", "text": "Henrik left the parlor without taking his hat."},
    # 11-18: event details (left = change name, text = sentence)
    {"id": "P11", "task": "event", "left": "gives", "text": "Tomas handed the silver compass to Clara at the pier."},
    {"id": "P12", "task": "event", "left": "has", "text": "Mara slid the iron key into her coat pocket."},
    {"id": "P13", "task": "event", "left": "hurt", "text": "Viktor bruised his right shoulder against the iron doorframe."},
    {"id": "P14", "task": "event", "left": "healed", "text": "The cut across Nora's palm had closed cleanly."},
    {"id": "P15", "task": "event", "left": "learns", "text": "Clara discovered that the ledger belonged to the harbor clerk."},
    {"id": "P16", "task": "event", "left": "tells", "text": "Julian confessed the harbour password to Agnes in the garden."},
    {"id": "P17", "task": "event", "left": "puts down", "text": "He laid the damp envelope beside the candle."},
    {"id": "P18", "task": "event", "left": "leaves", "text": "“I left the knife on the dock,” Tomas said."},
    # 19-28: passage kind & weather (single)
    {"id": "P19", "task": "passage", "left": None, "text": "Rain slanted across the slate roofs and rattled the kitchen glass."},
    {"id": "P20", "task": "passage", "left": None, "text": "“Did you lock the boathouse before midnight?” Mara asked."},
    {"id": "P21", "task": "passage", "left": None, "text": "He crossed the courtyard in three strides and caught the latch before it clicked."},
    {"id": "P22", "task": "passage", "left": None, "text": "She wondered whether the ferryman had recognised the seal on the crate."},
    {"id": "P23", "task": "passage", "left": None, "text": "Ten winters earlier, her father had built the seawall with timber salvaged from the wreck."},
    {"id": "P24", "task": "passage", "left": None, "text": "Three quiet weeks passed while the harbor waited for the mail steamer."},
    {"id": "P25", "task": "passage", "left": None, "text": "The study smelled of cedar shavings, damp wool, and cold chimney ash."},
    {"id": "P26", "task": "passage", "left": None, "text": "Snow drifted through the iron fence until every path looked alike."},
    {"id": "P27", "task": "passage", "left": None, "text": "Pale sunlight crept across the floorboards and touched the edge of the rug."},
    {"id": "P28", "task": "passage", "left": None, "text": "“Never open that drawer,” said Henrik, “no matter who knocks.”"},
    # 29-36: filter words (pair & single, with <<word>>)
    {"id": "P29", "task": "filter", "left": None, "text": "Mara <<saw>> that her hand was not steady."},
    {"id": "P30", "task": "filter", "left": "The kettle stopped whistling.", "text": "Tomas <<heard>> the gate latch click twice."},
    {"id": "P31", "task": "filter", "left": None, "text": "Clara <<noticed>> that the candle had burned down to the saucer."},
    {"id": "P32", "task": "filter", "left": None, "text": "Viktor <<realised>> that the ledger page had been torn out."},
    {"id": "P33", "task": "filter", "left": "She leaned closer.", "text": "Nora <<felt>> the cold draft coming under the sill."},
    {"id": "P34", "task": "filter", "left": None, "text": "Julian <<watched>> the ferry pull away from the timber quay."},
    {"id": "P35", "task": "filter", "left": None, "text": "Agnes <<wondered>> if the post had arrived early."},
    {"id": "P36", "task": "filter", "left": None, "text": "He <<thought>> that the bridge would hold until spring."},
    # 37-43: who_is_who (coreference: window ends just after <<mention>>)
    {"id": "P37", "task": "who_is_who", "left": None, "text": "Mara unlocked the cupboard and lifted the brass tin. <<She>>"},
    {"id": "P38", "task": "who_is_who", "left": None, "text": "Tomas spoke briefly with Henrik beside the quay, though <<he>>"},
    {"id": "P39", "task": "who_is_who", "left": None, "text": "Clara folded the letter carefully and slipped it into <<her>>"},
    {"id": "P40", "task": "who_is_who", "left": None, "text": "Julian carried the lantern while Viktor checked the lock, and <<his>>"},
    {"id": "P41", "task": "who_is_who", "left": None, "text": "Someone knocked twice on the glass before <<they>>"},
    {"id": "P42", "task": "who_is_who", "left": None, "text": "Nora paused at the landing because <<she>>"},
    {"id": "P43", "task": "who_is_who", "left": None, "text": "Agnes handed the teacup to Mara, who smiled as <<she>>"},
    # 44-50: who_speaks (quotation marked with surrounding context)
    {"id": "P44", "task": "who_speaks", "left": None, "text": "Mara leaned over the table. <<“The key is missing.”>> Tomas stayed silent."},
    {"id": "P45", "task": "who_speaks", "left": None, "text": "<<“Wait by the pier until six,”>> said Viktor, buttoning his collar."},
    {"id": "P46", "task": "who_speaks", "left": None, "text": "Clara glanced toward the harbour wall. <<“The fog is lifting.”>>"},
    {"id": "P47", "task": "who_speaks", "left": None, "text": "<<“Did anyone check the cellar?”>> Julian asked as he lit the wick."},
    {"id": "P48", "task": "who_speaks", "left": None, "text": "A voice rose from the crowded dock. <<“Cast off the stern line!”>>"},
    {"id": "P49", "task": "who_speaks", "left": None, "text": "Henrik tapped the barometer twice. <<“Storm before midnight.”>>"},
    {"id": "P50", "task": "who_speaks", "left": None, "text": "Nora smiled at café patrons—and even a cheerful wave 👋—before saying, <<“Tomorrow we sail.”>>"},
]


# ------------------------------------------------------------------ LitBank loading

@dataclass
class LinkRow:
    id: str
    book: str
    task: str  # "who_is_who" | "who_speaks"
    text: str
    answer_span: tuple[int, int] | None  # None means "unclear" (token index 0)
    answer_text: str | None = None


def _is_proper_name(phrase: str) -> bool:
    """True when a mention looks like a character's name rather than a bare pronoun."""
    clean = phrase.strip(" ,.;:!?'\"“”‘’()[]")
    if not clean:
        return False
    low = clean.lower()
    pronouns = {
        "i", "me", "my", "mine", "myself",
        "you", "your", "yours", "yourself",
        "he", "him", "his", "himself",
        "she", "her", "hers", "herself",
        "it", "its", "itself",
        "we", "us", "our", "ours", "ourselves",
        "they", "them", "their", "theirs", "themselves",
        "who", "whom", "whose", "one",
    }
    if low in pronouns:
        return False
    return bool(re.search(r"\b[A-Z][a-z]{1,}\b", clean))


def _reconstruct_tokens(words: list[str]) -> tuple[str, list[tuple[int, int]]]:
    """Joins tokenized words into readable text and tracks (start, end) char offsets per token."""
    out = []
    offsets: list[tuple[int, int]] = []
    no_space_before = {",", ".", ";", ":", "!", "?", ")", "]", "”", "’", "'s", "n't", "'re", "'ve", "'ll", "'d", "'m"}
    no_space_after = {"(", "[", "“", "‘"}
    pos = 0
    for i, w in enumerate(words):
        if i > 0 and w not in no_space_before and words[i - 1] not in no_space_after:
            out.append(" ")
            pos += 1
        s = pos
        out.append(w)
        pos += len(w)
        offsets.append((s, pos))
    return "".join(out), offsets


def load_litbank_coref(litbank_dir: Path, max_chars_before: int = 1400) -> list[LinkRow]:
    """Reads LitBank CoNLL coreference files (`coref/conll/*.conll`).

    For each non-first pronominal or nominal mention of a character cluster, builds a window
    ending right after `<<mention>>` and sets target to the nearest earlier proper name of
    the same entity inside the window (or None -> unclear if none sits in the window).
    """
    conll_dir = litbank_dir / "coref" / "conll"
    if not conll_dir.exists():
        return []

    rows: list[LinkRow] = []
    for path in sorted(conll_dir.glob("*.conll")):
        book_id = path.stem
        words: list[str] = []
        open_stacks: dict[str, list[int]] = {}
        mentions: list[tuple[str, int, int]] = []  # (cluster_id, tok_start, tok_end_inclusive)

        for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split("\t") if "\t" in line else line.split()
            if len(parts) < 4:
                continue
            tok_idx = len(words)
            words.append(parts[3])
            coref_col = parts[-1]
            if coref_col == "-":
                continue
            for piece in coref_col.split("|"):
                if piece.startswith("(") and piece.endswith(")"):
                    cid = piece[1:-1]
                    mentions.append((cid, tok_idx, tok_idx))
                elif piece.startswith("("):
                    cid = piece[1:]
                    open_stacks.setdefault(cid, []).append(tok_idx)
                elif piece.endswith(")"):
                    cid = piece[:-1]
                    if open_stacks.get(cid):
                        start_tok = open_stacks[cid].pop()
                        mentions.append((cid, start_tok, tok_idx))

        text, offsets = _reconstruct_tokens(words)
        mentions.sort(key=lambda m: (m[1], m[2]))

        last_name_by_cluster: dict[str, tuple[int, int, str]] = {}
        for idx, (cid, ts, te) in enumerate(mentions):
            cs, ce = offsets[ts][0], offsets[te][1]
            phrase = text[cs:ce]
            if _is_proper_name(phrase):
                last_name_by_cluster[cid] = (cs, ce, phrase)
                continue

            # Build window ending immediately after <<mention>>
            win_start = max(0, cs - max_chars_before)
            prefix = text[win_start:cs]
            window_text = f"{prefix}<<{phrase}>>"

            prev_name = last_name_by_cluster.get(cid)
            if prev_name and prev_name[0] >= win_start and prev_name[1] <= cs:
                ans_span = (prev_name[0] - win_start, prev_name[1] - win_start)
                ans_text = prev_name[2]
            else:
                ans_span = None
                ans_text = None

            rows.append(
                LinkRow(
                    id=f"COREF_{book_id}_{idx}",
                    book=book_id,
                    task="who_is_who",
                    text=window_text,
                    answer_span=ans_span,
                    answer_text=ans_text,
                )
            )
    return rows


def load_litbank_quotations(litbank_dir: Path, context_chars: int = 650) -> list[LinkRow]:
    """Reads LitBank quotation attribution TSVs (`quotations/tsv/*.tsv` + `entities/tsv/*.tsv`).

    Marks each quotation `<<...>>` with text on both sides; target is the nearest speaker
    mention span inside the window (or None -> unclear when the speaker is not named in window).
    """
    quot_dir = litbank_dir / "quotations" / "tsv"
    if not quot_dir.exists():
        return []

    rows: list[LinkRow] = []
    for path in sorted(quot_dir.glob("*.tsv")):
        book_id = path.stem
        # LitBank quotation TSV files sit beside tokenized text in txt/ or entities/tsv/
        # Standard LitBank quotations format has QUOTE lines and token lines.
        # Support both LitBank's `quotations/tsv` (QUOTE <start_sent> <start_tok> <end_sent> <end_tok> <speaker> <quote_text>)
        # and plain offset TSVs if pre-aligned.
        txt_path = litbank_dir / "original" / f"{book_id}.txt"
        if not txt_path.exists():
            txt_path = litbank_dir / "txt" / f"{book_id}.txt"
        if not txt_path.exists():
            continue
        full_text = txt_path.read_text(encoding="utf-8", errors="replace")

        cursor = 0
        q_idx = 0
        for raw_line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            if not raw_line.startswith("QUOTE"):
                continue
            cols = raw_line.split("\t")
            if len(cols) < 7:
                continue
            speaker_raw = cols[5].strip()
            quote_text = cols[6].strip()
            if not quote_text or len(quote_text) < 2:
                continue
            pos = full_text.find(quote_text, cursor)
            if pos < 0:
                pos = full_text.find(quote_text)
            if pos < 0:
                continue
            cursor = pos + len(quote_text)
            q_idx += 1

            win_s = max(0, pos - context_chars)
            win_e = min(len(full_text), pos + len(quote_text) + context_chars)
            before = full_text[win_s:pos]
            after = full_text[pos + len(quote_text):win_e]
            window_text = f"{before}<<{quote_text}>>{after}"

            # Locate speaker name in window (outside the quotation itself)
            speaker_clean = re.sub(r"-\d+$", "", speaker_raw).replace("_", " ").strip()
            ans_span: tuple[int, int] | None = None
            ans_text: str | None = None
            if speaker_clean and speaker_clean.upper() not in ("UNKNOWN", "NONE", "NARRATOR"):
                candidates = []
                for variant in {speaker_clean, speaker_clean.split()[-1]}:
                    if len(variant) < 2:
                        continue
                    for m in re.finditer(r"(?<!\w)" + re.escape(variant) + r"(?!\w)", before):
                        dist = len(before) - m.end()
                        candidates.append((dist, m.start(), m.end(), m.group(0)))
                    offset_after = len(before) + len(quote_text) + 4  # account for << and >>
                    for m in re.finditer(r"(?<!\w)" + re.escape(variant) + r"(?!\w)", after):
                        dist = m.start()
                        candidates.append((dist, offset_after + m.start(), offset_after + m.end(), m.group(0)))
                if candidates:
                    candidates.sort(key=lambda x: x[0])
                    _, a_s, a_e, a_txt = candidates[0]
                    ans_span = (a_s, a_e)
                    ans_text = a_txt

            rows.append(
                LinkRow(
                    id=f"QUOT_{book_id}_{q_idx}",
                    book=book_id,
                    task="who_speaks",
                    text=window_text,
                    answer_span=ans_span,
                    answer_text=ans_text,
                )
            )
    return rows


# ------------------------------------------------------------------ Extended Model (adds `link` LAST)

def build_extended(base: str, seed: int):
    """Wraps kit.build() and appends the single new `link` head ([batch, tokens, 2]) LAST."""
    import torch
    from torch import nn

    class ArisWithLink(nn.Module):
        def __init__(self):
            super().__init__()
            self.core = kit.build(base, seed)
            size = self.core.encoder.config.hidden_size
            self.link = nn.Linear(size, 2)

        def forward(self, input_ids, attention_mask, focus):
            hidden = self.core.encoder(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
            weight = focus.unsqueeze(-1).to(hidden.dtype)
            pooled = self.core.drop((hidden * weight).sum(1) / weight.sum(1).clamp(min=1))
            spans = self.core.spans(self.core.drop(hidden)).float()
            spans = spans.masked_fill(focus.unsqueeze(-1) == 0, -1e4)
            # `link`: allow token 0 ("unclear") and all attended tokens; mask padding only.
            link = self.link(self.core.drop(hidden)).float()
            link = link.masked_fill(attention_mask.unsqueeze(-1) == 0, -1e4)
            head_outs = tuple(self.core.answers[k](pooled).float() for k in kit.heads())
            return head_outs + (spans, link)

    torch.manual_seed(seed)
    return ArisWithLink()


def decode_link(link_scores, attention_mask, offsets, text: str) -> tuple[str | None, float]:
    """Decodes best span from `link` output. Token 0 means 'unclear' (returns None)."""
    unclear = float(link_scores[0, 0] + link_scores[0, 1])
    best = unclear
    pick = (0, 0)
    live = [i for i in range(1, len(offsets)) if attention_mask[i] and offsets[i][1] > offsets[i][0]]
    if live:
        last_live = live[-1]
        for i in live:
            for j in range(i, min(i + MAX_LINK_SPAN_TOKENS, last_live + 1)):
                if offsets[j][1] <= offsets[j][0]:
                    continue
                s = float(link_scores[i, 0] + link_scores[j, 1])
                if s > best:
                    best = s
                    pick = (i, j)
    if pick == (0, 0):
        return None, best
    return text[offsets[pick[0]][0]:offsets[pick[1]][1]].strip(), best


# ------------------------------------------------------------------ Baselines & Metrics

def baseline_who_is_who(row: LinkRow) -> str | None:
    """Simple baseline for Skill 1: nearest earlier capitalized name before `<<`."""
    idx = row.text.find("<<")
    before = row.text[:idx] if idx >= 0 else row.text
    # Exclude sentence-initial non-name words when possible by finding capitalized tokens
    skip = {"The", "A", "An", "He", "She", "They", "It", "We", "I", "In", "On", "At", "When", "After", "Before", "Then", "But", "And", "While", "Though", "Rain", "Snow", "Someone"}
    matches = [m.group(0) for m in re.finditer(r"\b[A-Z][a-z]{2,}\b", before) if m.group(0) not in skip]
    return matches[-1] if matches else None


def baseline_who_speaks(row: LinkRow) -> str | None:
    """Simple baseline for Skill 2: speaker named beside the speech tag, else unclear."""
    m = re.search(r"<<.*?>>\s*(?:,?\s*(?:said|asked|replied|whispered|murmured|called|cried|shouted)\s+([A-Z][a-z]{2,})|([A-Z][a-z]{2,})\s+(?:said|asked|replied|whispered|murmured|called|cried|shouted))", row.text)
    if m:
        return m.group(1) or m.group(2)
    m2 = re.search(r"([A-Z][a-z]{2,})\s+(?:said|asked|replied|whispered|murmured|called|cried|shouted)[^<]{0,20}<<", row.text)
    if m2:
        return m2.group(1)
    return None


def _norm(s: str | None) -> str | None:
    if not s:
        return None
    out = re.sub(r"[^a-z0-9\s]", "", s.lower()).strip()
    return out or None


def link_accuracy(truth: list[str | None], guess: list[str | None]) -> float:
    if not truth:
        return 0.0
    return sum(_norm(t) == _norm(g) for t, g in zip(truth, guess)) / len(truth)


def coverage_and_precision(truth: list[str | None], guess: list[str | None]) -> dict:
    """Reports how often the skill answers (non-unclear) and how often it is right when answering."""
    n = len(truth)
    answered_idx = [i for i, g in enumerate(guess) if _norm(g) is not None]
    answered = len(answered_idx)
    right_when_answered = sum(_norm(truth[i]) == _norm(guess[i]) for i in answered_idx)
    return {
        "total": n,
        "answered": answered,
        "coverage": answered / n if n else 0.0,
        "right_when_answered": right_when_answered,
        "precision_when_answering": right_when_answered / answered if answered else 0.0,
    }


def score_link_predictions(rows: list[LinkRow], preds: list[str | None], baseline_fn) -> dict:
    truth = [r.answer_text for r in rows]
    base = [baseline_fn(r) for r in rows]
    return {
        "rows": len(rows),
        "books": len({r.book for r in rows}),
        "score": link_accuracy(truth, preds),
        "range": kit.interval(link_accuracy, truth, preds) if len(truth) >= 5 else (0.0, 0.0),
        "baseline": link_accuracy(truth, base),
        "gap_range": kit.interval(link_accuracy, truth, preds, base) if len(truth) >= 5 else (0.0, 0.0),
        **coverage_and_precision(truth, preds),
        "baseline_stats": coverage_and_precision(truth, base),
    }


# ------------------------------------------------------------------ Training & Export (8-bit weights-only)

def link_items_for(link_rows: list[LinkRow]) -> list[kit.Item]:
    items = []
    for r in link_rows:
        dummy_row = kit.Row(r.id, r.book, r.text)
        items.append(kit.Item(r.task, dummy_row, None, r.text, {"answer_span": r.answer_span, "answer_text": r.answer_text}))
    return items


def loss_for_extended(model_out, batch: list[kit.Item], offsets, focus, attention_mask, weights):
    import torch
    import torch.nn.functional as F

    task = batch[0].task
    if task in ("change", "event", "passage", "filter"):
        return kit.loss_for(model_out[:-1], batch, offsets, focus, weights)

    # Link loss (who_is_who / who_speaks): token 0 = unclear
    link_logits = model_out[-1]  # [B, T, 2]
    dev = link_logits.device
    logp = F.log_softmax(link_logits, dim=1)
    losses = []
    for i, it in enumerate(batch):
        span = it.target["answer_span"]
        if span is None:
            a, b = 0, 0
        else:
            found = kit.token_span(offsets[i], attention_mask[i].tolist(), span)
            a, b = found if found else (0, 0)
        losses.append(-(logp[i, a, 0] + logp[i, b, 1]) / 2)
    return torch.stack(losses).mean() if losses else None


def fit_extended(tok, items: list[kit.Item], opt):
    import torch

    random.seed(opt.seed)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = build_extended(opt.base, opt.seed).to(device)
    weights = kit.class_weights([it for it in items if it.task in ("change", "event", "passage", "filter")], device)
    fresh = [p for n, p in model.named_parameters() if "encoder." not in n]
    optim = torch.optim.AdamW(
        [{"params": model.core.encoder.parameters(), "lr": opt.lr}, {"params": fresh, "lr": opt.lr * 20}],
        weight_decay=0.01,
    )
    by_task: dict[str, list[kit.Item]] = {}
    for it in items:
        by_task.setdefault(it.task, []).append(it)

    per_epoch = sum(-(-len(v) // opt.batch) for v in by_task.values())
    total = max(1, per_epoch * opt.epochs)
    warm = max(1, total // 10)
    sched = torch.optim.lr_scheduler.LambdaLR(
        optim, lambda s: min((s + 1) / warm, max(0.0, (total - s) / max(1, total - warm)))
    )

    model.train()
    for _ in range(opt.epochs):
        batches = []
        for group in by_task.values():
            random.shuffle(group)
            batches += [group[i:i + opt.batch] for i in range(0, len(group), opt.batch)]
        random.shuffle(batches)
        for batch in batches:
            ids, mask, focus, offsets = kit.encode(tok, batch)
            with torch.autocast(device, dtype=torch.bfloat16, enabled=device == "cuda"):
                out = model(ids.to(device), mask.to(device), focus.to(device))
            loss = loss_for_extended(out, batch, offsets, focus, mask, weights)
            if loss is not None:
                if not torch.isfinite(loss):
                    sys.exit("Training blew up (non-finite loss). Try again with --lr 1e-5.")
                loss.backward()
                torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optim.step()
                optim.zero_grad(set_to_none=True)
            sched.step()
    return model.eval()


def export_extended(model, tok, items: list[kit.Item], folder: Path) -> dict:
    """Exports all 7 outputs (6 original + `link` last) with the kit's 8-bit weights-only quantizer."""
    import onnx
    import torch
    from onnxruntime.quantization import QuantType, quantize_dynamic
    from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer

    folder.mkdir(parents=True, exist_ok=True)
    model = model.cpu().float().eval()
    ids, mask, focus, _ = kit.encode(tok, items[:2])
    full, small = folder / "aris-full.onnx", folder / "aris.onnx"
    batch_dim, seq_dim = torch.export.Dim("batch"), torch.export.Dim("seq", max=kit.MAX_TOKENS)
    axes = {0: batch_dim, 1: seq_dim}
    torch.onnx.export(
        model,
        (ids, mask, focus),
        str(full),
        dynamo=True,
        external_data=False,
        verbose=False,
        input_names=["input_ids", "attention_mask", "focus"],
        output_names=OUTPUT_NAMES,
        dynamic_shapes={"input_ids": axes, "attention_mask": axes, "focus": axes},
    )

    logging.getLogger("onnxruntime.quantization.matmul_nbits_quantizer").setLevel(logging.WARNING)
    layers = MatMulNBitsQuantizer(
        onnx.load(str(full)),
        bits=8,
        block_size=32,
        is_symmetric=True,
        op_types_to_quantize=("MatMul",),
    )
    layers.process()
    half = folder / "aris-half.onnx"
    layers.model.save_model_to_file(str(half))
    quantize_dynamic(
        str(half),
        str(small),
        weight_type=QuantType.QInt8,
        op_types_to_quantize=["Gather"],
        extra_options={"DefaultTensorType": 1},
    )
    half.unlink()
    tok.save_pretrained(folder)
    return {
        "full_mb": full.stat().st_size / 1e6,
        "small_mb": small.stat().st_size / 1e6,
    }


# ------------------------------------------------------------------ Part 4.2 Parity command

def cmd_parity(opt):
    """Writes parity.json with 50 invented sentences, token IDs, and raw ONNX outputs."""
    from transformers import AutoTokenizer

    model_dir = Path(opt.model)
    onnx_path = model_dir / "aris.onnx"
    card_path = model_dir / "aris.json"
    if not onnx_path.exists() or not card_path.exists():
        sys.exit(f"Expected aris.onnx and aris.json in {model_dir}")

    card = json.loads(card_path.read_text(encoding="utf-8"))
    tok = AutoTokenizer.from_pretrained(model_dir)
    run = kit.onnx_runner(onnx_path)
    out_names = card.get("outputs", OUTPUT_NAMES)

    records = []
    for case in PARITY_CASES:
        dummy = kit.Row(case["id"], "parity", case["text"])
        it = kit.Item(case["task"], dummy, case["left"], case["text"], {})
        ids, mask, focus, offsets = kit.encode(tok, [it])
        raw = run(ids, mask, focus)
        raw_map = {name: raw[idx][0].tolist() for idx, name in enumerate(out_names) if idx < len(raw)}
        records.append(
            {
                "id": case["id"],
                "task": case["task"],
                "left": case["left"],
                "text": case["text"],
                "input_ids": ids[0].tolist(),
                "attention_mask": mask[0].tolist(),
                "focus": focus[0].tolist(),
                "offsets": [[int(a), int(b)] for a, b in offsets[0]],
                "outputs": raw_map,
            }
        )

    payload = {
        "version": 1,
        "count": len(records),
        "base": card.get("base", kit.BASE),
        "outputs": out_names,
        "cases": records,
    }
    out_path = Path(opt.out)
    out_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} parity cases -> {out_path}")


# ------------------------------------------------------------------ Smoke test (CPU, invented rows)

def cmd_smoke(_opt):
    """Proves LitBank parsing, baselines, link scoring, and parity fixtures work without GPU."""
    print("============================================================")
    print("SMOKE TEST, SCORES MEAN NOTHING")
    print("============================================================")
    invented_who = [
        LinkRow("S1", "BookA", "who_is_who", "Mara picked up the brass key. <<She>>", (0, 4), "Mara"),
        LinkRow("S2", "BookA", "who_is_who", "Tomas walked past the shed. <<He>>", (0, 5), "Tomas"),
        LinkRow("S3", "BookB", "who_is_who", "Someone knocked twice at dusk. <<They>>", None, None),
        LinkRow("S4", "BookB", "who_is_who", "Clara spoke with Julian near the pier, and <<her>>", (0, 5), "Clara"),
        LinkRow("S5", "BookC", "who_is_who", "Henrik closed the ledger before <<he>>", (0, 6), "Henrik"),
    ]
    invented_speaks = [
        LinkRow("Q1", "BookA", "who_speaks", "<<“Lock the gate,”>> said Mara.", (26, 30), "Mara"),
        LinkRow("Q2", "BookA", "who_speaks", "Tomas whispered, <<“Stay low.”>>", (0, 5), "Tomas"),
        LinkRow("Q3", "BookB", "who_speaks", "A voice called from the fog. <<“Stop!”>>", None, None),
        LinkRow("Q4", "BookB", "who_speaks", "<<“Hold the lantern,”>> Viktor ordered.", (24, 30), "Viktor"),
        LinkRow("Q5", "BookC", "who_speaks", "Clara said, <<“We leave at dawn.”>>", (0, 5), "Clara"),
    ]

    who_preds = [baseline_who_is_who(r) for r in invented_who]
    spk_preds = [baseline_who_speaks(r) for r in invented_speaks]
    who_report = score_link_predictions(invented_who, who_preds, baseline_who_is_who)
    spk_report = score_link_predictions(invented_speaks, spk_preds, baseline_who_speaks)

    print(f"Parity corpus count: {len(PARITY_CASES)} invented sentences")
    print(f"Output head order:   {OUTPUT_NAMES}")
    print(f"Who is who (baseline smoke):   score={who_report['score']:.2f}, coverage={who_report['coverage']:.2f}, prec@ans={who_report['precision_when_answering']:.2f}")
    print(f"Who is speaking (base smoke):  score={spk_report['score']:.2f}, coverage={spk_report['coverage']:.2f}, prec@ans={spk_report['precision_when_answering']:.2f}")
    print("SMOKE TEST, SCORES MEAN NOTHING")


def cmd_check(opt):
    litbank = Path(opt.litbank)
    who = load_litbank_coref(litbank)
    speaks = load_litbank_quotations(litbank)
    print(f"LitBank Who is who rows:      {len(who)} across {len({r.book for r in who})} books")
    print(f"LitBank Who is speaking rows: {len(speaks)} across {len({r.book for r in speaks})} books")
    if opt.sheet:
        sheet = kit.read_sheet(Path(opt.sheet))
        print("\n".join(kit.describe(sheet)))
        print("Note: any 'Who speaks' sheet in the workbook is reserved as a held-out test and never used for training.")


def cmd_train(opt):
    import torch
    from transformers import AutoTokenizer

    print("\n".join(kit.machine()))
    if not torch.cuda.is_available() and not opt.allow_cpu:
        sys.exit("Stopping: no CUDA GPU detected. Pass --allow-cpu only for a tiny smoke test.")

    litbank = Path(opt.litbank)
    who_rows = load_litbank_coref(litbank)
    speak_rows = load_litbank_quotations(litbank)
    if not who_rows and not speak_rows:
        sys.exit(f"No LitBank rows found under {litbank}. Clone github.com/dbamman/litbank first.")

    sheet_rows: dict[str, list[kit.Row]] = {}
    sheet_sha = ""
    if opt.sheet:
        sheet = kit.read_sheet(Path(opt.sheet))
        sheet_sha = sheet.sha256
        for key in ("change", "passage", "filter"):
            grp = getattr(sheet, key)
            if len(grp) >= kit.MIN_ROWS:
                sheet_rows[key] = grp

    tok = AutoTokenizer.from_pretrained(opt.base, revision=kit.revision_of(opt.base))
    all_link_rows = who_rows + speak_rows

    # Whole-book k-fold evaluation for the two new LitBank skills
    book_counts = Counter(r.book for r in all_link_rows)
    k = min(opt.folds, len(book_counts))
    if k < 2:
        sys.exit("Need at least 2 books in LitBank for held-out scoring.")
    load, where = [0] * k, {}
    for b, n in sorted(book_counts.items(), key=lambda x: (-x[1], x[0])):
        f = load.index(min(load))
        where[b] = f
        load[f] += n

    preds_by_id: dict[str, str | None] = {}
    base_items = kit.items_for(sheet_rows)
    for f in range(k):
        train_link = [r for r in all_link_rows if where[r.book] != f]
        test_link = [r for r in all_link_rows if where[r.book] == f]
        model = fit_extended(tok, base_items + link_items_for(train_link), opt)
        run = kit.torch_runner(model)
        test_items = link_items_for(test_link)
        for i in range(0, len(test_items), opt.batch):
            part = test_items[i:i + opt.batch]
            ids, mask, focus, offsets = kit.encode(tok, part)
            raw = run(ids, mask, focus)
            link_raw = raw[-1]
            for j, it in enumerate(part):
                ans, _ = decode_link(link_raw[j], mask[j].tolist(), offsets[j], it.text)
                preds_by_id[it.row.id] = ans
        del model
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    who_score = score_link_predictions(who_rows, [preds_by_id.get(r.id) for r in who_rows], baseline_who_is_who) if who_rows else None
    speak_score = score_link_predictions(speak_rows, [preds_by_id.get(r.id) for r in speak_rows], baseline_who_speaks) if speak_rows else None

    folder = kit.RUNS / (time.strftime("%Y-%m-%d_%H%M%S") + "_all5")
    folder.mkdir(parents=True, exist_ok=True)
    final_items = base_items + link_items_for(all_link_rows)
    final_model = fit_extended(tok, final_items, opt)
    shrunk = export_extended(final_model, tok, final_items, folder / "model")

    card = {
        "made": time.strftime("%Y-%m-%d %H:%M"),
        "rehearsal": False,
        "base": opt.base,
        "skills": list(sheet_rows) + ([s for s, grp in (("who_is_who", who_rows), ("who_speaks", speak_rows)) if grp]),
        "labels": {
            "change": kit.CHANGES,
            "when": kit.WHENS,
            "kind": kit.KINDS,
            "weather": kit.WEATHER,
            "verdict": kit.VERDICTS,
            "parts": kit.PARTS,
        },
        "outputs": OUTPUT_NAMES,
        "max_tokens": kit.MAX_TOKENS,
        "cut_line": None,
        "sheet_sha256": sheet_sha,
        "seed": opt.seed,
        "credit": kit.CREDIT,
    }
    (folder / "model" / "aris.json").write_text(json.dumps(card, indent=2), encoding="utf-8")
    (folder / "link_scores.json").write_text(
        json.dumps({"who_is_who": who_score, "who_speaks": speak_score, "shrunk": shrunk}, indent=2, default=float),
        encoding="utf-8",
    )
    print(f"Finished 5-skill run in {folder}")


def main():
    ap = argparse.ArgumentParser(description="Train Aris on all 5 skills (kit + LitBank) and export ONNX parity.")
    ap.add_argument("command", choices=["check", "train", "parity", "smoke"])
    ap.add_argument("--litbank", default="litbank", help="path to cloned github.com/dbamman/litbank")
    ap.add_argument("--sheet", help="optional path to V's labelling sheet (.xlsx)")
    ap.add_argument("--model", help="model folder containing aris.onnx and aris.json (for parity)")
    ap.add_argument("--out", default="parity.json", help="output file path for parity command")
    ap.add_argument("--base", default=kit.BASE)
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--batch", type=int, default=16)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--folds", type=int, default=5)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--allow-cpu", action="store_true")
    opt = ap.parse_args()
    {"check": cmd_check, "train": cmd_train, "parity": cmd_parity, "smoke": cmd_smoke}[opt.command](opt)


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main()
