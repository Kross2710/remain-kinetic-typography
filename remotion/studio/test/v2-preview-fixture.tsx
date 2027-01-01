// Isolated Phase 2A Remotion Player harness for canonical ProjectV2 fixtures.
import { Player } from '@remotion/player';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { Scene, type SceneProject } from '../Scene';

const root = createRoot(document.getElementById('root')!);
let revision = 0;
const picks: number[] = [];

type ShowOptions = {
  frame?: number;
  picking?: boolean;
  audioSrc?: string | null;
  videoSrc?: string | null;
  videoSources?: Record<string, string>;
};

Object.assign(window, {
  picks,
  show(project: SceneProject, optionsOrFrame: number | ShowOptions = 0, pickingArg = false) {
    const opts: ShowOptions =
      typeof optionsOrFrame === 'number'
        ? { frame: optionsOrFrame, picking: pickingArg }
        : optionsOrFrame;
    const frame = opts.frame ?? 0;
    const picking = Boolean(opts.picking);
    picks.length = 0;
    flushSync(() =>
      root.render(
        <div id="v2-canvas" style={{ width: project.width / 2, height: project.height / 2 }}>
          <Player
            key={++revision}
            component={Scene}
            inputProps={{
              project,
              audioSrc: opts.audioSrc ?? null,
              videoSrc: opts.videoSrc ?? null,
              ...(opts.videoSources ? { videoSources: opts.videoSources } : {}),
              ...(picking
                ? {
                    onPickLyric: (index: number) => picks.push(index),
                    onLyricPointerDown: (index: number) => picks.push(index),
                  }
                : {}),
            }}
            initialFrame={frame}
            durationInFrames={project.durationInFrames}
            fps={30}
            compositionWidth={project.width}
            compositionHeight={project.height}
            style={{ width: '100%', height: '100%' }}
            controls={false}
            acknowledgeRemotionLicense
          />
        </div>,
      ),
    );
  },
});
