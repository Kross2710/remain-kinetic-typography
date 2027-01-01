# Task 6B.3 · Phase 6B Contextual Verification, E2E & Acceptance

**TASK_6B3_COMPLETE** · 2027-01-01.

Start identity: HEAD `db2d69be53bc280833f9ec848b8e00367555a81e` (tree
`72a7d3056be4666be40509d2374ad38ef5722a68`, branch `studio-v2-opencut-ui`,
clean except `?? node_modules/`; 6B.2 landed). This task is **test/docs/
evidence-only**: one new suite (`remotion/studio/test/task6b-inspector-e2e.mjs`),
this report, and `docs/studio-v2-status.md` §3 row + new §32. `EffectsPanelV2.tsx`
was audited for overflow/44px defects and required **no** edits (all seven
viewports passed unmodified). Zero protected-path, existing-test,
`export-snapshot.*`, or `session-v2.*` edits; no prior evidence directory
touched. Local commits only; no push, merge, PR, or deployment.

## 1. Phase 6B sub-task lineage

All links verified linear by `git merge-base --is-ancestor` from the engine
freeze `319bb659aabf08265b2be8b83cea744d618e8fc0`:

| Sub-task | Commit | Tree | Change |
|---|---|---|---|
| 6B.1 — collapsible sections | `3c9ce7420c64c605b4f5cd65192f71024d45510e` | `7c8142f3…` | `EffectsPanelV2.tsx` (+64/−48) |
| 6B.2 — full contract surface | `db2d69be53bc280833f9ec848b8e00367555a81e` | `72a7d305…` | `App.tsx` (+7/−3), `EffectsPanelV2.tsx` (+114/−35) |
| 6B.3 — verification suite (this task) | `79fbf00b0f7662e9403216c78d1eaf3315d9b2e0` | `baff3018…` | new `task6b-inspector-e2e.mjs` (333 lines) |
| 6B.3 — closing docs commit | recorded in §4 handoff | — | this report + status §32 |

## 2. Sequential verification gates (10/10 PASS)

All gates ran sequentially from `/home/kross/remain-studio-v2-opencut/remotion`
(Node v26.15.0); no Playwright suite ran concurrently. Logs:
`/home/kross/6b3-evidence/logs/01..10*.log`.

| # | Gate | Command | Result | Log |
|---|---|---|---|---|
| 01 | studio build | `npm run studio:build` | PASS (exit 0) | `01-studio-build.log` |
| 02 | studio check | `npm run studio:check` (tsc + node tests) | PASS, 402/402 | `02-studio-check.log` |
| 03 | new Inspector suite | `node studio/test/task6b-inspector-e2e.mjs` (self-start) | **PASS 6/6**, zero pageerrors | `03-task6b-inspector.log` |
| 04 | 6A.1 editor | `task6a1-editor-e2e.mjs` (self-start) | PASS | `04-task6a1-editor.log` |
| 05 | workspace shell | `workspace-shell-e2e.mjs` (self-start) | PASS | `05-workspace-shell.log` |
| 06 | 6A.2 session-app | `task6a2-session-app-e2e.mjs` | PASS, 11/11 | `06-task6a2-session.log` |
| 07 | 6A.3-A project I/O | `task6a3a-project-io-e2e.mjs` | PASS, 24/24 | `07-task6a3a-project-io.log` |
| 08 | 6A.3-B.2 export App | `task6a3b2-export-app-e2e.mjs` | PASS, 18/18 | `08-task6a3b2-export.log` |
| 09 | 6A.3-B.3 restore job | `task6a3b3-restore-job-e2e.mjs` | PASS, 14/14 | `09-task6a3b3-restore.log` |
| 10 | preview parity | `task6a1-app-references.mjs --compare /home/kross/r1-evidence/refs /home/kross/6b3-evidence/parity` | PASS, 12/12 `maxChannelDelta=0` (Web Match tolerance 4 unchanged) | `10-parity.log` |

The accepted Linux `perspective-studio-e2e` ink-shift baseline failure is
unchanged and was not exercised or treated as a regression here.

## 3. New suite — six cases, all passing

`task6b-inspector-e2e.mjs` drives the ordinary Studio runtime (self-started
server, isolated Chromium profile, seeded canonical V2 session — aurora
template, two cues, no media) with per-case fresh contexts and `pageerror`
listeners; every case ends with zero uncaught page errors.

| Case | Coverage |
|---|---|
| 01 `collapsible-sections` | Six default-open sections (`typography`/`appearance`/`layout`/`effects`/`background`/`sections`); focus returns to the trigger on close; closed content emptied behind the `hidden` wrapper; collapse state UI-local (fresh boot reopens all); zero-remount across toggles |
| 02 `scope-template-hints` | Project default scope; template customize/reset hints; `templateId` metadata-only (edits stay independent after template switch); line-scope override hints (`Dòng 1`, `Kiểu riêng`, `Đang dùng kiểu mặc định`), project-only controls disabled/hidden at line scope, `Dùng kiểu mặc định` enable/disable round-trip |
| 03 `atomic-vs-same-id` | Different-id replacement = atomic (registry defaults, no param carry-over, stale params absent); switch-back rebuilds from registry (0.65/0.045, never the stale 0.9); line-scope same-id sparse merge inherits project params; persisted override carries only `{id:'fade-in'}` while the project slot stays `aurora-rise` |
| 04 `hook-flow-diagnostics` | `hookEntrance` three-way semantics (`{id:'none'}` / `null` fallback / key pruned); `flowParticipation` round-trip (pinned persists, inherit prunes) with zero diagnostics for a manual pin; `FONT_ITALIC_ONLY` (cormorant + normal style) and `FLOW_AUTO_PINNED` (lyric-flow stage + bottom position) render and clear |
| 05 `edit-undo-persist-taps` | Edits (size 1.15, opacity 0.75, maxWidth 95, atmosphere checkbox); scope + strategy round-trips (Web Match hint replaces native-only sections, then back); `Hoàn tác` reverts exactly the last edit; autosave + reload restores all four values; Space/`t` typed in a numeric input never taps playback (transport unchanged, `Phát` state kept) |
| 06 `responsive-44px` | Seven viewports 320×740 → 1440×900: `.workspace` layout `stacked` ≤768 / `panels` above; no horizontal document overflow; no inspector-internal overflow (aside/panels/tabs-list); inspector visible everywhere; ≥44px interactive targets at the three stacked viewports (checkbox measured via its label wrapper) |

**Zero-remount proof.** Cases 01/02/03/04/05 identity-mark the center
`.stage > div` Player node and re-assert the mark after every scope switch,
strategy toggle, section toggle, and edit round-trip — the Player never
remounts across Inspector interaction.

## 4. Protected-engine integrity

Full audit with exact outputs:
[PROTECTED_INTEGRITY.md](/home/kross/6b3-evidence/PROTECTED_INTEGRITY.md).

- Linear ancestry `319bb65` → `3b199e4` → `a8396ce` → `db2d69b` → HEAD verified.
- `git diff a8396ce..HEAD -- <139 paths>`: **empty** — zero drift since the
  published runtime, covering 6B.1/6B.2/6B.3.
- Cumulative `319bb65..HEAD` across the 139 paths is exactly
  `session-v2.mjs` +93/−4, `session-v2.d.mts` +15/−0, `session.d.mts` +1/−1.
- `export-snapshot.mjs`/`.d.mts` byte-identical to `3b199e4`;
  `/home/kross/6a3c-evidence/SHA256SUMS` re-verifies OK.

## 5. Phase 7 handoff

- **Phase 6B is closed** on the evidence above; the Inspector now covers the
  full frozen composable contract through `resolveCueStyle`/`effect-registry`
  with no rendering branch on `templateId`.
- **Phase 7 items (deferred, untouched here):** multi-track timeline polish,
  debounced waveform, E2E label updates, final BT.709 1080p master
  verification.
- **Nine legacy `Preset chữ` E2E scripts** remain deferred to Phase 7 per the
  6A.3-C handoff: `drift-only-live.mjs`, `effects-e2e.mjs`, `library-e2e.mjs`,
  `lyric-ux-e2e.mjs`, `perspective-studio-e2e.mjs`, `shared-motion-live.mjs`,
  `timeline-e2e.mjs`, `web-match-live.mjs`, `whisper-live.mjs` (all under
  `remotion/studio/test/`). None was rewritten, skipped, or touched.

## 6. Evidence & stop conditions

- Evidence archive: `/home/kross/6b3-evidence/` — `logs/01..10*.log`,
  `parity/` (12 comparison captures), `PROTECTED_INTEGRITY.md`, `SHA256SUMS`
  (verified with `sha256sum -c`).
- Commits: `test(studio): add Phase 6B Inspector E2E and responsive
  verification (6B.3)` (`79fbf00`) then the docs commit carrying this report
  and status §32; exact HEAD + tree SHAs recorded in §4 of the handoff
  message and `docs/studio-v2-status.md` §32.
- No push, merge, PR, deployment; no protected-module, existing-test,
  `export-snapshot.*`, or `session-v2.*` edits; prior evidence directories
  and frozen refs untouched.
