# Round 5B Task 07 — BT.709 master colour evidence

Durable record of the measurements behind the master colour contract in
`studio/server.mjs`. The executable half lives in `color-master.test.mjs`
(run by `npm run studio:check`); this file records what was *measured* rather than
asserted, so a future reader can tell a contract from a guess.

The raw M1 investigation notes, the measurement JSON and the rendered masters were
kept in a host-local scratch directory outside this repository and are **not**
committed (raw media, and they are machine-specific). Everything in this file was
either re-measurable from the committed test suite or is stated here in full, so
nothing load-bearing depends on that directory.

## 1. What the production native render actually is

Measured with ffprobe **and** independently from the bitstream with
`ffmpeg -c:v copy -bsf:v trace_headers`, on three real `renderWorker` natives
preserved as `renders/t07-*-NATIVE.mp4`:

| property | value |
|---|---|
| resolution | 1280×720 or 720×1280 — the only two `validateProject` accepts |
| pix_fmt | `yuv420p` |
| color_range | `tv` (limited), `video_full_range_flag = 0` |
| color_space | **unspecified**, `matrix_coefficients = 2` |
| color_primaries | `bt709`, `colour_primaries = 1` |
| color_transfer | `iec61966-2-1` (**sRGB**), `transfer_characteristics = 13` |
| sample_aspect_ratio | `1:1` |
| `colr` / `nclx` / ICC profile | **all absent** |

Two things follow, and both are load-bearing:

* **A transfer conversion is required.** The pixels are sRGB-encoded; the master
  contract is Rec.709. This is a pixel change (midtone grey 128 → 115, dark grey
  64 → 48), not a relabelling.
* **The matrix cannot be read from the tag.** It is unspecified, so the chain has to
  *anchor* it. `scale`'s explicit `out_color_matrix=bt709` does that; without it the
  frame's matrix stays unknown and pure red lands at Y=81 (BT.601 limited) instead
  of Y=62 (BT.709 limited) — 19 levels, far outside any tolerance.

### A cautionary note about how this was first got wrong

The first revision of the investigation report measured
`renders/native-landscape.mp4` and described it as a production native. It is
**1920×1080**, so it cannot be one: `validateProject` (`studio/project.mjs:172`)
accepts only 720×1280 or 1280×720. That file is a hand-built synthetic fixture
(`yuvj420p`, full range, `bt470bg`, no primaries, no transfer, and an ICC `colr`
atom), and measuring it produced the opposite — and wrong — conclusion that no
transfer conversion was needed. **Never calibrate the colour contract on a fixture
whose geometry `validateProject` would reject.** The regression fixture in
`color-master.test.mjs` is 1280×720 and its own properties are asserted before use,
so it cannot silently drift back to being a fixture-only artifact.

## 2. The three signalling paths, and which one matters

`assertStrictMasterMetadata` checks ffprobe's view, but ffprobe alone cannot tell
you whether the paths agree. There are three:

1. **the `-vf` filtergraph's output frame colour properties** → `st->codecpar` →
   the MP4 `nclx` `colr` atom. **This is the only path that reaches `nclx`.**
2. the generic `-color_range` / `-colorspace` / `-color_primaries` / `-color_trc`
   output options. Measured: these have **no effect on `nclx` at all**.
3. `-x264-params` → the **H.264 VUI**.

ffprobe reports `nclx` when present and falls back to the VUI when it is not, so a
green ffprobe is consistent with the two disagreeing. Verified on every published
master that all three agree; `color-master.test.mjs` reads all three independently,
including a labelled-but-unconverted negative control built by splicing the `nclx`
payload out of a real master.

`trace_headers` logs at `AV_LOG_INFO` on **stderr**: `-v error` silences it and
stdout never carries it. The correct invocation reads `stderr + stdout`.

## 3. The conversion, and why it is ordered this way

`upscaleVideoFilter()` in `server.mjs` is exported so the tests drive the production
chain rather than a copy that can drift. Order matters at three points:

* `scale` performs resize **and** the matrix/range conversion in one step, and its
  explicit `out_color_matrix=bt709` anchors every later automatic conversion.
* The transfer conversion runs **after** the resize. Converting first makes Lanczos
  ring on converted RGB, measured 0.85 levels worse.
* `pad` runs after `format=yuv420p`, so letterbox bars are limited-range black
  (Y=16, Cb=Cr=128) rather than full-range black.

The two knees are different numbers on different curves, and confusing them is a
real error rather than a rounding one:

* Rec.709 **OETF** linear segment switches at **L = 0.018** (BT.709 §3): `E' = 4.5L`
  below, `1.099·L^0.45 − 0.099` above.
* The Rec.709 **EOTF** knee is at **E' = 0.081**.
* The sRGB EOTF knee is 0.04045 on *normalised* input, linear segment `/12.92`.

sRGB and Rec.709 share **identical primaries**, so `color_primaries: bt709` is a
true statement about the content. Their **transfer** curves differ, and that is the
whole of the defect being fixed.

## 4. Independent numerical reference

`color-master.test.mjs` and `fixtures/color_reference.py` each implement, from the
standards rather than from FFmpeg: decode sRGB EOTF → apply the Rec.709 OETF →
apply the BT.709 RGB↔YCbCr matrix → quantize to limited range
(`Y = 16 + Y_full·219/255`, `Cb = 128 + Cb_signed·224/255`). No expected value is
produced by the filter chain under test. Each suite carries a negative control:
a labelled-but-unconverted master that must fail validation.

## 5. Measured on real published masters

Five real exports through the production server (HK97 landscape/portrait, Indie R&B
landscape/portrait, plus one intentionally silent). All five: 1920×1080, h264,
`yuv420p`, `range=tv`, `matrix=bt709`, `primaries=bt709`, `transfer=bt709`, SAR 1:1,
30/1 fps, 180 frames, 6.000000 s, **strict validation PASS**, and all three
signalling paths agreeing — VUI `full_range=0 prim=1 trc=1 matrix=1`, `nclx
(1,1,1,0)`.

### The discriminating measurement: whole-frame transfer fit

Counting pixels near an accent colour is **too weak a test** on these masters — the
cinematic presets draw the accent as thin antialiased text over near-black, so only
87–393 of 2,073,600 pixels carry the pure colour and the rest is near-identity under
both hypotheses. On the two portrait masters the accent count actually favoured the
*wrong* hypothesis. What discriminates is fitting the whole frame against the
independent reference:

| case | lit px | converted mean / median / p95 | unconverted control mean / median / p95 |
|---|---|---|---|
| hk97-landscape | 364,820 | 1.18 / 1.00 / 1.67 | 15.47 / 15.33 / 16.67 |
| hk97-portrait | 115,324 | 1.22 / 1.00 / 1.67 | 15.48 / 15.33 / 16.67 |
| indie-rnb-landscape | 367,144 | 1.13 / 1.00 / 1.67 | 15.45 / 15.33 / 16.67 |
| indie-rnb-portrait | 115,953 | 1.19 / 1.00 / 2.00 | 15.43 / 15.33 / 16.67 |
| silent | 364,820 | 1.18 / 1.00 / 1.67 | 15.47 / 15.33 / 16.67 |

~13× separation, consistent across all five. The native holds the authored sRGB code
values (126–393 px within 6 of `#DFC44F` / `#F1DFB5`); the master holds the converted
Rec.709 ones (`#DBBD40` / `#EFDBAD`).

### Limited-range black

The pillarbox bar at (200, 540) on both portrait masters reads `Y=16, Cb=Cr=128`,
i.e. limited-range black, not full-range `Y=0`.

### Range excursions are encoder-side, and are not zero

At the production CRF 17, libx264's DCT ringing puts a handful of pixels outside the
nominal limited range. Out of 2,073,600 pixels:

| master | below 16 | above 235 | min | max |
|---|---|---|---|---|
| hk97-landscape | 11 | 0 | 11 | 207 |
| hk97-portrait | 4 | 0 | 13 | 199 |
| indie-rnb-landscape | 7 | 1 | 13 | 236 |
| indie-rnb-portrait | **0** | **0** | 16 | 226 |
| silent | 11 | 0 | 11 | 207 |

At CRF 0 the same filtergraph output is exactly 16..235, so this is the encoder, not
the chain. It is not fixable without changing CRF, which is pinned. Worth noting:
the **pre-Task-07** chain was worse *before encoding even started* — 10,041 pixels
below 16 and 2,120 above 235 came out of the filter itself. The new chain's filter
output is fully legal; what remains is libx264's own ringing. The strict validator
checks metadata, not pixel excursions, so this does not gate publication — but the
masters should not be described as "exactly limited range".

### Publication gate

An intentionally mis-tagged candidate was run end to end through the real server. It
failed with *"The upscaled video has the wrong transfer characteristic
(iec61966-2-1); the master contract requires bt709."*, `job=failed`, download
endpoint **409**. The preserved master shows precisely the inconsistency the validator
exists to catch: `nclx primaries=1 transfer=13 matrix=1` while the VUI reads
`transfer_characteristics=1` — the container and the bitstream disagree, and only
reading both reveals it.

### Audio

AAC 48 kHz stereo on the four audio cases. Per-segment Goertzel analysis found the
expected 440 / 660 / 880 Hz tones in segments 0 / 1 / 2 with `share=1.000` and
`rms=0.0625`. The silent case has **no audio stream** and still passes strict
validation.

## 6. Two negative results worth keeping

* **The yuv→rgb decode idiom is matrix-blind.** `format=rgb24` returns
  byte-identical output regardless of the input frame's matrix tag, and
  `scale=out_color_matrix=…` does not change it either — confirmed by `cmp` on two
  decodes of the same native pinned to bt709 and bt601. A "which matrix does this
  file use?" question therefore **cannot** be answered by decoding to RGB; it has to
  be answered from stored luma. The matrix columns in `accent-remeasure.json` are
  kept because they demonstrate the blindness, not because they discriminate.
* **`-x264-params colormatrix=…` affects only VUI signalling, not stored pixels.**
  The YUV conversion happens in swscale before the encoder, so tagging an RGB source
  `colormatrix=bt601` still stores whatever the default matrix produced. And
  `-colorspace bt601` is rejected outright by libx264 in this build; the accepted
  spelling is `smpte170m`.

## 7. Cost

Filter-only timings on 30 frames of 720p through `-f null -` (median of 5, so
libx264 does not dominate): old chain **181 ms**, new chain minus `lutrgb` **405 ms**,
new chain **505 ms**. The +224 ms is the two unavoidable colorspace conversions — a
per-channel transfer curve cannot be applied in the YUV domain. The +100 ms is the
`lutrgb` table pass; `lutrgb` precomputes a 256-entry table at filter-init time, so
the expression form costs ~100 ms rather than seconds. End to end the upscale stage is
**1.64×** the old chain (+299 ms per 30 frames).

On the smallest legal mock (320×180 → 1920×1080, 30 frames) the stage goes from
~270 ms to ~530 ms, and the full pre-publication pipeline from job start to
`before-publish` measures **~0.83 s unloaded** and up to **~2.7 s under full-suite
concurrency**. That is what `deadline.test.mjs`'s "budget expiry just before the
publication claim" test had to be recalibrated against: its 1500 ms budget was
sized for the old chain and stopped covering the pipeline, so the job expired before
reaching the stage under test. The budget is now 6000 ms (~2.2× the worst observed
pipeline duration) with a matching 6200 ms hold. The test remains sensitive — with a
non-expiring budget the job settles `done` and the test fails.

## 8. Deployment constraint

`upscaleClip` runs the **system** `ffmpeg` from PATH, not Remotion's bundled binary.
The bundled n7.1 build (`--disable-filters` allowlist) is missing both `pad` and
`setsar`, so it cannot run this chain at all and is not a viable fallback. All six
filters the chain uses — `scale`, `format`, `lutrgb`, `pad`, `setsar`, `setparams` —
are **core** filters present in any standard build, and `-x264-params` needs only
libx264, which the chain already requires. The fix adds no new dependency, but a
full FFmpeg on PATH remains a hard prerequisite. With identical arguments, system
n9.1 and bundled n7.1 both produce redY=62, so the tag-driven conversion is
consistent across the two generations present here.