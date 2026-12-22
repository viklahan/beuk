BYOK stands for *bring your own key*. Connect a key from an AI provider you choose, and Beuk's writing desk gains tools that draft, rewrite and check your pages. It is off until you switch it on, and Beuk works in full without it.

### Where it works in the studio

Three places in the studio use AI, all of them on your key, and none of them until you ask:

- **Chapter Content, the / menu.** Type **/** on an empty line to write a beat, continue the story, fill a gap, or summarize the section. One call each. It sends the text around your cursor in that section (for a summary, the section), the book's title, your series covenant, and the beat you typed.
- **Chapter Content, a selection.** Highlight a passage to rewrite, expand, or condense it. One call each. It sends the passage, the text around it, the book's title, and your series covenant.
- **The top bar, Editorial read.** One call for each section with words in it. Each sends that section, the book's title, your series covenant, and the running notes on the sections before it. Counting is done by Beuk's own code, not by the model.

Your series covenant travels as each entry's name, kind, description, facts and the opening of its notes, up to 6,000 characters in all. A book that belongs to no series sends no entries.

**Everything else in Beuk works without your key.** The Workshop's name and idea generators, Insights, Find and replace, the covenant's own checks, typesetting, preview, covers, and every export make no AI call at all.

### You always know when your key is in use

- **Before:** the menu names the key and the model it will use.
- **During:** *Using your key* shows in the top bar, and the words appear as they are written. **Stop** ends the call (**Abandon**, in an editorial read).
- **After:** each draft says which key and model wrote it, and **what was sent** opens the exact words that left Beuk. Your [account page](/account#ai-key) lists your latest calls.

### What it will never do

- **Never start on its own.** No nudges, no underlines, no pop-ups. If you don't call it, it isn't there.
- **Never touch your manuscript by itself.** A draft waits as pale text on the page. Nothing enters the book until you click **Insert**, one passage at a time.
- **Never set your type.** Formatting, styles and EPUB checks belong to Beuk's own engines.

### Your key, step by step

You enter your key once, under [Your AI key](/account#ai-key) on your account page, and every tool on this page uses it. Beuk tests it on the spot, encrypts it on its servers, and never shows more than its last four characters again. An API key is a password for machines: a long string your provider gives you, so that Beuk can call them *as you*, on your account, at your rates.

**OpenRouter: one key, hundreds of models.**

1. Create an account at [openrouter.ai](https://openrouter.ai) and add a little credit.
2. Open [Keys](https://openrouter.ai/settings/keys), create a key, and give it a **credit limit**.
3. Copy it (you see it once) and paste it under [Your AI key](/account#ai-key) with provider *OpenRouter*. A default model is set for you, and you can choose another.

**Anthropic: Claude, directly.**

1. Sign in at [platform.claude.com](https://platform.claude.com), add billing, and create a key under *API keys*.
2. Paste it under [Your AI key](/account#ai-key) with provider *Anthropic*. Choosing a model is optional.

**Google Gemini, or another OpenAI-compatible service.**

1. For Gemini, get a key at [AI Studio](https://aistudio.google.com/apikey).
2. Paste it under [Your AI key](/account#ai-key) with provider *OpenAI-compatible*, base URL `https://generativelanguage.googleapis.com/v1beta/openai`, and a current Gemini model. Here the model is required, not optional.

**When a call is refused,** the provider's own words show where you made it:

- *Invalid key*: keys are shown once and copied imperfectly. Create a fresh one and paste it again.
- *Out of credit*: top up at your provider. Beuk cannot see your balance.
- *Rate limited*: wait a moment and retry. The limit is your provider's, not Beuk's.
- *Model not found*: test the key on your account page and pick a model your provider currently serves.

### Asked and answered

**What does it cost?**

From Beuk: nothing. Your provider bills your key per call. A draft is one call, and an editorial read is one call per section. We don't quote their prices, because we'd be guessing; your provider's console knows.

**Is my key safe? Can I take it back?**

It is encrypted on Beuk's servers, never logged, never backed up (so you re-enter it after a restore), and wiped if you delete your account. Remove it from your account page whenever you like. That stops Beuk; revoking it at your provider stops everyone.

**Does Beuk train on my book?**

No. When you use these tools, your working text goes to the provider *you* chose, under your key and their terms. Check those terms for how they handle API data.

**What exactly leaves the page?**

Only what the call needs, as listed above for each tool. Never your whole library, never your account. **What was sent** shows you the exact words of every draft.

**What do I tell Amazon when it asks about AI?**

Beuk records every passage you insert: the section, the action, how much text, which model, and whether you edited it.

**Why did the editorial read throw a finding away?**

A defect it cannot quote from your pages does not exist. When the model offers a criticism without the verbatim words, Beuk rejects it and tells you how many it rejected.

**What happens when I turn it off?**

The menus vanish and no call is made. Your key stays on your account until you remove it, and the record of what you inserted stays too.

**Which provider should I pick?**

Whichever you'd trust with your pages. One OpenRouter key opens many models, an Anthropic key goes direct, and any OpenAI-compatible service works with its base URL and a model name.
