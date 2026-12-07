import {Player,type PlayerRef} from '@remotion/player';
import {createRef} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Scene,type SceneProps} from '../Scene';
// The full chrome stylesheet is imported on purpose. The isolation E2E proves
// that none of these selectors (or the tokens they consume) reach the
// composition's pixels while the Player is their descendant.
import '../theme.css';

const root=createRoot(document.getElementById('root')!);
const player=createRef<PlayerRef>();
let revision=0;
Object.assign(window,{
  show(project:SceneProps['project'], frame:number, boxWidth:number, boxHeight:number){
    flushSync(()=>root.render(<div id="isolation-canvas" style={{position:'relative',width:boxWidth,height:boxHeight,background:'#000'}}>
      <Player key={++revision} ref={player} component={Scene}
        inputProps={{project,audioSrc:null,videoSrc:null}}
        initialFrame={frame} durationInFrames={project.durationInFrames}
        compositionWidth={project.width} compositionHeight={project.height} fps={30}
        style={{width:'100%',height:'100%'}} controls={false} acknowledgeRemotionLicense/>
    </div>));
  },
});