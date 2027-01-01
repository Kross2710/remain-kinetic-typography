# Task 6A.3-B.1-R1 · Export identifiers

**TASK_6A3B1_R1_COMPLETE_AWAITING_FOCUSED_REACCEPTANCE** · 2026-12-31

Local implementation assessment. Independent review of the preceding candidate
[requested changes](/home/kross/6a3b1-independent-acceptance/studio-v2-task-6a3b1-independent-acceptance.md).
The owner waived only the original late archive correction. The original
[custody record](/home/kross/6a3b1-evidence/custody.md) preserves the extra
summary, the initial hash and the correction after implementation began.

## Candidate and custody

Kross2710/remain-kinetic-typography, branch `studio-v2-opencut-ui`,
worktree `/home/kross/remain-studio-v2-opencut`. [Start](/home/kross/6a3b1-r1-evidence/start)
records a clean index and tracked files, untracked node_modules/ and direct ancestry
from `31e4de092fabc0cf8cdfd646f582c527ab61944a` through
`8c1f590ae3fb2e9cb79f668e534c3e4fd502c1c1` to
`0fc2362111234a74ea0fd6e22c5e493a46da1caa`, tree
`55743bf19ac41355804496d397b8e338ad76bb6f`.

- [R1 authorization](/home/kross/6a3b1-r1-evidence/OWNER_AUTHORIZATION.md)
  archived before edits, SHA-256 `2872956191c9b8d303bffc4ccba05e9699e9f09a95c532b6adaa78d4ea101250`.
- Implementation `2550d833ea5b7429c8ef3f036be2d222d50727a2`. The [final record](/home/kross/6a3b1-r1-evidence/final-integrity)
  includes the full closing documentation SHA and tree, which depend on this file.
- [Plan](/home/kross/6a3b1-r1-evidence/closure-plan.md) and
  [finding-to-assertion matrix](/home/kross/6a3b1-r1-evidence/REQUIREMENT_TEST_MATRIX.md)
  amend the [historical matrix](/home/kross/6a3b1-evidence/REQUIREMENT_TEST_MATRIX.md)
  without altering original evidence.

## Reproduction and correction

The original scripts ran against the starting checkout before edits. Both used
portable serialization, import, editor extraction and explicit current bindings.
The [RED probe](/home/kross/6a3b1-r1-evidence/red/probe.log) rejected
`take-100%` with “Mã media không an toàn cho multipart.” The manual control
passed admission. [RED identifiers](/home/kross/6a3b1-r1-evidence/red/identifiers.log)
survived strict multipart decoding as a real object URL and an absolute local path.
These were local observations. [Tracked RED](/home/kross/6a3b1-r1-evidence/red/tracked-valid.log)
shows both failures after adding required word timings to the initial lyric fixture.

[Preparation](../remotion/studio/export-snapshot.mjs) now permits one terminal
percent verbatim. Other percent positions remain unsupported. The server uses
Request.formData() and exact clip key lookup. [Parser controls](/home/kross/6a3b1-r1-evidence/red/parser.log)
show that %22, %0D and %0A can change keys. Quotes, ASCII controls and path
separators fail preflight. The shared path check covers both separators and
blob/file prefixes on clip IDs, media IDs and filenames. It neither rewrites IDs
nor scans artistic content. No schema, import, declaration or server changes.

The [adapted replay](/home/kross/6a3b1-r1-evidence/logs/probe) sent actual helper
output. Fields were exactly project and clip-take-100%. The RED control, GREEN
[project JSON](/home/kross/6a3b1-r1-evidence/green/3-project.json) and server
decode matched byte for byte, as did the 2,379-byte same.mp4 (SHA-256
`7766695b3e45346de3772aa99a47a33518dd09ccecfc23ae7e395b86b4001b4a`).
HTTP 202 led to done with the single original source key. Only the render callback
was stubbed. [Identifier replay](/home/kross/6a3b1-r1-evidence/logs/identifiers)
returned a clip-specific instruction to use an ID without paths or URLs.

## Decisions

U1–U8 follow [tracked test order](../remotion/studio/test/export-snapshot.test.mjs).
U7 is new. U8 extends the former seventh test. The matrix separates the
independent audio-plus-video probe from U4's dormant video and other sources
(R-24), and identifies App.tsx exportClip at 1025–1043 as the R-26 reference.

| Invariant | Decision and basis |
|---|---|
| E01 | PASS at helper boundary, U1 canonical equality and U3 duration |
| E02 | PASS, U1/U4/U8 full, inherited, selected and track bounds |
| E03 | PASS, strict outgoing reconstruction and U8 admissions |
| E04 | PASS, U3 metadata removal, U5 unknown keys, U7 structural value rejection separately resolves R-12 |
| E05 | PASS, U1/U8 native and Web Match strategies |
| E06 | PASS, U2 style, timing and sparse semantics, U8 path-like lyrics unchanged |
| E07 | PASS, U8 imported percent ID and exact server key |
| E08 | PASS, U4/U8 shared references yield one attachment |
| E09 | PASS, U4 same names with distinct bytes |
| E10 | PASS, U4 missing clip error, separate U5 fetch spy, independent probe traps missing clip fetch, U7 zero multipart and fetch calls |
| E11 | PASS, U1 silent and U5 explicit absence |
| E12 | PASS, U3/U4 dormant video retained and excluded |
| E13 | PASS at helper boundary, U6 replacement and reset, browser File lifetime |
| E14 | PASS, U6 history and U7 unchanged inputs |
| E15 | PASS, disabled App controls and inert seeded job |
| E16 | PASS, literal inventory and complete diff |

| Gate | Decision and basis |
|---|---|
| B1-G01 | Owner timing waiver, original chronology unchanged, R1 archive verified |
| B1-G02 | PASS, original audit and corrected attribution matrix |
| B1-G03 | PASS, E01 with caller provenance deferred |
| B1-G04 | PASS, E02 |
| B1-G05 | PASS, E03 |
| B1-G06 | PASS, E05–E06 |
| B1-G07 | PASS, E07–E09 |
| B1-G08 | PASS, E10–E12 |
| B1-G09 | PASS at helper boundary, E13 and U5 coherence checks |
| B1-G10 | PASS, E04 and exact decoded fields, names and bytes in U4/U8 and replay |
| B1-G11 | PASS, E14 and no helper I/O |
| B1-G12 | PASS, fresh and retained checks below |
| B1-G13 | PASS, E16 |
| B1-G14 | PASS, E15 |
| B1-G15 | PASS locally, amended matrix, original report correction, status and final record |

## Verification and scope

[Sequential exits](/home/kross/6a3b1-r1-evidence/gates.log) and
[logs](/home/kross/6a3b1-r1-evidence/logs/) cover corrected probes, 8/8 export
tests, Chromium 158 serialization to Node, both browser checks, 42/42 API tests,
39/39 renderer tests, TypeScript and 402/402 tests,
and a successful Studio build with the existing chunk-size warning. The browser control used local serialization.
App bootstrap, save and reload left the stale job untouched with zero render
requests. The legacy gate remains false at App.tsx 134, 1026, 1413 and 1782.

[Verification](/home/kross/6a3b1-r1-evidence/verify.sh) compares 139 unique
literal paths derived from the independent inventory against three accepted
lists, Git blobs and working bytes. The renderer and server match the freeze.
App and session-v2.mjs serve as positive controls against the freeze. App matches
the starting candidate. Cumulative protected changes since
`319bb659aabf08265b2be8b83cea744d618e8fc0` remain session-v2.mjs +93/−4,
session-v2.d.mts +15/−0 and the previously accepted declaration session.d.mts
+1/−1. The complete R1 diff contains only the helper, its Node test, this report,
the original B.1 report and status.

[Retention inventory](/home/kross/6a3b1-r1-evidence/protected/retention)
from 1fdb3f7 shows only tests, documentation and the uncalled helper and types.
[Prior evidence](studio-v2-task-6a3b1-report.md) therefore still covers the
editor, project I/O (24), R7 persistence schedules (13), media lifetime and
12/12 preview comparisons at zero maximum channel delta. Historical attempts
remain recorded. No unrelated browser reruns or reference regeneration.

## B.2 handoff

Synthetic ownership tokens cannot authenticate real bindings. Capture one
committed React render containing canonicalProject, currentSources, audio and
video, tri-state expectations, original Files, versions and sessionContent.
Compare live generation and pending reads. Avoid mixing stale closures and newer
refs between probe settlement and commit. Observe probe and takeover boundaries
in the browser and recheck import, reset and same-name replacement readiness.
Use canonical selection bounds, track limits and intentional full, inherited
or selected range semantics. Preserve that snapshot through asynchronous upload.
App wiring, submission, progress, cancellation, download orchestration, job
restoration and live output remain deferred. No independent acceptance claimed.
