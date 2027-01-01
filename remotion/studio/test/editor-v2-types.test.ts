import type {
  EditorActionV2,
  EditorStateV2,
  ParseAnyProjectResult,
} from '../editor-v2.mjs';
import {
  canRedoV2,
  canUndoV2,
  createEditorV2,
  editorReducerV2,
  parseAnyProjectFile,
  toProjectV2,
} from '../editor-v2.mjs';
import type { ProjectV2 } from '../project-v2.mjs';

const state: EditorStateV2 = createEditorV2({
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
});

const nextState = editorReducerV2(state, {
  type: 'updateCueStyleOverride',
  cueIndex: 0,
  patch: {
    typography: { font: 'cormorant' },
    effects: { hookEntrance: null },
  },
});

const badTemplateAction: EditorActionV2 = {
  type: 'applyTemplate',
  // @ts-expect-error applyTemplate requires a canonical TemplateId.
  templateId: 'non-existent',
};

const badOverrideAction: EditorActionV2 = {
  type: 'updateCueStyleOverride',
  cueIndex: 0,
  patch: {
    effects: {
      // @ts-expect-error fade-in override cannot carry stagger parameter.
      entrance: { id: 'fade-in', stagger: 0.1 },
    },
  },
};

const projectSnapshot: ProjectV2 = toProjectV2(nextState);
const loaded: ParseAnyProjectResult = parseAnyProjectFile('{}');
const undoFlag: boolean = canUndoV2(nextState);
const redoFlag: boolean = canRedoV2(nextState);

void badTemplateAction;
void badOverrideAction;
void projectSnapshot;
void loaded;
void undoFlag;
void redoFlag;
