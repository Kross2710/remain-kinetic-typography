# Task 6A.3-C · Phase 6A Final Integration Acceptance Sign-Off

**TASK_6A3C_FINAL_INTEGRATION_ACCEPTANCE_COMPLETE** · 2027-01-01.

Start identity: HEAD `a8396ce090186a9fe48e349e08bea9892f362b48` (tree
`70ecf170a71b617502e50bd7d5d47732e4d412f2`, branch `studio-v2-opencut-ui`,
`origin/studio-v2-opencut-ui` matching, clean except `?? node_modules/`; B.3
independently accepted and published). This task is **docs/evidence-only**:
zero runtime, test, protected-path, `export-snapshot.*`, or `session-v2.*`
edits; no prior evidence/acceptance/publication directory was touched. Closing
docs commit carries this report and `docs/studio-v2-status.md` §31 (final
commit/tree SHAs reported in the acceptance handoff; local only, no push,
merge, PR, or deployment).

## 1. Phase 6A milestone lineage

All links verified linear by `git merge-base --is-ancestor` from the engine
freeze `319bb659aabf08265b2be8b83cea744d618e8fc0`:

| Milestone | Key commits | Status doc |
|---|---|---|
| 6A.1 — canonical V2 editor + preview (isolated dev path) | `7a55be3` feat; `e283bb4` docs close | §12 |
| 6A.2 — ordinary-runtime V2 activation, gated migration, isolated session persistence | `b9e141f` feat; `c629965` docs close; R1–R4 remediations (`74ad7c0`…`4050360`) | §§12, 14–17 |
| 6A.3-A — canonical V2 project-file import/export | `51c9a59` feat; R1–R7 (`76cd249`…`31e4de0`) | §§18–25 |
| 6A.3-B.1 — immutable native export snapshot + multipart contract | `8c1f590` feat; R1 `2550d83`, close `3b199e4` | §§26–27 |
| 6A.3-B.2 — native V2 App MP4 export integration | `fc711d2` feat; R1 `b1bf4e0`, close `40ff366` | §§28–29 |
| 6A.3-B.3 — native V2 render-job restoration after reload | `7c6a086` feat; docs `de4d4c8`; polish `a8396ce` | §30 |
| Published checkpoint | `a8396ce090186a9fe48e349e08bea9892f362b48` (tree `70ecf170…`) | §30 |
| 6A.3-C — final integration acceptance (this task) | docs-only closing commit | §31 |

## 2. Capability activation matrix

Verified in `remotion/studio/App.tsx` (lines 146/152/159/165; raw output in
[PROTECTED_INTEGRITY.md](/home/kross/6a3c-evidence/PROTECTED_INTEGRITY.md)):

| Flag | Value | Activates |
|---|---|---|
| `V1_LEGACY_UI_ENABLED` | `false` | V1 legacy UI paths remain dormant (no synchronized shadow fields; V1 code paths inert) |
| `V2_PROJECT_FILE_IO_ENABLED` | `true` | Import/Export of version-2 project JSON (6A.3-A, R1–R7 corrected) |
| `V2_MP4_EXPORT_ENABLED` | `true` | Native V2 MP4 export through the unchanged `/api/render` pipeline (6A.3-B.2, R1 corrected) |
| `V2_RENDER_JOB_RESTORATION_ENABLED` | `true` | Render-job reattach after reload from the existing `sessionStorage` contract (6A.3-B.3) |

## 3. Sequential verification gates

All gates ran sequentially from `/home/kross/remain-studio-v2-opencut/remotion`
(Node v26.15.0) against the published tree `a8396ce`; no Playwright/live suite
was run concurrently. Logs: `/home/kross/6a3c-evidence/logs/01..21*.log`,
aggregate `/home/kross/6a3c-evidence/00-core-gates.log`.

| # | Gate | Command | Result |
|---|---|---|---|
| 01 | studio build | `npm run studio:build` | PASS |
| 02 | studio check | `npm run studio:check` (tsc + node tests) | PASS, 402/402 |
| 03 | B.1 contract unit | `node --test` export-snapshot unit | PASS, 8/8 |
| 04 | B.1 contract browser | `export-snapshot-e2e.mjs` | PASS, 2/2 |
| 05 | 6A.1 editor | canonical editor e2e | PASS |
| 06 | 6A.2 session-app | session-app e2e | PASS, 11/11 |
| 07 | 6A.2-R3 | task6a2-r3 e2e | PASS, 8/8 |
| 08 | 6A.2-R4 | dormant background-video suite | PASS |
| 09 | 6A.3-A project I/O | task6a3a-project-io e2e | PASS, 24/24 |
| 10 | 6A.3-A-R6 | R6 committed-snapshot coverage | PASS, 13/13 |
| 11 | 6A.3-B.2 export App | task6a3b2-export-app e2e | PASS, 18/18 |
| 12 | 6A.3-B.3 restore job | task6a3b3-restore-job e2e | PASS, 14/14 |
| 13 | workspace shell | workspace-shell e2e | PASS |
| 14 | timeline (legacy) | `timeline-e2e.mjs` | FAIL — retired V1 `Preset chữ` combobox (`timeline-e2e.mjs:20`); deferred to Phase 7 |
| 15 | lyric UX (legacy) | `lyric-ux-e2e.mjs` | FAIL — retired V1 `Preset chữ` combobox (`lyric-ux-e2e.mjs:70`); deferred to Phase 7 |
| 16 | background effects | background-effects studio e2e | PASS |
| 17 | media lifetime | media-lifetime e2e | PASS |
| 18 | video editor | video-editor e2e incl. real 85-frame H.264/AAC export | PASS |
| 19 | preview parity | 12 App references vs frozen `/home/kross/r1-evidence/refs` | PASS, 12/12 `maxChannelDelta=0` |
| 20 | waveform | `waveform-e2e.mjs` (self-started server) | PASS — audio-only display, strip alignment, zoom/pan, reload, removal |
| 21 | export V2 live | `export-v2-live.mjs` (real Remotion + FFmpeg) | PASS, 3/3 — 1920×1080 H.264 yuv420p BT.709 masters (native audio 45f; silent render-range 30f; web-match 30f), ink verified |

**Legacy accounting (transparent).** The aggregate line
`=== ALL 19 CORE 6A.3-C GATES PASSED ===` in `00-core-gates.log` treats the
two documented legacy selector carry-overs as expected; per-gate exit codes
are recorded verbatim in the log (gates 14/15 exited 1). Both failures occur
**only** at `getByRole('combobox', { name: /Preset chữ/ })` — the retired V1
preset combobox removed with the 6A.2 UI. They are not V2-active gate
failures and are not rewritten in this task. Nine legacy scripts still
reference `Preset chữ` (see §6); their E2E updates are deferred to Phase 7.

**Retained live MP4 evidence on the identical runtime.** The four B.2/B.3 App
MP4 exports (`/home/kross/6a3b3-evidence/exports/`: A portrait-cinema,
B landscape selected range, C web-match, D video-track+perspective) and the
three reload-mid-render live sets
(`/home/kross/6a3b3-evidence/live-reload/`,
`/home/kross/6a3b3-independent-acceptance/live-reload/`,
`/home/kross/6a3b3-polish-evidence/live-reload/`) were strictly verified
during B.3 acceptance on runtime `7c6a086`/`a8396ce`: `App.tsx` and every
runtime module are byte-unchanged since `7c6a086` (`de4d4c8..a8396ce` touched
only docs and test files), so the evidence applies to the published tree.

## 4. Protected-engine integrity & rollback readiness

Full audit with exact outputs:
[PROTECTED_INTEGRITY.md](/home/kross/6a3c-evidence/PROTECTED_INTEGRITY.md).

- Branch `studio-v2-opencut-ui`; published base `a8396ce` (tree
  `70ecf170a71b617502e50bd7d5d47732e4d412f2`); `origin` matches.
- Linear ancestry `319bb65` → `3b199e4` → `40ff366` → `de4d4c8` → `a8396ce`
  verified.
- The 139-path inventory lists are byte-identical (`cmp` clean);
  `3b199e4..HEAD` drift across all 139 paths: **zero**.
- Cumulative delta `319bb65..HEAD` across the 139 paths is exactly
  `session-v2.mjs` (+93/−4), `session-v2.d.mts` (+15/−0),
  `session.d.mts` (+1/−1) — the authorized 6A.2/6A.3 session changes only.
- `export-snapshot.mjs` and `.d.mts` byte-identical to `3b199e4`.
- All four prior evidence manifests re-verify OK via `sha256sum -c`.

**Rollback readiness:** each V2 capability sits behind an independent
compile-time flag; flipping any flag to `false` disables that capability
without touching the others, and V1 remains intact (separate
`remain-studio` IndexedDB, preserved untouched by the read-only,
archive-first V1→V2 migration). No schema downgrade path is needed or
provided, consistent with the one-way migration invariant.

## 5. Readiness handoff

- **Phase 6A is closed.** All V2-active capabilities (editor/preview, session
  persistence + migration, project I/O, MP4 export, render-job restoration)
  are active, verified, and published at `a8396ce`.
- **Handoff to Phase 6B** (Center Preview & Contextual Collapsible
  Composable Inspector): the Inspector must be rebuilt against the V2
  composable model (`resolveCueStyle`/`effect-registry`) using the existing
  frozen modules' APIs; the protected engine freeze remains in force.
- **Phase 7 E2E label updates:** nine legacy scripts still reference the
  retired `Preset chữ` combobox and must be updated after the 6B Inspector
  finalizes: `drift-only-live.mjs`, `effects-e2e.mjs`, `library-e2e.mjs`,
  `lyric-ux-e2e.mjs`, `perspective-studio-e2e.mjs`, `shared-motion-live.mjs`,
  `timeline-e2e.mjs`, `web-match-live.mjs`, `whisper-live.mjs` (all under
  `remotion/studio/test/`). Gates 14/15 above are the two currently exercised
  members of that set.

## 6. Evidence & stop conditions

- Evidence archive: `/home/kross/6a3c-evidence/` — `00-core-gates.log`,
  `logs/01..21*.log`, `parity/` (12 comparison captures),
  `export-v2-live/` (3 MP4s + report), `PROTECTED_INTEGRITY.md`, and
  `SHA256SUMS` (verified with `sha256sum -c`).
- Commits: local only, message
  `docs(studio): record Phase 6A.3-C final integration acceptance`, touching
  only `docs/studio-v2-task-6a3c-report.md` and `docs/studio-v2-status.md`.
- No push, merge, PR, deployment, or modification of any prior evidence,
  acceptance, or publication directory; no legacy V1 E2E rewrites; no
  protected-module edits.
