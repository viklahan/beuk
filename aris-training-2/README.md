# Aris training kit — Part 2 (LitBank skills + parity export)

**Keep this folder outside the public Beuk repository.** Do not commit it.

This folder extends V's training kit (`aris_train.py`, `score_planted.py`, `requirements.txt`) with two LitBank-trained skills in the **same single ONNX file** so writers only ever download once:

1. **Who is who** (coreference): window ends right after `<<mention>>`; target is the nearest earlier proper name of the same person, or token `0` ("unclear").
2. **Who is speaking** (quotation attribution): quotation marked `<<...>>` with text on both sides; target is the speaker mention inside the window, or token `0` ("unclear").

All six original outputs stay in exact order (`change`, `kind`, `weather`, `verdict`, `when`, `spans`), with one new head appended last: `link` (`[batch, tokens, 2]`).

## Rules honoured here

- Imports `aris_train.py` directly; keeps the pinned ModernBERT-base commit (`8949b909ec900327062f0ebf497f51aef5e6f0c8`), whole-book folds, and 8-bit weights-only quantization (`MatMulNBitsQuantizer` + `Gather`).
- Never uses BookNLP weights.
- Never trains on V's `"Who speaks"` test sheet.
- Reports score, 95% bootstrap interval, simple baseline, gap range, **coverage** (how often she answers), and **precision when answering**.

## Commands (on Legion, Windows + RTX 3080 16 GB)

```powershell
# 1. Clone LitBank (CC BY 4.0) beside this folder
git clone https://github.com/dbamman/litbank.git

# 2. Check LitBank + labelling sheet counts
python aris_train_2.py check --litbank .\litbank --sheet ".\your labelling sheet.xlsx"

# 3. Train all five skills on GPU and shrink to 8-bit weights-only aris.onnx
python aris_train_2.py train --litbank .\litbank --sheet ".\your labelling sheet.xlsx"

# 4. Generate parity.json (50 invented sentences) for the browser runner test
python aris_train_2.py parity --model .\runs\<run>\model --out parity.json

# 5. Quick CPU smoke check (SMOKE TEST, SCORES MEAN NOTHING)
python aris_train_2.py smoke
```

## Note on the design

The `link` head design (one `[tokens, 2]` start/end head with token `0` = unclear shared across coreference and quotation attribution) is **untested on real LitBank training runs** until V runs step 3 on Legion. If `who_is_who` and `who_speaks` interfere with each other when sharing one 2-column head, splitting `link` into two 2-column pairs (`coref_link`, `quote_link`) or prepending a 1-token task prefix (`"coref:"` / `"speaker:"`) is the cleanest next experiment.
