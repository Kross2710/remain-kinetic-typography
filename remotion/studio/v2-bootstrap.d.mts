import type {
  MigrateV1SessionOutcome,
  MigrationStateRecord,
  SessionSnapshotV2,
} from './session-v2.mjs';
import type { StoredMedia } from './session.mjs';

/** Bootstrap lifecycle states consumed by `App.tsx`. */
export declare const BOOTSTRAP_LOADING: string;
export declare const BOOTSTRAP_CONSENT: string;
export declare const BOOTSTRAP_MIGRATING: string;
export declare const BOOTSTRAP_READY: string;
export declare const BOOTSTRAP_FAILED: string;

/** `migration-state` values that settle the legacy decision without a V2 session. */
export declare const TERMINAL_MIGRATION_STATES: Set<string>;

/**
 * Strictly read-only probe: does legacy `remain-studio` hold a real session record?
 * Never creates or upgrades the legacy database, and always closes it.
 */
export declare function hasLegacyV1Session(indexedDB?: IDBFactory): Promise<boolean>;

export type BootstrapOutcome = {
  /** Caller owns this handle and must close it. */
  db: IDBDatabase;
  state: string;
  snapshot: SessionSnapshotV2 | null;
  migration: MigrationStateRecord | null;
  hasBackup: boolean;
  migrationOutcome?: MigrateV1SessionOutcome;
};

/**
 * Opens `remain-studio-v2` and resolves the ordinary startup state. On failure the
 * returned database is already closed.
 */
export declare function bootstrapV2Session(options?: {
  indexedDB?: IDBFactory;
}): Promise<BootstrapOutcome>;

export declare function runV1Migration(options: {
  indexedDB?: IDBFactory;
  v2Db: IDBDatabase;
  allowMediaRetry?: boolean;
  expectedRetryWriteId?: string | null;
  estimateQuota?: (
    entries: Map<string, StoredMedia>,
  ) => Promise<{ sufficient: boolean; availableBytes?: number; requiredBytes?: number }>;
  hooks?: {
    afterV1Read?: (migrated: unknown) => Promise<void> | void;
    beforeCommit?: (info: { metadataOnly: boolean }) => Promise<void> | void;
  };
}): Promise<
  | { outcome: MigrateV1SessionOutcome; readbackFailed: true }
  | {
      outcome: MigrateV1SessionOutcome;
      readbackFailed: false;
      snapshot: SessionSnapshotV2 | null;
      migration: MigrationStateRecord | null;
      hasBackup: boolean;
    }
>;