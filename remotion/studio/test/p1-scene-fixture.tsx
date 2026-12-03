// Test-only harness: the real Scene in a correctly sized Remotion Player.
import {Player} from '@remotion/player';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Scene,type SceneProps} from '../Scene';

const root=createRoot(document.getElementById('root')!);
let revision=0;
Object.assign(window,{
  show(project:SceneProps['project'],frame=57,picking=false){
    flushSync(()=>root.render(<div id="p1-canvas" style={{width:project.width/2,height:project.height/2}}>
      <Player key={++revision} component={Scene}
        inputProps={{project,audioSrc:null,videoSrc:null,...picking?{onPickLyric:()=>{},onLyricPointerDown:()=>{}}:{}}}
        initialFrame={frame} durationInFrames={project.durationInFrames} fps={30}
        compositionWidth={project.width} compositionHeight={project.height}
        style={{width:'100%',height:'100%'}} controls={false} acknowledgeRemotionLicense/>
    </div>));
  },
});
