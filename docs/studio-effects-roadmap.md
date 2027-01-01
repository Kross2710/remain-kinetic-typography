---
title: "Remain Studio — Hiệu ứng chữ: Hiện trạng & Lộ trình"
aliases:
  - Studio Effects Roadmap
  - Lyric Effects Research
tags:
  - project
  - research
  - remotion
  - effects
status: implemented
created: 2026-11-28
updated: 2026-11-29
---

# 🎙️ Remain Studio — Hiệu ứng chữ: Hiện trạng & Lộ trình

> [!info] Ghi chú
> Đây là **nghiên cứu kiến trúc hiệu ứng chung của Studio (Remotion)** — hệ effect tổng thể,
> KHÔNG phải cách xử lý một bài hát. Bài xử lý hiệu ứng cho riêng bài *Remain* (Christian Kuria,
> "Whisper, not shout", web player GSAP) nằm ở [[effects-and-build-plan]].
> Kiểm tra code thật ngày **28/11/2026**. **Chưa code** — chỉ đánh giá khả thi.

---

## 1. Hiện trạng (đã kiểm tra code 28/11/2026)

Studio đã phát triển **đáng kể** so với mô hình "2 preset, 1 primitive" của bản research trước.
Hiện tại:

**4 preset chữ** (`remotion/studio/effects.mjs` — `PRESETS`):

| Preset | `entry` | `stagger` | Đặc điểm |
|---|---|---|---|
| `classic` | .28 | 0 | rise dọc 76.5%, tuyến tính — "kiểu cũ" |
| `aurora` | .65 | .045 | rise thấp + blur-clear + glow theo nhịp (wave-up) |
| `whisper` | .52 | .025 | **engine ballad riêng**: reveal per-grapheme + drift + grain, đến 2 câu quá khứ |
| `web-match` | 1.25 | .05 | **nhúng toàn bộ web player GSAP** qua iframe |

**2 engine riêng biệt:**
- **WebMatch** (`components/WebMatch.tsx`): iframe `srcdoc` nhúng actual web player
  (`bootWebMatch` / `webMatchDocument`), giữ fidelity ~100% với web player GSAP. Video overlay qua
  `createPortal`. **Chỉ áp dụng toàn project** — `validateProject` dòng 123: *"Web Match chỉ áp
  dụng cho toàn bộ project."*
- **Whisper** (`components/Whisper.tsx` + `whisper.mjs`): engine ballad — `WhisperAtmosphere`
  (grain + glow), `WhisperLine` (reveal per-grapheme + `whisperDrift`), `WhisperPast`/`whisperStack`
  (đến 2 câu trước fade theo độ sâu, dùng grain images từ `assets/`).

**Thư viện chuyển động declarative — `MOTION_LIBRARY`** (`effects.mjs` dòng 12–17): 4 toggle boolean,
mỗi cái là một motion, mỗi motion có `scope` (text/project):

| Motion | Nhãn | Scope | Frame function |
|---|---|---|---|
| `enter` | "Trồi lên và rõ dần" | text | `webEntry` — opacity/lift/zoom/blur |
| `wipe` | "Karaoke · sáng dần từng ký tự" | text | `karaokeFill` — sweep màu per-glyph |
| `ink` | "Hook · chữ thấm mực" | text | `inkFrame` — ink-soak, chỉ dòng hook / "I will remain" |
| `flow` | "Cuộn lời · câu cũ mờ dần" | project | `SharedLyricFlow` — cuộn cột dọc, câu cũ mờ |

**Render per-glyph (mới):** `whisperGraphemes` (`whisper.mjs`, dùng `Intl.Segmenter`) tách ký tự →
text giờ được render **per-glyph** cho wipe/ink/whisper-hook. `composeWebText`
(`components/SharedTextMotion.tsx`) trả về `glyphs(i)`, `rise(i)`, `entry`.

**Khác:** dấu `hook` (từng dòng), override motion từng dòng (`validateMotion`, scope `line` không
dùng được `flow`), section label thêm `pre-chorus`.

### ✅ Mẫu để thêm hiệu ứng mới (quan trọng)
Đây là con đường "tầng 1/2" hiện nay — thêm một motion mới rất gọn theo chu kỳ:
1. Thêm 1 `MotionId` vào `MOTION_LIBRARY` (label + scope).
2. Viết frame function trong `shared-motion.mjs` (`webEntry`/`inkFrame`/... là mẫu).
3. Đấu vào `composeWebText` → trả `glyphs`/`entry`.
4. Render qua span per-glyph trong `LyricLine`/`WhisperLine`.

### ⚠️ Hổng còn lại
1. ~~**Hold animation**~~ — đã thêm `drift` cho `classic`/`aurora` giữ khung chữ sống khi giữ
   (frame function `holdDrift` trong `shared-motion.mjs`, đấu vào transform của `LyricLine`;
   zero trong entry, eases lên −0.18 em sau 6s). Đã có unit test + live preview==MP4 parity.
2. **Per-glyph chưa tổng quát** — đã có nhưng chỉ đấu cho wipe/ink/whisper-hook, chưa phải mọi
   hiệu ứng.
3. **Hướng rise vẫn dọc** — slide ngang/zoom vẫn phải sửa code, không chỉ đổi preset.

---

## 2. ⭐ Chân lý quan trọng

**"Thêm hiệu ứng" = thêm chuyển động/primitive.** Giờ đã có mẫu rõ ràng
(`MOTION_LIBRARY` + `shared-motion.mjs` + `composeWebText`) nên thêm motion mới **rẻ hơn xưa nhiều**.
Nhưng studio đã có 3 hệ riêng (DOM rise `classic`/`aurora`, engine `whisper`, engine `web-match`
iframe) → hiệu ứng nằm ngoài mẫu motion-library có thể phải thành **engine riêng**.

Đừng chạy theo số lượng style ngoài trời (Kinetix 189, Kinetune ~60, LyricsFlow 100+). Mọi nguồn
đồng ý: hiệu ứng tốt không phải "mỗi dòng đều nổ", mà là **dải tương phản** (verse yên → chorus
nổ). Vấn đề là **phân bổ** hiệu ứng, không phải **số lượng**.

---

## 3. 🎨 Đề xuất theo 3 tầng (xếp theo độ khả thi trên kiến trúc hiện tại)

### 🟢 Tầng 1 — Theo mẫu MOTION_LIBRARY (rẻ nhất)
Thêm `MotionId` + frame function — cùng mô hình `enter`/`wipe`/`ink`.

| Motion mới | Frame function cần | Hợp với |
|---|---|---|
| Tracking collapse | animate `letterSpacing` | title-card, dramatic |
| Neon flicker | hàm flicker trên arrival | urban, đêm |
| ~~Slow drift (classic/aurora)~~ | ~~hold-time translateY nhẹ~~ | ~~giữ khung "sống"~~ | ✅ Ship: `drift` + `holdDrift` |
| Wave / sway | staggered horizontal | dreamy |

### 🟡 Tầng 2 — Cần primitive per-glyph / easing mới
| Hiệu ứng | Cần | Hợp với |
|---|---|---|
| **Typewriter** | reveal per-character (đã có grapheme) | tự sự, conversation |
| **Outline stroke draw** | `text-stroke` + dash animation | hand-drawn, lo-fi |
| **Drop & bounce** | easing có overshoot | pop, idol |
| **Beat pulse / breathe** | hold-time scale (bổ sung cho `drift`) | dance, ballad "thở" |

### 🔴 Tầng 3 — Engine riêng (nằm ngoài scope hiện tại)
3D flip/warp · Glitch/RGB split · Ink bleed/brush · Morph/mesh warp · Shatter/scatter · Split-flap ·
Marquee/scroll camera · Liquid.
- **CSS/Canvas làm được** (3D, glitch, marquee, split-flap, ink-SVG): chèn vào `composeWebText`.
- **WebGL/shader** (liquid, morph, shatter nặng): phải thành engine riêng — lấy mẫu từ `WebMatch`
  (nhúng engine bên ngoài).

---

## 4. 🧎 Đánh giá phản biện (grill-me)

- **Đừng để "thêm hiệu ứng" phồng thành "viết lại renderer."** Engine nào (Whisper, WebMatch) cũng
  giữ **preview == MP4** — hiệu ứng mới phải làm được như vậy, không được để studio xem khác export.
- **Ưu tiên 2 hổng #1 (hold) + #2 (per-glyph tổng quát)** — đòn bẩy lớn nhất, mở ra cả Tầng 2.
- **Độ đọc ưu tiên số 1:** hiệu ứng phức tạp (scatter, 3D sâu) giết khả đọc, đặc biệt dọc 9:16
  (mềm trên điện thoại + mềm trên N100).
- **Nguyên tắc tương phản:** effect mạnh nhất chỉ dành cho **dòng đầu chorus + tên bài**. Phần còn
  lại giữ yên.
- **Rủi thực tế:** `validateEffect`/`validateMotion` check server-side nghiêm ngặt (`effects.mjs`).
  Hiệu ứng mới phải giữ invariant, không được phá.

---

## 5. 🔓 Quyết định mở (frontier)

Để grill tiếp khi sẵn sàng triển khai (vẫn không code), cần trả lời:

1. **Mục tiêu:** mở rộng `MOTION_LIBRARY`, hay xây engine riêng?
   *(Đề xuất: mở rộng motion-library trước — rẻ và theo được mẫu.)*
2. **3–5 motion đầu tiên** muốn ship? *(Đề xuất: tracking collapse, neon flicker, slow drift,
   typewriter, beat pulse — mấy cái lấp hổng.)*
3. **Tỷ lệ khung hình ưu tiên:** 16:9 hay 9:16?
4. **Thể loại/đối tượng:** nhạc Việt indie, hay pop/hip-hop đại chúng?

---

## 6. 🚀 Khả năng tầng 3 trong tương lai?

**Trả thẳng: Về mặt kỹ thuật LÀ làm được** — giới hạn không phải Remotion, mà là trình duyệt.
Remotion chạy trên Chromium, và Chromium đã có đầy đủ **CSS 3D, Canvas 2D, WebGL2, SVG filter**.
Nên "tầng 3" không chạm giới hạn của công cụ. Nhưng "làm được" và "làm hiệu quả trên studio này"
là hai chuyện khác.

### Tầng 3 không đồng nhất — chia theo công nghệ

| Hiệu ứng | Công nghệ cần | Độ khó |
|---|---|---|
| 3D flip / warp | CSS `perspective` + `rotate3d` | 🟢 Thấp (CSS đã có sẵn) |
| Marquee / scroll camera | translate toàn composition (camera move) | 🟢 Thấp |
| Glitch / RGB split | 3 lớp text + `clip-path` slice + jitter frame | 🟡 Trung bình |
| Split-flap | CSS 3D + timing per-letter | 🟡 Trung bình–cao |
| Ink bleed / brush | SVG filter `feTurbulence`/`feDisplacementMap` | 🟡 Trung bình |
| Shatter / scatter | Canvas particle system | 🟠 Cao |
| Morph / mesh warp | Canvas/WebGL deform shape | 🔴 Rất cao |
| Liquid | WebGL fragment shader (flow field) | 🔴 Cao nhất |

Nên đừng nghĩ "tầng 3" là một khối. **3D, marquee, glitch, ink** thực ra "CSS/Canvas làm được" —
chỉ cần chèn vào `composeWebText`. Còn **morph và liquid** là thật sự cần WebGL/shader, phải thành
engine riêng.

### Cái khó thật sự không phải đồ họa

N100 đã render-bound (~2.7fps, nút thắt là Chrome vẽ từng frame, không phải encode). Nên rào cản
thật là 3 thứ:

1. **Render song song giữ preview == MP4** — như `WebMatch`/`Whisper` đã làm. Embed Canvas/WebGL
   thế nào để preview và MP4 y hệt, không được để khác.
2. **Nhập vào cùng mô hình cue/word + validate server-side** (`effects.mjs`/`project.mjs` check
   nghiêm ngặt). Hiệu ứng mới phải giữ cùng kỷ luật declarative.
3. **Giữ hiệu quả trên N100.** WebGL tải sang GPU (lợi), nhưng nếu làm sai Remotion vẫn draw từng
   frame bằng CPU (hại). Liquid/morph nặng có thể biến render 3 phút thành 30 phút.

### Đề xuất nếu một ngày làm

- Bắt từ nhóm **CSS/Canvas** (3D, marquee, glitch, ink) — chèn vào `composeWebText`, rủi ro thấp.
- Để **morph, liquid** lên cuối, khi đã có engine riêng theo mẫu `WebMatch` + đã test performance
  thật trên N100.
- Luôn test tốc độ render ngay từ effect đầu tiên của tầng này, đừng đợi mới — N100 là trần thực
  tế, không phải lý thuyết.

> [!note] Đòn bẩy & mẫu
> - Khi per-glyph đã tổng quát (hổng #2), nền tảng cho typewriter/shatter/morph đã bán phần xong.
> - **WebMatch đã chứng minh cách nhúng một engine riêng (GSAP qua iframe) vào Remotion giữ
>   preview == MP4.** Tầng 3 WebGL-only (liquid/morph) có thể theo mẫu đó — embed WebGL engine —
>   chứ không phải thêm preset.

---

## 7. 📚 Tham khảo (đã mở khi research)

**Effect list / field guide:**
- LyricsFlow MVMaker — 44 entry / 31 exit / 30 bg: https://lyricsflowmvmaker.stream/effects/
- Kinetune — kinetic typography by style: https://kinetune.com/guides/kinetic-typography-lyric-video
- Scenes — 18 styles kinetic typography: https://scenes.design/guides/kinetic-typography-examples
- Kinetix — 189 lyric video styles: https://kinetix.video/styles
- AUTOVJCLUB — field guide to kinetic text (layout/entrance/hold/exit/camera/decoration/colour): https://autovj.club/en/guide/kinetic-typography/
- Capify — 42 lyrics animation styles (thư viện tham chiếu gần nhất vì là motion style tham số hóa): https://capify.ai/animated-lyrics

**Nguyên lý thiết kế:**
- Adobe — how to make a lyric video: https://www.adobe.com/creativecloud/video/discover/how-to-make-a-lyric-video.html
- TuneClip — which scenes suit which part of the song: https://tune-clip.com/blog/kinetic-typography-lyric-video-guide
- LyriCade — common kinetic typography styles: https://lyricade.com/blog/kinetic-typography-lyric-videos

**Font:**
- Epitrite — 12 best fonts for lyric videos: https://www.epitrite.com/blog/best-fonts-for-lyric-videos

**Lịch sử:**
- Domestika — brief history of lyric videos: https://www.domestika.org/en/blog/6506-brief-history-of-lyric-videos-in-music-type-in-motion
