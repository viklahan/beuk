# Wiring needed in protected files for Part 3

Per handover rule 4, these three protected files were not edited directly. Apply the diffs below when enabling the
trained on-device house-editor model in production builds.

## 1. `Dockerfile`

Reason: fetch and SHA-256-verify the house-editor model assets into `studio/public/house-editor-model/` during the
`studio` build stage (a no-op while `house-editor-model.manifest.json` is empty).

```diff
 COPY studio/scripts/dictation-model.manifest.json studio/scripts/fetch-dictation-model.mjs ./studio/scripts/
 RUN cd studio && node scripts/fetch-dictation-model.mjs
+COPY studio/scripts/house-editor-model.manifest.json studio/scripts/fetch-house-editor-model.mjs ./studio/scripts/
+RUN cd studio && node scripts/fetch-house-editor-model.mjs
 COPY studio ./studio
```

## 2. `src/routes/studio.ts`

Reason: serve immutable 1-year `Cache-Control` headers for `/studio/house-editor-model/<revision>/*` (matching
`/studio/dictation-model/*`) so a downloaded revision stays cached offline.

```diff
       setHeaders(res, file) {
         const rel = path.relative(dir, file).split(path.sep).join('/');
-        if (rel.startsWith('assets/') || rel.startsWith('dictation-model/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
+        if (rel.startsWith('assets/') || rel.startsWith('dictation-model/') || rel.startsWith('house-editor-model/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
         else res.setHeader('Cache-Control', 'no-cache');
         if (rel === 'sw.js') res.setHeader('Service-Worker-Allowed', '/studio');
       },
```

## 3. `studio/package.json`

Reason: declare `onnxruntime-web` 1.31.1 and `@huggingface/tokenizers` 0.2.0 (already installed via
`@huggingface/transformers` and `overrides`) as direct dependencies of `studio/`.

```diff
   "dependencies": {
+    "@huggingface/tokenizers": "0.2.0",
     "@huggingface/transformers": "4.3.2",
+    "onnxruntime-web": "1.31.1",
     "@tiptap/core": "3.32.0",
```
