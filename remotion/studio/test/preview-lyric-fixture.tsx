import {Player,type PlayerRef} from '@remotion/player';
import {createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Scene,type SceneProps,defaultLyricCorners} from '../Scene';
import {PerspectiveEditor} from '../components/PerspectiveEditor';

const root=createRoot(document.getElementById('root')!);
const player=createRef<PlayerRef>();
const log:unknown[]=[];
let revision=0;
Object.assign(window,{
  log,
  show(project:SceneProps['project'], frame:number, editor=false, overlay=false){
    log.length=0;
    flushSync(()=>root.render(<div style={{position:'relative',width:640,height:360}}>
      <Player key={++revision} ref={player} component={Scene}
        inputProps={{project,audioSrc:null,videoSrc:null,...editor&&{
          onPickLyric:(index:number)=>log.push(['key',index]),
          onLyricPointerDown:(index:number)=>log.push(['pointer',index]),
        }}} initialFrame={frame} durationInFrames={project.durationInFrames}
        compositionWidth={project.width} compositionHeight={project.height} fps={30}
        style={{width:'100%',height:'100%'}} controls={false} acknowledgeRemotionLicense/>
      {overlay && <PerspectiveEditor focusOnlyMove corners={defaultLyricCorners()} onCommit={corners=>log.push(['nudge',corners])}/>}
    </div>));
  },
  seek(frame:number){flushSync(()=>player.current?.seekTo(frame));},
});
