# Agora Part 1 (Studio 2.0) — Wiring Notes

Studio 2.0 requires **no extra npm packages** for Agora Part 1:

- `studio/src/agora/transport.ts` speaks the native multiplexed JSON WebSocket protocol implemented by `src/agora/wsServer.ts` and `src/agora/hub.ts`, sharing exact wire types from `src/book/agoraWire.ts` (`@book/agoraWire.js`).
- `studio/src/agora/presence.ts` renders remote carets, name labels, and faint non-locking paragraph tints directly in ProseMirror using Beuk's existing tokens.
- Stock `yjs` and `@tiptap/y-tiptap` remain completely untouched.

See `src/agora/WIRING.md` for the exact diff that removes the unused packages from `studio/package.json`.

---

## Optional Wordmark Asset

Drop the official Agora wordmark image at:

```
public/assets/agora-wordmark.png
```
(or `client/assets/agora-wordmark.png` served at `/assets/agora-wordmark.png`).

`studio/src/agora/wordmark.tsx` renders `<img src="/assets/agora-wordmark.png" alt="Agora" />`
and gracefully falls back to clean EB Garamond serif `"Agora"` typography if the asset is absent.
No hand-drawn logo is included.
