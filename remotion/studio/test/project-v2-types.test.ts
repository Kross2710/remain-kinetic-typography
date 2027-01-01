import type {
  LoadedProjectV2,
  ProjectMedia,
  ProjectV2,
} from '../project-v2.mjs';
import {
  PROJECT_FILE_VERSION_V2,
  parseProjectFileV2,
  serializeProjectV2,
  validateProjectV2,
} from '../project-v2.mjs';
import { migrateV1ToV2 } from '../migrate-v1-to-v2.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

const validV2: ProjectV2 = {
  version: 2,
  width: 720,
  height: 1280,
  durationInFrames: 120,
  style: cloneTemplateStyle('aurora'),
  cues: [
    {
      text: 'từng câu',
      start: 0,
      words: [
        { text: 'từng', start: 0, confirmed: true },
        { text: 'câu', start: 0.5, emphasis: true },
      ],
      styleOverride: {
        effects: {
          hookEntrance: null,
        },
      },
    },
  ],
};

// @ts-expect-error ProjectV2 must require version 2, never version 1.
const wrongVersion: ProjectV2 = { ...validV2, version: 1 };

// @ts-expect-error ProjectV2 must forbid legacy project-level effect field.
const forbiddenLegacyProjectEffect: ProjectV2 = { ...validV2, effect: { preset: 'classic' } };

const invalidCueLegacy: ProjectV2 = {
  ...validV2,
  cues: [
    {
      ...validV2.cues[0],
      // @ts-expect-error CueV2 must forbid legacy motion shadow field.
      motion: { wipe: true },
    },
  ],
};

const validated: ProjectV2 = validateProjectV2(validV2);
const serialized: string = serializeProjectV2({
  project: validated,
  media: { audio: 'remain.mp3', video: null },
});
const loaded: LoadedProjectV2 = parseProjectFileV2(serialized);
const mediaCheck: ProjectMedia = loaded.media;
const migrated = migrateV1ToV2('{"version":1}');
const versionCheck: 2 = PROJECT_FILE_VERSION_V2;

void wrongVersion;
void forbiddenLegacyProjectEffect;
void invalidCueLegacy;
void mediaCheck;
void migrated;
void versionCheck;
