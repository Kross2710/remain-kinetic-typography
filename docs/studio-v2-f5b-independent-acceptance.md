# Studio V2 — Independent F5b Acceptance

Independent acceptance review of the F5b replacement-provenance remediation. Read-only review; no tracked source modified, nothing committed, Task 6A.2 not resumed.

- Branch: `studio-v2-opencut-ui`
- Candidate HEAD: `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb`
- Pre-F5b baseline: `e283bb40b5f7282a44598a50b685889e6726bfc6`
- Engine freeze anchor: `319bb659aabf08265b2be8b83cea744d618e8fc0`

## 1. Recovered project status

State was recovered from Git + durable docs, not conversation history. Working tree clean; both anchors are ancestors of HEAD. Phases 0–5 complete; Task 6A.1 accepted (`e283bb4`); 6A.2 paused on the F5 storage defect; F5b remediation implemented as the last commit — no subsequent work, no unrelated modifications. No prior independent-acceptance artifact existed (only the implementation report `docs/studio-v2-f5b-report.md`), so the review was performed. A previous lost session had already written an independent harness (`remotion/studio/.studio-isolation/f5b-independent.mjs`, gitignored) but left no results; it was critically reviewed for soundness and run for actual evidence.

## 2. Current HEAD / F5b SHA

- Current HEAD = F5b candidate = `fcb01748b90b6b42ff00fe77fc686c8c3e01f9fb` ("fix(studio): preserve media replacement provenance across quota fallback").
- Pre-F5b baseline `e283bb4` and engine anchor `319bb65` are both direct ancestors.

## 3. Complete F5b changed-file inventory (`e283bb4..HEAD`)

| Status | File |
|---|---|
| A | `docs/studio-v2-f5b-report.md` |
| M | `docs/studio-v2-status.md` |
| M | `remotion/studio/session-v2.mjs` ← only code change; only protected module touched |
| A | `remotion/studio/test/session-v2-f5b-browser-e2e.mjs` |

## 4. Protected-engine commit-range verification

`git diff 319bb65..HEAD -- <all protected paths>` and `git diff e283bb4..HEAD -- <same>` both return only `session-v2.mjs`. Cumulative drift since the engine freeze anchor touches no other protected module — F5b is the sole authorized exception, and 6A.1 consumed protected APIs without modifying them. F5b touched no startup file (`App.tsx`/`main.tsx`/`index.html` untouched); the V2 path remains gated in `main.tsx:7-9` by `import.meta.env.DEV && loopback && ?task6a1=1`. Ordinary V2 persistence is not activated.

## 5. Source-level findings (no defects)

Logic verified sound against the Step-3 checklist:

- `session-v2.mjs:93` — retry eligibility returns false for superseded keys (only in retry flow).
- `session-v2.mjs:~296` — `unchangedAttachments` requires a matching version and an existing stored blob before a write is dedup-skipped (dangling tokens now re-write/re-supersede).
- `session-v2.mjs:307` — provenance recorded only under `migration.status === 'completed-metadata-only'`.
- `session-v2.mjs:~309-328` — supersession driven by actual attachment entries, changed/removed project media names, and dropped clip source names — never inferred from an absent blob (merely-missing bytes stay recoverable).
- `session-v2.mjs:388` — `supersededLegacyMedia` persisted atomically in the same CAS transaction as the record; seeded from `previous` so it survives unrelated saves and reopening.
- `session-v2.mjs:~790, ~892` — both the quota preflight and the authoritative retry transaction pass provenance to the eligibility check.
- CAS (`writeId`/`expectedWriteId`) and reset/terminal-marker paths untouched.

## 6. Independent adversarial test results

`node studio/.studio-isolation/f5b-independent.mjs` → 11/11 PASS (fresh Chromium context per case, synthetic V1 seed, blob- and transaction-level quota injected into real IDB ops, Node-side SHA-256 of IDB-dumped bytes). Covers all 12 required scenarios: control recovery; same-name audio under blob quota; same-name video under transaction quota + unrelated autosave + reopen; same-ID clip; concurrent-save-during-retry (winner preserved, stale writer rejected); no-false-positive autosave; removal/re-select/terminal-reset; versionless replacement; dangling token; old-envelope clean; old-envelope documented limitation.

## 7. IndexedDB / Blob-hash evidence

Superseded V1 bytes never return (`afterBlobs.audio/video/clip === null`); eligible keys recover to V1 hashes; manual relink restores replacement bytes (`bc23f672…` audio, `9556f28c…` clip) ≠ V1 (`c3b99dbd…`, `30b34a04…`, `e9114508…`). Original V1 JSON byte-identical and all three V1 blob hashes unchanged before/after in every case (`legacyBefore === legacyAfter`, `legacyJsonUnchanged: true`).

## 8. Standard regression & build

- `node --test studio/test/session-v2.test.mjs` → 11/11.
- `node studio/test/session-v2-f5b-browser-e2e.mjs` → 8/8 Chromium scenarios.
- `npm run studio:check` → 394/394, TypeScript clean.
- `npm run studio:build` → pass (existing Vite chunk-size warning only).

## 9. F5/F5a regression status

`node studio/test/session-v2-browser-e2e.mjs` → "Chromium IndexedDB V2 persistence, rollback isolation, retry quota, and F5a CAS verified." Unit F5/F5a cases pass. No regression.

## 10. Compatibility limitations (documented, bounded)

- Pre-F5b records lacking provenance read as empty; lost provenance cannot be reconstructed from filenames. An ambiguous same-name record whose bytes were lost pre-F5b can still match a legacy candidate under pre-existing rules — manual relink is the prescribed recovery (reproduced as written in `old-envelope-limitation`).
- Callers supplying changed bytes must omit or refresh the attachment version; reusing a stale version with a still-present blob is a dedup skip by design (caller contract, not a defect).
- Quota failures tested are injected IDB/quota-estimation failures, not physical disk exhaustion.

## 11. Mandatory integration obligations for 6A.2

1. Replacement bytes require a fresh attachment version or none — filename equality never establishes source identity.
2. App must not independently mutate `supersededLegacyMedia`; it is owned by the session transaction.
3. Migration completion ≠ media completeness — drive missing-media UI from `missingMedia`, not retry status.
4. Same-name replacement through the real App needs integration E2E coverage (current coverage is module-level).
5. Persistence must save the canonical ProjectV2 document, not the playback-only projection (supersession reads `parsedProject.media`/`videoTrack`).
6. All autosave entry points (including fast/media-triggered and unload flush) stay gated until bootstrap + migration decisions settle.

No additional confirmed blocker. (The recorded Linux `perspective-studio-e2e` ink-shift baseline failure is pre-existing and unrelated to F5b.)

## 12. Final working-tree status

`git status --short` → empty (clean). No tracked source modified; the independent harness lives only in gitignored `.studio-isolation/`. Nothing committed, pushed, merged, or deployed; 6A.2 not resumed.

## Severity

No confirmed findings at any severity. Source review, independent adversarial verification, protected-engine range, and full regression all agree.

## Final verdict

**APPROVE — RESUME TASK 6A.2**

F5b is fully and independently accepted with no defects; the obligations in §11 are mandatory scope for 6A.2, not conditions on F5b. Per authorization, 6A.2 has not been resumed — that requires subsequent explicit authorization.