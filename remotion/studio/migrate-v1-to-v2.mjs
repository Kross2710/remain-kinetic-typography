/**
 * Deterministic, pure, non-mutating one-way migration from Studio V1 projects
 * (version 1) to canonical V2 projects (version 2). Preserves baseline V1 behavior
 * and intentional legacy per-line override ownership while returning a raw V1 backup snapshot.
 */

import { isPlainObject } from './effect-registry.mjs';
import { PRESETS, opacityOnlyPreset, resolveMotion } from './effects.mjs';
import { FONT_CAPABILITIES } from './font-capabilities.mjs';
import { validateProject } from './project.mjs';
import {
  PROJECT_FILE_VERSION_V2,
  parseMediaContainer,
  validateProjectV2,
} from './project-v2.mjs';
import { STYLE_BOUNDS, cloneTemplateStyle } from './style-templates.mjs';

export const MIGRATION_WARNING_CODES = Object.freeze({
  STALE_CINEMATIC_MOTION_SUPPRESSED: 'STALE_CINEMATIC_MOTION_SUPPRESSED',
  WEB_MATCH_MOTION_IGNORED: 'WEB_MATCH_MOTION_IGNORED',
  WHISPER_LINE_DRIFT_IGNORED: 'WHISPER_LINE_DRIFT_IGNORED',
  LETTER_SPACING_PX_CONVERTED: 'LETTER_SPACING_PX_CONVERTED',
  LEGACY_FULL_CUE_OVERRIDE_PRESERVED: 'LEGACY_FULL_CUE_OVERRIDE_PRESERVED',
});

function hasTrueMotionFlags(motion) {
  return Boolean(
    motion &&
      (motion.enter === true ||
        motion.wipe === true ||
        motion.ink === true ||
        motion.drift === true ||
        motion.flow === true),
  );
}

function resolveLetterSpacingEm(effect, width, height, warnings, pathPrefix) {
  if (effect.preset === 'whisper') {
    return -0.025;
  }
  if (effect.letterSpacing === undefined) {
    return -0.045;
  }
  if (effect.letterSpacing === 0) {
    return 0;
  }
  const baseFontPx = Math.min(width, height) * 0.105 * effect.size;
  const converted = Math.min(
    STYLE_BOUNDS.letterSpacingEm.max,
    Math.round((effect.letterSpacing / baseFontPx) * 10000) / 10000,
  );
  warnings.push(
    Object.freeze({
      code: MIGRATION_WARNING_CODES.LETTER_SPACING_PX_CONVERTED,
      path: `${pathPrefix}.letterSpacing`,
      message: `Đã quy đổi khoảng cách chữ ${effect.letterSpacing}px sang ${converted}em theo cỡ khung ${width}x${height}.`,
    }),
  );
  return converted;
}

function buildEntranceFromV1(effect, resolvedMotion) {
  if (resolvedMotion.enter) {
    return { id: 'web-entry' };
  }
  if (effect.fade === true) {
    return { id: 'fade-in', duration: effect.entry };
  }
  if (effect.preset === 'whisper') {
    return { id: 'whisper-rise', duration: effect.entry, stagger: effect.stagger };
  }
  if (effect.preset === 'aurora') {
    return { id: 'aurora-rise', duration: effect.entry, stagger: effect.stagger };
  }
  return { id: 'classic-rise', duration: effect.entry, stagger: effect.stagger };
}

function buildHookEntranceFromV1(effect, resolvedMotion) {
  if (resolvedMotion.ink) {
    return { id: 'ink-reveal' };
  }
  if (effect.preset === 'whisper') {
    return { id: 'whisper-grapheme', duration: effect.entry };
  }
  return undefined;
}

function buildExitFromV1(effect) {
  if (effect.fade === true) {
    return { id: 'fade-out', duration: effect.exit ?? 0.4 };
  }
  if (effect.preset === 'aurora') {
    return { id: 'aurora-trail', duration: 0.9 };
  }
  return { id: 'none' };
}

function buildWordAnimFromV1(effect, resolvedMotion) {
  if (resolvedMotion.wipe) {
    const emphasisTiming =
      effect.preset === 'aurora' || effect.preset === 'whisper' ? 'always' : 'active';
    return { id: 'karaoke-wipe', emphasisTiming };
  }
  if (effect.fade === true) {
    return { id: 'none' };
  }
  if (effect.preset === 'whisper') {
    return { id: 'whisper-soft' };
  }
  if (effect.preset === 'aurora') {
    return { id: 'aurora-smooth' };
  }
  return { id: 'classic-snap' };
}

function buildContinuousFromV1(effect, resolvedMotion, warnings, pathPrefix, hasExplicitDriftFlag) {
  if (effect.preset === 'whisper') {
    if (hasExplicitDriftFlag) {
      warnings.push(
        Object.freeze({
          code: MIGRATION_WARNING_CODES.WHISPER_LINE_DRIFT_IGNORED,
          path: `${pathPrefix}.motion.drift`,
          message: 'Preset Whisper dùng nhịp trôi riêng (-0.16em); cờ drift chung không làm thay đổi Whisper.',
        }),
      );
    }
    return { id: 'whisper-drift', amountEm: -0.16 };
  }
  if (resolvedMotion.drift) {
    return { id: 'hold-drift', amountEm: -0.18 };
  }
  return { id: 'none' };
}

function buildStyleFromV1Effect({
  effect,
  projectEffect,
  localMotion,
  width,
  height,
  warnings,
  pathPrefix,
}) {
  const baseStyle = cloneTemplateStyle(effect.preset);
  const resolvedMotion = resolveMotion(projectEffect, localMotion, effect);
  const fade = effect.fade === true;
  const whisper = effect.preset === 'whisper';

  baseStyle.typography = {
    font: effect.font,
    fontStyle: FONT_CAPABILITIES[effect.font].defaultStyle,
    size: effect.size,
    sizeBaseRatio: whisper ? 0.085 : 0.105,
    letterSpacingEm: resolveLetterSpacingEm(effect, width, height, warnings, pathPrefix),
    lineHeight: whisper ? 1.16 : 1.12,
  };

  baseStyle.appearance = {
    color: effect.color,
    accent: effect.accent,
    opacity: 1,
    shadow: effect.preset === 'web-match' ? 'none' : whisper ? 'whisper' : 'subtle',
  };

  baseStyle.layout = {
    position: fade && effect.position === 'bottom' ? 'bottom' : 'center',
    align: 'center',
    maxWidthPct: fade ? 85 : 88,
    bottomInsetPct: 8,
  };

  if (effect.preset === 'web-match') {
    baseStyle.strategy = 'web-match';
    baseStyle.backgroundDefaults = {
      implicitShade: false,
      implicitWhisperAtmosphere: false,
    };
    baseStyle.stage = { id: 'single' };
    baseStyle.effects = {
      entrance: { id: 'none' },
      exit: { id: 'none' },
      wordAnim: { id: 'none' },
      continuous: { id: 'none' },
    };
    if (hasTrueMotionFlags(effect.motion) || hasTrueMotionFlags(localMotion)) {
      warnings.push(
        Object.freeze({
          code: MIGRATION_WARNING_CODES.WEB_MATCH_MOTION_IGNORED,
          path: `${pathPrefix}.motion`,
          message: 'Web Match bỏ qua các cờ Shared Motion khi dựng.',
        }),
      );
    }
    return baseStyle;
  }

  baseStyle.strategy = 'native';
  baseStyle.backgroundDefaults = {
    implicitShade: true,
    implicitWhisperAtmosphere: whisper,
  };

  if (
    opacityOnlyPreset(effect.preset) &&
    (hasTrueMotionFlags(effect.motion) ||
      hasTrueMotionFlags(projectEffect?.motion) ||
      hasTrueMotionFlags(localMotion))
  ) {
    warnings.push(
      Object.freeze({
        code: MIGRATION_WARNING_CODES.STALE_CINEMATIC_MOTION_SUPPRESSED,
        path: `${pathPrefix}.motion`,
        message: `Preset điện ảnh (${effect.preset}) chặn các cờ Shared Motion cũ còn lưu trong V1.`,
      }),
    );
  }

  baseStyle.stage = resolvedMotion.flow
    ? { id: 'lyric-flow' }
    : whisper
      ? { id: 'whisper-stack' }
      : { id: 'single' };

  const hookEntrance = buildHookEntranceFromV1(effect, resolvedMotion);
  baseStyle.effects = {
    entrance: buildEntranceFromV1(effect, resolvedMotion),
    ...(hookEntrance !== undefined ? { hookEntrance } : {}),
    exit: buildExitFromV1(effect),
    wordAnim: buildWordAnimFromV1(effect, resolvedMotion),
    continuous: buildContinuousFromV1(
      effect,
      resolvedMotion,
      warnings,
      pathPrefix,
      effect.motion?.drift !== undefined || localMotion?.drift !== undefined,
    ),
  };

  return baseStyle;
}

function buildMotionOnlyOverride(projectEffect, cueMotion, warnings, pathPrefix) {
  if (projectEffect.preset === 'web-match') {
    if (hasTrueMotionFlags(cueMotion)) {
      warnings.push(
        Object.freeze({
          code: MIGRATION_WARNING_CODES.WEB_MATCH_MOTION_IGNORED,
          path: `${pathPrefix}.motion`,
          message: 'Dòng trong project Web Match không kích hoạt Shared Motion.',
        }),
      );
    }
    return undefined;
  }

  if (opacityOnlyPreset(projectEffect.preset)) {
    if (hasTrueMotionFlags(cueMotion)) {
      warnings.push(
        Object.freeze({
          code: MIGRATION_WARNING_CODES.STALE_CINEMATIC_MOTION_SUPPRESSED,
          path: `${pathPrefix}.motion`,
          message: `Preset điện ảnh (${projectEffect.preset}) bỏ qua override Shared Motion trên dòng.`,
        }),
      );
    }
    return undefined;
  }

  const effects = {};
  if (Object.hasOwn(cueMotion, 'enter')) {
    effects.entrance = cueMotion.enter
      ? { id: 'web-entry' }
      : buildEntranceFromV1(projectEffect, { enter: false });
  }
  if (Object.hasOwn(cueMotion, 'ink')) {
    effects.hookEntrance = cueMotion.ink
      ? { id: 'ink-reveal' }
      : projectEffect.preset === 'whisper'
        ? { id: 'whisper-grapheme', duration: projectEffect.entry }
        : null;
  }
  if (Object.hasOwn(cueMotion, 'wipe')) {
    effects.wordAnim = cueMotion.wipe
      ? buildWordAnimFromV1(projectEffect, { wipe: true })
      : buildWordAnimFromV1(projectEffect, { wipe: false });
  }
  if (Object.hasOwn(cueMotion, 'drift')) {
    if (projectEffect.preset === 'whisper') {
      warnings.push(
        Object.freeze({
          code: MIGRATION_WARNING_CODES.WHISPER_LINE_DRIFT_IGNORED,
          path: `${pathPrefix}.motion.drift`,
          message: 'Whisper dùng nhịp trôi riêng (-0.16em); bỏ qua cờ drift cục bộ trên dòng.',
        }),
      );
    } else {
      effects.continuous = cueMotion.drift
        ? { id: 'hold-drift', amountEm: -0.18 }
        : { id: 'none' };
    }
  }

  return Object.keys(effects).length > 0 ? { effects } : undefined;
}

function reattachConfirmedMarks(cleanCues, rawCues) {
  return cleanCues.map((cue, index) => {
    const rawWords = Array.isArray(rawCues?.[index]?.words) ? rawCues[index].words : [];
    const words = cue.words.map((word, j) => {
      const confirmed = rawWords[j]?.confirmed;
      if (confirmed !== undefined && typeof confirmed !== 'boolean') {
        throw new Error('Cờ confirmed của từ phải là boolean.');
      }
      return confirmed === true ? { ...word, confirmed: true } : word;
    });
    return { ...cue, words };
  });
}

/**
 * Deterministically converts a validated Studio V1 project (JSON string or object)
 * into a canonical V2 project without mutating input or discarding V1 snapshot backups.
 */
export function migrateV1ToV2(input) {
  let raw;
  let v1Snapshot;

  if (typeof input === 'string') {
    v1Snapshot = input;
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error('File project V1 không phải JSON hợp lệ.');
    }
    if (!isPlainObject(raw)) {
      throw new Error('File project V1 phải là một object JSON.');
    }
    if (raw.version === PROJECT_FILE_VERSION_V2) {
      throw new Error('File project đã ở version 2; không cần migrate từ V1.');
    }
    if (raw.version !== 1) {
      throw new Error(`File project V1 JSON phải có version 1 (nhận "${String(raw.version)}").`);
    }
  } else {
    if (!isPlainObject(input)) {
      throw new Error('Project V1 phải là một đối tượng hoặc chuỗi JSON hợp lệ.');
    }
    if (input.version === PROJECT_FILE_VERSION_V2) {
      throw new Error('Project đã ở version 2; không thể migrate như V1.');
    }
    if (input.version !== undefined && input.version !== 1) {
      throw new Error(`Phiên bản project V1 không hợp lệ: "${String(input.version)}".`);
    }
    raw = input;
    v1Snapshot = JSON.stringify(input);
  }

  const media = parseMediaContainer(raw.media);
  const validV1 = validateProject(raw);
  const cuesWithConfirmed = reattachConfirmedMarks(validV1.cues, raw.cues);
  const projectEffect = validV1.effect ?? PRESETS.classic;
  const warnings = [];

  const projectStyle = buildStyleFromV1Effect({
    effect: projectEffect,
    projectEffect: validV1.effect,
    localMotion: undefined,
    width: validV1.width,
    height: validV1.height,
    warnings,
    pathPrefix: 'project.effect',
  });

  const migratedCues = cuesWithConfirmed.map((cue, index) => {
    const pathPrefix = `cues[${index}]`;
    const nextCue = {
      text: cue.text,
      start: cue.start,
      words: cue.words,
    };
    if (cue.perspective !== undefined) {
      nextCue.perspective = cue.perspective;
    }
    if (cue.attachment !== undefined) {
      nextCue.attachment = cue.attachment;
    }
    if (cue.timing !== undefined) {
      nextCue.timing = cue.timing;
    }
    if (cue.hook === true) {
      nextCue.hook = true;
    }

    if (cue.effect !== undefined) {
      // V1 stored full per-line effect objects: keep full line ownership intact
      // so future project-level edits do not overwrite an explicit V1 line style.
      const fullTarget = buildStyleFromV1Effect({
        effect: cue.effect,
        projectEffect: validV1.effect,
        localMotion: cue.motion,
        width: validV1.width,
        height: validV1.height,
        warnings,
        pathPrefix: `${pathPrefix}.effect`,
      });
      nextCue.styleOverride = {
        ...(opacityOnlyPreset(cue.effect.preset) ? { flowParticipation: 'pinned' } : {}),
        typography: fullTarget.typography,
        appearance: fullTarget.appearance,
        layout: fullTarget.layout,
        effects: {
          entrance: fullTarget.effects.entrance,
          hookEntrance: fullTarget.effects.hookEntrance ?? null,
          exit: fullTarget.effects.exit,
          wordAnim: fullTarget.effects.wordAnim,
          continuous: fullTarget.effects.continuous,
        },
      };
      warnings.push(
        Object.freeze({
          code: MIGRATION_WARNING_CODES.LEGACY_FULL_CUE_OVERRIDE_PRESERVED,
          path: pathPrefix,
          message: `Dòng ${index + 1} có preset/kiểu đầy đủ từ V1 nên được giữ toàn bộ quyền ghi đè để bảo toàn giao diện cũ.`,
        }),
      );
    } else if (cue.motion !== undefined) {
      const sparseOverride = buildMotionOnlyOverride(
        projectEffect,
        cue.motion,
        warnings,
        pathPrefix,
      );
      if (sparseOverride !== undefined) {
        nextCue.styleOverride = sparseOverride;
      }
    }

    return nextCue;
  });

  const candidateV2 = {
    version: PROJECT_FILE_VERSION_V2,
    width: validV1.width,
    height: validV1.height,
    durationInFrames: validV1.durationInFrames,
    style: projectStyle,
    cues: migratedCues,
  };
  if (validV1.videoTrack !== undefined) {
    candidateV2.videoTrack = validV1.videoTrack;
  }
  if (validV1.backgroundEffects !== undefined) {
    candidateV2.backgroundEffects = validV1.backgroundEffects;
  }
  if (validV1.videoDurationInFrames !== undefined) {
    candidateV2.videoDurationInFrames = validV1.videoDurationInFrames;
  }
  if (validV1.sections !== undefined) {
    candidateV2.sections = validV1.sections;
  }
  if (validV1.showSections === true) {
    candidateV2.showSections = true;
  }
  if (validV1.renderRange !== undefined) {
    candidateV2.renderRange = validV1.renderRange;
  }

  const validatedV2 = validateProjectV2(candidateV2);
  return {
    project: {
      ...validatedV2,
      media,
    },
    v1Snapshot,
    warnings: Object.freeze(warnings),
  };
}
