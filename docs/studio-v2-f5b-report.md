# Studio V2 — F5b replacement provenance

Baseline: `e283bb40b5f7282a44598a50b685889e6726bfc6`, branch `studio-v2-opencut-ui`. Engine anchor: `319bb659aabf08265b2be8b83cea744d618e8fc0`. This remediation does not activate V2 in the app and does not authorize resuming 6A.2.

## Contract

After metadata-only migration, a V2 replacement of an audio slot, video slot, or clip source may retain the same filename. If its Blob write fails, the storage transaction still needs to persist the source decision; the attachment-version field only deduplicates stored bytes and is removed when the blob goes missing.

The V2 `current` session envelope now optionally contains `supersededLegacyMedia`, an array of storage keys (`audio`, `video`, `clip:<mediaId>`). While legacy recovery is pending, the same CAS transaction records supplied new media, explicit removal or a changed media name, and removed/superseded clip source references. It does not infer replacement from an absent blob, null blob payload with an unchanged string relink hint, or filename equality. Callers providing changed bytes must not reuse a previous attachment version; omit the version or supply a fresh one. The marker persists through blob or transaction quota fallback, unrelated saves, reopening and retry; reset clears the session envelope and the existing terminal marker prevents re-migration. Quota preflight and final retry share the same eligibility check, and only eligible sources are recovered. A retry may complete while superseded assets remain missing; use `missingMedia` to drive manual relink, not completion status.

No new store, database upgrade, portable ProjectV2 field or public type is required. Existing records without the field read it as empty; previously lost provenance cannot be reconstructed from filenames. An old ambiguous same-name record can still match a legacy candidate under the pre-existing rules; use manual relink instead of retry if its source was replaced before F5b. The original V1 DB and archived JSON are not changed.

## Evidence

Run from `remotion/`:

| Command | Result |
|---|---|
| `node studio/test/session-v2-f5b-browser-e2e.mjs` | RED on the unmodified engine: the same-name audio replacement failure was followed by a retry that returned the original `V1-original-bytes` and cleared the missing flag. GREEN on the fix: eight Chromium scenarios with fresh contexts, close/reopen IndexedDB and SHA-256 readbacks. |
| `node --test studio/test/session-v2.test.mjs` | 11/11, including F5/F5a. |
| `node studio/test/session-v2-browser-e2e.mjs` | Passed Chromium persistence, rollback isolation, quota retry and F5a CAS. |
| `npm run studio:check` | 394/394 and TypeScript passed. |
| `npm run studio:build` | Passed; existing Vite chunk-size warning. |

The browser regression checks legitimate recovery (all three keys), a same-name audio replacement, a same-name video replacement with transaction-level quota fallback and subsequent metadata-only autosave, same-ID clip replacement with a deterministic competing save during retry, successful replacement followed by a missing-blob save, and explicit removal/deletion with re-reference followed by terminal reset. In the replacement cases unrelated eligible keys recover, the superseded key stays missing, and manual relink restores the replacement hash. Quota failures are injected into real IndexedDB operations or reported through the actual quota-estimation callback; physical disk exhaustion was not tested.

A matching attachment version skips the write only if the Blob still exists in the same transaction. The added Chromium cases verify both a versionless replacement and a dangling attachment token; neither allows the old bytes to return.

Example after reopening: missing same-name audio changed from an unmarked legacy candidate to `supersededLegacyMedia: ["audio"]`. Retry excluded audio, restored video and clip, kept `missingMedia.audio = "song.wav"` and left its blob absent. Manual relink restored SHA-256 `bc23f672e19335b1fbb97f9a3a867604e137b464900ee451e39817ab0c47aa18`, not the V1 SHA-256 `c3b99dbd6febd588cb2eed5eea6021529056c16f77cd0dd735765e36839c9b9b`. Every scenario compares the full original V1 JSON and all three V1 blob hashes before and after. Full synthetic snapshots are local (`remotion/studio/.studio-isolation/f5b-green.jsonl`).
