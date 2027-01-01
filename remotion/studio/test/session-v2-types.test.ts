import type {
  MigrateV1SessionOutcome,
  SaveOutcomeV2,
  SessionRecordV2,
  SessionSnapshotV2,
} from '../session-v2.mjs';
import {
  DB_NAME_V2,
  buildSessionRecordV2,
  loadSessionV2,
  migrateV1SessionToV2,
  openStudioDbV2,
  saveSessionV2,
} from '../session-v2.mjs';
import { cloneTemplateStyle } from '../style-templates.mjs';

const sampleV2 = {
  version: 2 as const,
  width: 720 as const,
  height: 1280 as const,
  durationInFrames: 120,
  style: cloneTemplateStyle('classic'),
  cues: [
    {
      text: 'từng câu',
      start: 0,
      words: [
        { text: 'từng', start: 0 },
        { text: 'câu', start: 0.5 },
      ],
    },
  ],
};

const rec: SessionRecordV2 = buildSessionRecordV2({
  project: sampleV2,
  length: 120,
  media: { audio: { name: 'a.mp3', seconds: 4 }, video: null },
});

// @ts-expect-error buildSessionRecordV2 requires canonical ProjectV2 (version: 2, style).
const badLegacyRec = buildSessionRecordV2({ project: { width: 720, height: 1280, durationInFrames: 120, cues: [] }, length: 120 });

async function checkContracts(dbPromise: Promise<IDBDatabase>): Promise<void> {
  const db = await dbPromise;
  const migrated: MigrateV1SessionOutcome = await migrateV1SessionToV2({ v2Db: db });
  const saved: SaveOutcomeV2 = await saveSessionV2(db, { record: rec });
  const loaded: SessionSnapshotV2 | null = await loadSessionV2(db);
  void migrated;
  void saved;
  void loaded;
}

const dbName: string = DB_NAME_V2;
void badLegacyRec;
void checkContracts;
void openStudioDbV2;
void dbName;
