import type { View } from './editor.mjs';
import type { MigrationWarning } from './migrate-v1-to-v2.mjs';
import type { RenderRange } from './project.mjs';
import type { LoadedProjectV2, ProjectMedia, ProjectV2 } from './project-v2.mjs';
import type { MediaInput, MediaKind, MediaSource, StoredMedia } from './session.mjs';

export type { MediaInput, MediaKind, MediaSource, StoredMedia } from './session.mjs';

export type SessionRecordV2 = {
  version: number;
  json: string;
  savedAt: number | null;
  view: View | null;
  media: ProjectMedia;
};

export type MissingMediaReport = {
  audio: string | null;
  video: string | null;
  clipIds: string[];
};

export type SessionSnapshotV2 = {
  record: SessionRecordV2;
  media: { audio: StoredMedia | null; video: StoredMedia | null };
  clips: Record<string, StoredMedia>;
  missingMedia: MissingMediaReport;
  writeId: string | null;
};

export type SaveOutcomeV2 = {
  committed: boolean;
  writeId: string | null;
  quotaExceeded: boolean;
  failedKinds: MediaKind[];
  failedClipIds: string[];
  missingMedia: MissingMediaReport;
  record: SessionRecordV2;
};

export type LegacyV1BackupRecord = {
  version: 1;
  json: string;
  savedAt: number | null;
  view: View | null;
  media: unknown;
  backedUpAt: number;
};

export type MigrationStateStatus =
  | 'completed'
  | 'completed-metadata-only'
  | 'no-legacy-session'
  | 'reset-cleared';

export type MigrationStateRecord = {
  status: MigrationStateStatus;
  updatedAt: number;
  quotaExceeded?: boolean;
  canRetryMediaCopy?: boolean;
  failedKinds?: MediaKind[];
  failedClipIds?: string[];
  missingMedia?: MissingMediaReport;
  warningCount?: number;
  hasBackup?: boolean;
  writeId?: string;
};

export type MigrateV1SessionOutcome = {
  status:
    | MigrationStateStatus
    | 'already-exists'
    | 'already-reset'
    | 'skipped-concurrent-winner';
  committed: boolean;
  verified: boolean;
  writeId?: string | null;
  existingWriteId?: string | null;
  quotaExceeded?: boolean;
  failedKinds?: MediaKind[];
  failedClipIds?: string[];
  missingMedia?: MissingMediaReport;
  warnings?: readonly MigrationWarning[];
  backup?: LegacyV1BackupRecord;
  migrationState: MigrationStateRecord | null;
};

export declare const DB_NAME_V2: string;
export declare const DB_VERSION_V2: number;
export declare const SESSION_STORE_V2: string;
export declare const MEDIA_STORE_V2: string;
export declare const SESSION_KEY_V2: string;
export declare const LEGACY_V1_BACKUP_KEY: string;
export declare const MIGRATION_STATE_KEY: string;
export declare const SESSION_VERSION_V2: number;
export declare const JOB_KEY_V2: string;
export declare const QUOTA_NOTICE_V2: string;

export declare function openStudioDbV2(indexedDB?: IDBFactory): Promise<IDBDatabase>;

export declare function mediaTriState(
  media: Partial<Record<MediaKind, MediaSource>> | null | undefined,
): ProjectMedia;

export declare function buildSessionRecordV2(options: {
  project: ProjectV2 | LoadedProjectV2;
  cues?: ProjectV2['cues'];
  length: number;
  renderRange?: RenderRange | null;
  media?: Partial<Record<MediaKind, MediaSource>> | null;
  view?: View | null;
  savedAt?: number | null;
}): SessionRecordV2;

export declare function computeMissingMedia(
  json: string,
  storedMedia?: { audio?: StoredMedia | null; video?: StoredMedia | null },
  storedClips?: Record<string, StoredMedia | null>,
): MissingMediaReport;

export declare function saveSessionV2(
  db: IDBDatabase,
  options: {
    record: SessionRecordV2;
    media?: MediaInput;
    clips?: Record<string, StoredMedia>;
    expectedWriteId?: string | null;
  },
): Promise<SaveOutcomeV2>;

/**
 * Task 6A.3-A-R2-B (IA-02): the same atomic save as `saveSessionV2`, plus retirement
 * of the previous document's legacy recovery candidates inside the committed
 * replacement transaction. Callers route it through their existing serialized writer.
 */
export declare function replaceProjectDocumentV2(
  db: IDBDatabase,
  options: {
    record: SessionRecordV2;
    media?: MediaInput;
    clips?: Record<string, StoredMedia>;
    expectedWriteId?: string | null;
  },
): Promise<SaveOutcomeV2>;

export declare function loadSessionV2(
  db: IDBDatabase,
  options?: { pruneOrphans?: boolean },
): Promise<SessionSnapshotV2 | null>;

export declare function clearSessionV2(
  db: IDBDatabase,
  options?: { purgeBackup?: boolean; now?: number },
): Promise<void>;

export declare function readLegacyV1Backup(
  db: IDBDatabase,
): Promise<LegacyV1BackupRecord | null>;

export declare function readMigrationState(
  db: IDBDatabase,
): Promise<MigrationStateRecord | null>;

export declare function detectExistingV1Db(
  indexedDB?: IDBFactory,
  options?: { forceFallback?: boolean },
): Promise<boolean>;

export declare function openExistingV1DbReadOnly(
  indexedDB?: IDBFactory,
  options?: { forceFallback?: boolean },
): Promise<IDBDatabase | null>;

export declare function migrateV1SessionToV2(options: {
  indexedDB?: IDBFactory;
  v2Db: IDBDatabase;
  now?: number;
  allowMediaRetry?: boolean;
  expectedRetryWriteId?: string | null;
  forceFallbackDiscovery?: boolean;
  estimateQuota?: (
    entries: Map<string, StoredMedia>,
  ) => Promise<{ sufficient: boolean; availableBytes?: number; requiredBytes?: number }>;
  hooks?: {
    afterV1Read?: (migrated: unknown) => Promise<void> | void;
    beforeCommit?: (info: { metadataOnly: boolean }) => Promise<void> | void;
  };
}): Promise<MigrateV1SessionOutcome>;

export declare function rememberJobIdV2(id: string, storage?: Storage): void;
export declare function readJobIdV2(storage?: Storage): string | null;
export declare function forgetJobIdV2(storage?: Storage): void;
