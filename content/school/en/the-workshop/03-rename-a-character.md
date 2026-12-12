---
title: Rename a character
blurb: Give a Covenant character a name you accepted, everywhere it stands in the book, and take it back with one Undo.
---
Changing a character's name by hand means finding every place it stands, in every chapter. When the name you want is saved in the Workshop, Beuk finds those places for you and lets you choose which ones change.

## Steps
1. Generate a batch of names and accept one. On its saved card, press **Rename a character to this…**. The button is there whenever your Covenant has at least one character.
   say: Generate a batch of names and accept one. On its saved card, press Rename a character to this. The button is there whenever your Covenant has at least one character.
   do: tab "Workshop"; wait 1; click "Generate"; wait 1; click "Accept"; wait 1; click "Rename a character to this…"; wait 1
2. **Rename in the manuscript** opens on the first character in your Covenant; choose another under **Character**. **Looking for** lists the character's name and every name the Covenant says it is also called. In the sample, that is Mara, also called Miss Vane. **Found as** shows each way the name is written in the book, with a count.
   say: Rename in the manuscript opens on the first character in your Covenant, and you can choose another under Character. Looking for lists the character's name, and every name the Covenant says it's also called. In the sample, that's Mara, who is also called Miss Vane. Found as shows each way the name is written in the book, with a count.
   do: show "Looking for"; show "Found as"
3. Below is every place a name stands as a whole word, in chapter titles, subtitles and text, with the words around it. All are ticked. Untick any place you want to keep, or use **Tick all** and **Untick all**. Tick **Also change the character's name in the Covenant** if the entry should change too.
   say: Below is every place one of those names stands as a whole word, in chapter titles, subtitles and text, with the words around it. Every place starts ticked. Untick the ones you want to keep, or use Tick all and Untick all. And tick the last box if the Covenant entry should change too.
   do: show "Tick all"
4. Press **Rename**, which shows how many places will change. Each name found in capitals or in lower case gets the new name in the same case. History saves the book first, as **Before a rename from the Workshop**, and the message that follows has an **Undo**.
   say: Press Rename. The button shows how many places will change. A name written in capitals, or in lower case, gets the new name in the same case. History saves the book first, as Before a rename from the Workshop, and the message that follows has an Undo.
   do: click "Rename ("; wait 1; show "Renamed in the manuscript"

## Takeaway
Read the list before you press Rename. A name in a title, a nickname or a line of dialogue may be one you want to keep.
