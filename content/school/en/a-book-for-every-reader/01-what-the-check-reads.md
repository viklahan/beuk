---
title: What the check reads
blurb: Beuk's Check Accessibility, the eight things it looks at, and what a clean result changes in the file.
guide: check-your-book
---
An accessible ebook is one a reader can use however they read: by eye, by ear through a screen reader, or by jumping from heading to heading. For EPUB the rules are the W3C's EPUB Accessibility 1.1, which builds on the Web Content Accessibility Guidelines (WCAG). The standard asks for WCAG Level A at the least and strongly recommends Level AA. Beuk checks the parts a browser can check, on the exact file you are about to ship.

## Steps
1. Open **Export**, then **E-book (EPUB)**, and pick the preset you'll ship. The check reads that preset's package, the same files the download zips.
   say: Open Export, then E-book, and pick the preset you will ship. The check reads that preset's package, the same files the download zips.
   do: click "Export"; wait 1; click "E-book (EPUB)"; wait 1; click "Amazon KDP"; wait 1
2. Choose **Check Accessibility**. It looks at eight things: picture descriptions, heading order, whether the navigation reaches every section, the landmarks, link text, the book's language, its title and author, and whether the contents follow the reading order.
   say: Choose Check Accessibility. It looks at eight things: picture descriptions, heading order, whether the navigation reaches every section, the landmarks, link text, the book's language, its title and author, and whether the contents follow the reading order.
   do: show "Check Accessibility"
3. Each finding names the section and says what to change, with a button that takes you to the section itself or to **Project Settings**. Fix it, then run the check again.
   say: Each finding names the section and says what to change, with a button that takes you to the section itself, or to Project Settings. Fix it, then run the check again.
4. When nothing is found, the file says so. Beuk adds a conformance claim to the package's metadata, *EPUB Accessibility 1.1 - WCAG 2.1 Level AA*, and only on a clean check of that exact package. It is a claim, never a certificate: a check in the browser can't judge everything WCAG asks, such as whether a description is a good one.
   say: When nothing is found, the file says so. Beuk adds a conformance claim to the package's metadata, and only on a clean check of that exact package. It is a claim, never a certificate. A check in the browser can't judge everything WCAG asks, such as whether a description is a good one.

## Takeaway
A clean check means the things a machine can see are in place. Whether the words are right is still yours to judge.

## Sources
- W3C: [EPUB Accessibility 1.1](https://www.w3.org/TR/epub-a11y-11/)
- W3C: [Web Content Accessibility Guidelines (WCAG) 2.2](https://www.w3.org/TR/WCAG/)

Checked against the W3C's pages on 11 December 2026.
