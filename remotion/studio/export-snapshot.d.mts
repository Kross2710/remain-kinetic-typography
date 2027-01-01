import type {RenderRange} from './project.mjs';
import type {MediaInput, ProjectV2} from './project-v2.mjs';

type CanonicalProject = ProjectV2 & {media?: MediaInput};
type BoundFile = Readonly<{name: string; blob: Blob; version: string}>;
export type ExportBindings = {
  project: CanonicalProject;
  sessionContent: symbol;
  committedGeneration: number;
  expectedMedia?: MediaInput;
  audio?: BoundFile | null;
  video?: BoundFile | null;
  sources: Record<string, BoundFile | null | undefined>;
};

export type ExportSnapshot = Readonly<{
  project: Readonly<ProjectV2>;
  attachments: Readonly<{
    audio: BoundFile | null;
    video: BoundFile | null;
    clips: ReadonlyArray<Readonly<{mediaId: string; file: BoundFile}>>;
  }>;
  options: Readonly<{gpu: boolean}>;
}>;

export function prepareExportSnapshot(input: {
  /** App canonicalProject from toProjectV2, with the current ownership tokens. */
  project: CanonicalProject;
  sessionContent: symbol;
  projectGeneration: number;
  pendingFileReads: number;
  bindings: ExportBindings;
  /** Omit to inherit the committed selection, null for full duration. */
  exportRange?: RenderRange | null;
  gpu?: boolean;
}): ExportSnapshot;

export function buildRenderRequest(snapshot: ExportSnapshot): FormData;
