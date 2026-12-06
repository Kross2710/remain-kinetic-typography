import type { LoadedProjectV2 } from './project-v2.mjs';

export type MigrationWarningCode =
  | 'STALE_CINEMATIC_MOTION_SUPPRESSED'
  | 'WEB_MATCH_MOTION_IGNORED'
  | 'WHISPER_LINE_DRIFT_IGNORED'
  | 'LETTER_SPACING_PX_CONVERTED'
  | 'LEGACY_FULL_CUE_OVERRIDE_PRESERVED';

export type MigrationWarning = {
  readonly code: MigrationWarningCode;
  readonly path: string;
  readonly message: string;
};

export type MigrateV1ToV2Result = {
  project: LoadedProjectV2;
  v1Snapshot: string;
  warnings: readonly MigrationWarning[];
};

export declare const MIGRATION_WARNING_CODES: Readonly<
  Record<MigrationWarningCode, MigrationWarningCode>
>;

export declare function migrateV1ToV2(input: string | Record<string, unknown>): MigrateV1ToV2Result;
