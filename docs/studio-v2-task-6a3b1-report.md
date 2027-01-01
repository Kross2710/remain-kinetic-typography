# Task 6A.3-B.1 · Native V2 export preparation

**TASK_6A3B1_PARTIAL** · 2026-12-31 · Original checkpoint

The preparation helper and tests are committed locally. The initial authorization
archive included a summary line inserted between B1-G06 and B1-G07. The corrected
archive equals the original T3 user message. The correction occurred after work
began, so the required pre-implementation timing remains an exception.

## Review correction

Independent review returned REQUEST_CHANGES_TASK_6A3B1 at
`0fc2362111234a74ea0fd6e22c5e493a46da1caa`. E04 and E07 failed there.
The owner waived only the late archive timing under B1-G01. The chronology below
remains unchanged. See the [R1 report](studio-v2-task-6a3b1-r1-report.md)
and [matrix amendment](/home/kross/6a3b1-r1-evidence/REQUIREMENT_TEST_MATRIX.md)
for the corrected candidate and current decisions.

R-12's strict unknown-key checks missed forbidden values in clip.id. R-24
tested missing clip media with dormant video and other clip sources. The
independent probe additionally bound audio. For E10 the tracked fetch spy
covered a separate test from the missing-clip assertion. R-26 derives from
App.tsx exportClip. The original helper rejected a supported trailing percent
and passed through object URLs and local paths in clip.id.

## Identity and custody

- Repository Kross2710/remain-kinetic-typography, branch `studio-v2-opencut-ui`.
  Start and live published branch at verification both resolved to
  `31e4de092fabc0cf8cdfd646f582c527ab61944a`, tree
  `cec07702ada57513b0aa7924f6c0f46ff9c38922`. The local origin tracking
  ref still showed the older publication. The live check used git ls-remote.
  The tracked tree was clean. Untracked dependencies were preserved.
- Implementation `8c1f590ae3fb2e9cb79f668e534c3e4fd502c1c1`.
  [Closing commit and tree](/home/kross/6a3b1-evidence/final-integrity)
  are recorded externally to include this report's own commit.
- [Authorization](/home/kross/6a3b1-evidence/OWNER_AUTHORIZATION.md) SHA-256
  `ddf476fd00316efdd9f359144a71b0873530c26aeeb2273da63da8fd7c42405e`.
  [Custody record](/home/kross/6a3b1-evidence/custody.md) and
  [diff](/home/kross/6a3b1-evidence/archive-correction.diff) preserve the
  discrepancy. The owner continued the interrupted local-model work in Codex.
  No provider configuration changed.

## Boundary and existing server behavior

[Architecture audit](/home/kross/6a3b1-evidence/ARCHITECTURE_AUDIT.md) and
[requirement matrix](/home/kross/6a3b1-evidence/REQUIREMENT_TEST_MATRIX.md)
include API constraints, source locations, the initial plan and verification evidence.

```
editor-v2.toProjectV2 + committed media bindings + selection + GPU
  → prepareExportSnapshot → immutable V2 document and attachment descriptors
  → buildRenderRequest → FormData
```

[Implementation](../remotion/studio/export-snapshot.mjs) and
[types](../remotion/studio/export-snapshot.d.mts) have no App caller yet.
The existing V1 exportClip would validate a V1 projection. Its flag remains false.
A future caller supplies canonicalProject, the same committed project reference and
sessionContent symbol on the bindings, the committed and live generations, and
pendingFileReads. Capture rejects stale identities, a generation mismatch or any
pending read. This includes the interval while replacement media is being probed.
The tokens must originate from the actual render. A pure helper cannot prove the
origin of an arbitrarily assembled set of matching inputs.

The canonical validator rebuilds the document before and after selection. A missing
selection inherits the document range, null requests full duration by omission, and
a selected range uses integer frames with exclusive end. The helper freezes fresh
document data and descriptors, retains File/Blob references and versions, and leaves
the editor, history, session and original media untouched. It creates no registry.
The request builder validates the exact JSON round trip before constructing FormData.

| POST /api/render field | Value and checks |
|---|---|
| project | One strict V2 JSON string. Portable media metadata informs relinking only. Session, preview and V1 fields are rejected. |
| audio | Bound File or Blob with original name, up to 25 MiB. Silent input needs no placeholder. |
| video | Legacy background only with videoTrack omitted, up to 100 MiB. Even an empty track makes this binding dormant. |
| clip-&lt;mediaId&gt; | One per distinct referenced source, muted clips included. Total up to 100 MiB. The maximum out-frame per identity contributes to the two-hour preparation budget. |
| gpu | String 1 only when requested. FormData owns the multipart boundary. |

Omitted metadata permits a current binding. A null removal conflicts with a bound
file. A named unbound or mismatched file needs relinking. Missing clip identities
never borrow background video. Source versions stay local. Path-like media names
and unsafe multipart identifiers are rejected. The server retains responsibility
for total body size, media decoding, job admission and master validation.

The [contract tests](../remotion/studio/test/export-snapshot.test.mjs) exercise
all six templates at both orientations. A 600-frame document with two seconds of
media stays at 600 on the wire. Loopback tests send real multipart requests and
synthetic video to the existing server with a mock render callback. Both strategies
receive HTTP 202. For a 60-frame track the server uses 60 composition frames,
maps [5,35) to [5,34], preserves both native cues and clips the late Web Match cue.
A selected end past the nonempty track fails preflight. Full export still follows
the server's track-length rule. No protected change was needed.

[Decoded requests](/home/kross/6a3b1-evidence/logs/multipart) show audio plus
clip-a and clip-b for three clips with identities a, a, b. Both files were named
same.mp4. Their SHA-256 prefixes were ca978112 and 3e23e816. The dormant video
was absent. [Native JSON](/home/kross/6a3b1-evidence/classic.json) and
[Web Match JSON](/home/kross/6a3b1-evidence/web-match.json) retain the selection.
The [browser test](../remotion/studio/test/export-snapshot-e2e.mjs) revokes an
object URL and replaces a same-name File after capture. The old bytes remain
available. In a separate App bootstrap, JSON save and reload leave the planted
job ID inert and issue zero render requests.

## Verification

[Sequential commands and exits](/home/kross/6a3b1-evidence/gates.log) and
[logs](/home/kross/6a3b1-evidence/logs/) cover the same four source and test
files as the implementation commit. Their checksums are rechecked at the closing
commit. No existing assertion, timeout, fixture or tolerance changed.

| Gate | Result | Evidence |
|---|---|---|
| B1-G01 | Timing waived by owner | Exact candidate, ancestry and live branch verified. Archive corrected late. |
| B1-G02 | Failed review | Matrix attribution errors |
| B1-G03 | Pass | Decoded document equals canonical editor output on both canvases |
| B1-G04 | Pass | Full, inherited, selected, invalid and beyond-track intervals |
| B1-G05 | Pass | Strict validator and two loopback admissions |
| B1-G06 | Pass | Six templates, sparse overrides, hook, timing, perspective and strategy |
| B1-G07 | Failed review | Imported take-100% rejected |
| B1-G08 | Pass | Missing and pending sources fail, dormant sources survive |
| B1-G09 | Pass | Generation and token checks, reset, replacement and URL revocation |
| B1-G10 | Failed review | Incorrect field rejection and forbidden structural values |
| B1-G11 | Pass | Unchanged input and history, no persistence dependency |
| B1-G12 | Pass | Sequential reruns and retained evidence |
| B1-G13 | Pass | 139 literal paths, renderer identity and positive controls |
| B1-G14 | Pass | Disabled controls, stale job remains inert, empty request journal |
| B1-G15 | Failed review | Matrix and report claims required correction |

- TypeScript and Node passed 401/401. Vite built 2,344 modules with the existing
  chunk-size warning. Standalone export tests passed 7/7 and both browser checks
  passed. Editor units passed 5/5 and the Task 6A.1 App editor suite passed.
- Project I/O passed 24/24, the R7 revision of the R6 suite passed 13/13 and
  media lifetime passed including undo, reload, tab isolation, revocation and relink.
  The [R7 journals](/home/kross/6a3b1-evidence/r7/) retain the individual schedules.
- Standalone server validation passed 42/42 and renderer, resolver, template,
  registry and shared-motion tests passed 39/39. All eleven commands exited zero.
- [Prior evidence](studio-v2-task-6a3a-r7-report.md) covers the unchanged
  storage and migration contracts and 12/12 App preview comparisons at zero
  maximum channel delta. App, renderer and reference bytes are unchanged and
  the new module is outside the App import graph. No parity rerun or reference
  regeneration was needed. The prior deadline failure remains unexplained.
  Historical media-lifetime retries and the nonblocking latest-selection
  hypothesis under first-success semantics remain recorded in the R4–R7 reports.

## Integrity and limits

The [verification script](/home/kross/6a3b1-evidence/verify.sh) checks the
139-path inventory against the accepted list, including Scene.tsx and the actual
components/ComposableLyricLine.tsx and components/WebMatch.tsx. It compares Git
objects and working bytes, checks positive controls on App.tsx and session-v2.mjs,
and checks the complete committed inventory. The only cumulative protected
changes from `319bb659aabf08265b2be8b83cea744d618e8fc0` are session-v2.mjs
+93/−4 and session-v2.d.mts +15/−0 plus the separately verified session.d.mts
+1/−1 declaration at 2f91406. B.1 adds no protected delta. The six task files
are the helper, declaration, two suites, report and tracker.

This checkpoint establishes request preparation only. App capture wiring,
submission, progress, cancellation, download orchestration, restoration and
live end-to-end export verification remain deferred to separately authorized
work. No production job, push, PR, deployment or independent acceptance.
