// TypeScript surface for the UI-only workspace layout prefs module (Phase 4).
export type VerticalGroupSizes = {upper: number; timeline: number};
export type HorizontalGroupSizes = {library: number; preview: number; inspector: number};
export type LayoutPrefs = {
  version: number;
  libraryCollapsed: boolean;
  vertical: VerticalGroupSizes;
  horizontal: HorizontalGroupSizes;
};
export type LayoutPrefsSource = 'default' | 'stored' | 'recovered';

export const LAYOUT_STORAGE_KEY: string;
export const LAYOUT_PREFS_VERSION: number;
export const PANEL_BOUNDS: Readonly<Record<'upper' | 'timeline' | 'library' | 'preview' | 'inspector', readonly [number, number]>>;
export const DEFAULT_LAYOUT_PREFS: LayoutPrefs;

export function parseLayoutPrefs(input: unknown): {prefs: LayoutPrefs; recovered: boolean};
export function serializeLayoutPrefs(prefs: LayoutPrefs): string;
export function readStoredLayoutPrefs(storage: Pick<Storage, 'getItem'> | null | undefined): {prefs: LayoutPrefs; source: LayoutPrefsSource};
export function writeStoredLayoutPrefs(storage: Pick<Storage, 'setItem'> | null | undefined, prefs: LayoutPrefs): boolean;