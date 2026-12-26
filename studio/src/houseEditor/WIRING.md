# Wiring notes for protected files

These files are protected from direct edits during this build. Apply each diff on `main` when ready.

---

## 1. `Dockerfile`

**Reason:** Fetch and verify any manifest-listed house-editor model files at image build time (no-op exit 0 when the manifest is empty) and copy them into the served studio assets.

```diff
--- a/Dockerfile
+++ b/Dockerfile
@@ -42,6 +42,9 @@ RUN cd studio && npm run build
 # Fetch verified dictation model weights (if configured)
 RUN node studio/scripts/fetch-dictation-model.mjs
 
+# Fetch verified house-editor model weights (exits 0 when manifest is empty)
+RUN node studio/scripts/fetch-house-editor-model.mjs
+
 FROM node:22-slim AS runtime
 WORKDIR /app
 COPY --from=builder /app/dist ./dist
```

---

## 2. `src/routes/studio.ts`

**Reason:** Serve `/studio/house-editor-model/<revision>/*` with immutable cache headers (`Cache-Control: public, max-age=31536000, immutable`) matching dictation's model route so weights download once per revision.

```diff
--- a/src/routes/studio.ts
+++ b/src/routes/studio.ts
@@ -58,6 +58,15 @@ router.use(
   express.static(path.join(STUDIO_PUBLIC_DIR, 'dictation-model'), {
     immutable: true,
     maxAge: '365d',
+  }),
+);
+
+router.use(
+  '/studio/house-editor-model',
+  express.static(path.join(STUDIO_PUBLIC_DIR, 'house-editor-model'), {
+    immutable: true,
+    maxAge: '365d',
+    fallthrough: false,
   }),
 );
```

---

## 3. `studio/package.json`

**Reason:** Declare `onnxruntime-web` (`1.31.1`) and `@huggingface/tokenizers` (`0.2.0`) as direct studio dependencies at the exact versions already installed for dictation so the house-editor model worker resolves them cleanly.

```diff
--- a/studio/package.json
+++ b/studio/package.json
@@ -18,6 +18,8 @@
   "dependencies": {
+    "@huggingface/tokenizers": "0.2.0",
+    "onnxruntime-web": "1.31.1",
     "react": "^19.0.0"
   }
```

---

## 4. `src/book/schema.ts`

**Reason:** Extend `Meta.houseEditor` schema comment and optional fields (`injuries`, `objects`, `gone`, `voiceNotes`, plus `reason`/`basis`/`at` on dismissals) while keeping all new fields optional so older books load and save back unchanged.

```diff
--- a/src/book/schema.ts
+++ b/src/book/schema.ts
@@ -94,9 +94,16 @@ export interface MetaHouseEditor {
   dismissed: {
     id: string;
-    kind: 'repeat' | 'opener' | 'filter' | 'voice' | 'secret';
+    kind:
+      | 'leftover' | 'secret' | 'object' | 'injury' | 'gone' | 'position'
+      | 'met' | 'clock' | 'doubled' | 'voice' | 'opening' | 'beat'
+      | 'described' | 'opener' | 'repeat' | 'pacing' | 'filter';
     key: string;
     sec?: string;
     quote?: string;
+    reason?: 'meant' | 'voice' | 'fixed';
+    basis?: { rule: string; covenant?: { id: string; name?: string; fingerprint: string }[]; modelRevision?: string };
+    at?: string;
   }[];
   secrets: { id: string; name: string; words: string[]; knowers: { id: string; who: string; name: string; learns: { sec: string; quote?: string; at?: number } | null }[] }[];
+  injuries?: { id: string; who: string; name: string; part: 'hand' | 'wrist' | 'arm' | 'shoulder' | 'foot' | 'ankle' | 'leg' | 'knee'; from: { sec: string; quote?: string; at?: number }; until: { sec: string; quote?: string; at?: number } | null }[];
+  objects?: { id: string; name: string; words: string[]; forbiddenWords?: string[]; who: string; whoName: string; from: { sec: string; quote?: string; at?: number }; until: { sec: string; quote?: string; at?: number } | null }[];
+  gone?: { id: string; who: string; name: string; from: { sec: string; quote?: string; at?: number }; until: { sec: string; quote?: string; at?: number } | null }[];
+  voiceNotes?: { id: string; who: string; name: string; contractions: 'always' | 'never' | 'either'; neverSays: string[] }[];
 }
```

---

## 5. `studio/src/history/history.ts`

**Reason:** Carry all `meta.houseEditor` fields (`dismissed`, `secrets`, `injuries`, `objects`, `gone`, `voiceNotes`) across a History snapshot restore via `carryHouseEditorOnRestore()`.

```diff
--- a/studio/src/history/history.ts
+++ b/studio/src/history/history.ts
@@ -1,4 +1,5 @@
+import { carryHouseEditorOnRestore } from '../houseEditor/store';
 ...
 export function restoreDoc(restored: BookDoc, current: BookDoc): BookDoc {
-  if (current.meta?.houseEditor) { ... }
+  return carryHouseEditorOnRestore(restored, current);
 }
```

---

## 6. `studio/src/shell/Shell.tsx`

**Reason:** Wire `suggestFilterCut` (using Suggest mode's `recordEdits` with `last = null`) into `<HouseEditorDialog onSuggestCut={...} />`, and call `createIndexedDbCache().deleteBook(bookId)` when a book is deleted from the device.

```diff
--- a/studio/src/shell/Shell.tsx
+++ b/studio/src/shell/Shell.tsx
@@ -12,6 +12,8 @@ import { HouseEditorDialog } from '../houseEditor/HouseEditorDialog';
+import { suggestFilterCut } from '../houseEditor/suggestCut';
+import { createIndexedDbCache } from '../houseEditor/cache';
+import { recordEdits } from '../revision/record';
 ...
 <HouseEditorDialog
   ...
   readOnly={isReadOnly}
+  onSuggestCut={(flag) => {
+    if (isReadOnly) return;
+    suggestFilterCut({
+      flag,
+      sectionContent: currentSectionContent(flag.sec),
+      readOnly: isReadOnly,
+      recordEdits,
+      doc: editorView.state.doc,
+      schema: editorView.state.schema,
+      place: currentRevisionPlace,
+      store: revisionStore,
+    });
+  }}
 />
```
