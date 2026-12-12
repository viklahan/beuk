# Agora Part 1b (Studio 2.0) — Wiring Diffs

Per hand-off rules, `studio/package.json` was **not** modified directly.
Apply the unified diff below when wiring Agora Part 1b dependencies into Studio 2.0.

> Compatibility note: stock `yjs@13.6.33` and `@tiptap/y-tiptap@3.0.10` remain untouched.
> `@hocuspocus/provider@4.8.0` and `@tiptap/extension-collaboration-caret@3.32.0` work cleanly alongside them.
> Until these two packages are installed, `studio/src/agora/transport.ts` and `studio/src/agora/presence.ts`
> provide a full zero-extra-dependency multiplexed WebSocket + ProseMirror caret/tint implementation matching
> the exact Part 1a server protocol and visual spec.

---

## 1. `studio/package.json`

```diff
--- a/studio/package.json
+++ b/studio/package.json
@@ -22,6 +22,8 @@
   "dependencies": {
+    "@hocuspocus/provider": "4.8.0",
     "@tiptap/core": "3.26.2",
     "@tiptap/extension-collaboration": "3.26.2",
+    "@tiptap/extension-collaboration-caret": "3.32.0",
     "@tiptap/pm": "3.26.2",
     "@tiptap/y-tiptap": "3.0.10",
     "lucide-react": "1.12.0",
```

---

## 2. Optional Wordmark Asset

Drop the official Agora wordmark image at:

```
public/assets/agora-wordmark.png
```
(or `client/assets/agora-wordmark.png` served at `/assets/agora-wordmark.png`).

`studio/src/agora/wordmark.tsx` renders `<img src="/assets/agora-wordmark.png" alt="Agora" />`
and gracefully falls back to clean EB Garamond serif `"Agora"` typography if the asset is absent.
No hand-drawn logo is included.
