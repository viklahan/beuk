---
title: Make the Kindle file
blurb: Export with the Amazon KDP preset, check it, and preview it the way a Kindle will show it.
guide: platform-presets
---
KDP takes an EPUB, as long as it meets Amazon's Kindle Publishing Guidelines. Make that file from the same manuscript as every other edition, then look at it through Amazon's own previewer before you upload.

## Steps
1. Open **Export**, then **E-book (EPUB)**. Under **EPUB 3.2 — Platform Presets**, choose **Amazon KDP**. The download button becomes **Download for Amazon KDP**, and the file is named for the preset, as in `your-book-kdp.epub`. Beuk builds the file on its server, so you need to be signed in and online to download it.
   say: Open Export, then E-book. Under the platform presets, choose Amazon KDP. The download button now says Download for Amazon KDP, and the file's name ends in K D P. Beuk builds the file on its server, so you need to be signed in and online to download it.
   do: click "Export"; wait 1; click "E-book (EPUB)"; wait 1; click "Amazon KDP"; wait 1; show "Download for Amazon KDP"
2. Read the preset's notes. The Amazon KDP preset adds an OPF guide (cover, contents, start of text) so older Kindle devices open the book in the right place. Beuk never invents a store identifier: KDP assigns its own when the file arrives.
   say: Read the preset's notes. It adds a guide to the package, pointing to the cover, the contents and the start of the text, so older Kindle devices open the book in the right place. Beuk never invents a store identifier. KDP assigns its own when the file arrives.
   do: show "Adds an OPF guide"
3. Choose **Validate This Book** with Amazon KDP still selected, so the check reads the package you will upload. Fix errors first, then warnings. This check reads the package's structure; the full EPUBCheck runs on Beuk's server, from **Store-ready?**.
   say: Choose Validate This Book with Amazon KDP still selected, so the check reads the package you will upload. Fix errors first, then warnings. This check reads the package's structure. The full EPUBCheck runs on Beuk's server, from Store-ready.
   do: click "Validate This Book"; wait 2
4. Open the file in **Kindle Previewer**, Amazon's free desktop app for Windows and macOS. Page through it as a Kindle e-reader, a tablet and a phone will show it, and look hard at images, lists and tables. KDP also offers an **Online Previewer**, with a different look and fewer display options.
   say: Open the file in Kindle Previewer, Amazon's free desktop app for Windows and Mac. Page through it as a Kindle e-reader, a tablet and a phone will show it, and look hard at images, lists and tables. KDP also offers an online previewer, with fewer display options.

## Takeaway
Upload the file you previewed, not a fresh export: then what you checked is what readers get.

## Sources
- KDP: [What file formats are supported for eBook manuscripts?](https://kdp.amazon.com/en_US/help/topic/G200634390)
- KDP: [Kindle Previewer](https://kdp.amazon.com/en_US/help/topic/G202131170)

Checked against KDP's help pages on 3 December 2026.
