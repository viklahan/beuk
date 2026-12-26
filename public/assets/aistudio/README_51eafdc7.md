# Train Aris on your own computer

Nothing you write leaves this computer. Setup downloads the tools, and the first run downloads the free base model.

## Once

1. Unzip this folder somewhere with about 10 GB free.
2. Save your labelling sheet into the folder. Keep only one copy there.
3. Double-click **1 setup**. It needs Python 3.12 and says so if it is missing. At the end it should name your graphics card.
4. Double-click **2 rehearse**. It trains on made-up labels to prove the machine works. Ignore its scores.

## Each time you have labels

1. Close the sheet in Excel.
2. Double-click **3 check my labels**. It lists typos and gaps, and how often your two readers agree.
3. Double-click **4 train**. A skill trains once it has 100 labelled rows.
4. Open the newest folder in `runs` and read `report.md`.

Aris is always scored on books she never trained on. The report says whether she beats simple word counting, and whether more labels would help.

To try a sentence, open a terminal here and run:

    venv\Scripts\python aris_train.py try "Mara dropped the key and sat down."

## What it does not do yet

- It trains three skills: what changed, passage type and filter words. "Who is who" and "who is speaking" learn from the free LitBank set and need their own step.
- `score_planted.py` marks Aris against your planted errors, once Aris can read a whole chapter and raise flags.

## Credits

Training text includes LitBank (github.com/dbamman/litbank), CC BY 4.0. The base model is ModernBERT-base by Answer.AI and LightOn, Apache 2.0.
