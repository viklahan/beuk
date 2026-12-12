---
title: The label on the package
blurb: The accessibility metadata EPUB asks for, the summary you can write yourself, and when the conformance claim is stamped.
guide: platform-presets
---
A catalogue can tell a reader how a book can be read before they buy it, if the file says so. EPUB Accessibility 1.1 asks every EPUB to carry accessibility metadata in its package. Beuk writes it into every export, whichever preset you pick, from what is actually in the package.

## Steps
1. Three entries are required by the standard: the access modes (how the content is perceived, such as text, or visual for pictures), the accessibility features (such as structural navigation and a table of contents), and the hazards (such as flashing, motion simulation or sound). Beuk writes all three; its packages declare no hazards.
   say: Three entries are required by the standard: the access modes, meaning how the content is perceived, such as text, or visual for pictures. The accessibility features, such as structural navigation and a table of contents. And the hazards, such as flashing, motion simulation or sound. Beuk writes all three, and its packages declare no hazards.
2. Two more are recommended: the access mode that is enough to read the whole book, and a summary in plain words. Beuk writes both. For a book read as text, the sufficient mode is text.
   say: Two more are recommended: the access mode that is enough to read the whole book, and a summary in plain words. Beuk writes both. For a book read as text, the sufficient mode is text.
3. The summary is yours to write, or to leave. In **Project Settings**, the optional accessibility summary goes into the package as you write it. Leave it blank and Beuk writes a truthful one from the book itself, shown in the empty field. The standard asks that the summary complements the other metadata rather than repeating it.
   say: The summary is yours to write, or to leave. In Project Settings, the optional accessibility summary goes into the package as you write it. Leave it blank, and Beuk writes a truthful one from the book itself, shown in the empty field. The standard asks that the summary adds to the other metadata, rather than repeating it.
   do: click "Project Settings"; wait 1
4. The conformance claim is the last line of the label. The standard gives it a fixed form, naming the EPUB Accessibility version and the WCAG version and level. Beuk stamps it only when **Check Accessibility** is clean on the package that ships; while any finding stands, the package makes no claim.
   say: The conformance claim is the last line of the label. The standard gives it a fixed form, naming the EPUB Accessibility version, and the WCAG version and level. Beuk stamps it only when the accessibility check is clean on the package that ships. While any finding stands, the package makes no claim.

## Takeaway
The label is only worth what's behind it: write a summary a reader can rely on.

## Sources
- W3C: [EPUB Accessibility 1.1, Package metadata and Conformance reporting](https://www.w3.org/TR/epub-a11y-11/)
- DAISY Knowledge Base: [accessibilityFeature](https://kb.daisy.org/publishing/docs/metadata/schema.org/accessibilityFeature.html), whose values include structuralNavigation and tableOfContents

Checked against the W3C's and DAISY's pages on 11 December 2026.
