// Test-only: keep the actual Scene and Player mounted across project changes.
import {useLayoutEffect} from 'react';
import {Player} from '@remotion/player';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {Scene,type SceneProps} from '../Scene';

const root=createRoot(document.getElementById('root')!);
const lifecycle={mounts:0,unmounts:0};
function MountedScene(props:SceneProps){
  useLayoutEffect(()=>{lifecycle.mounts++;return ()=>{lifecycle.unmounts++;};},[]);
  return <Scene {...props}/>;
}
Object.assign(window,{
  fontLifecycle:lifecycle,
  showFontProject(project:SceneProps['project']){
    // No keys and no changing component identity: update the existing Scene.
    flushSync(()=>root.render(<Player component={MountedScene}
      inputProps={{project,audioSrc:null,videoSrc:null}}
      initialFrame={15} durationInFrames={120} fps={30}
      compositionWidth={720} compositionHeight={1280}
      style={{width:360,height:640}} controls={false} acknowledgeRemotionLicense/>));
  },
  disposeFontScene(){flushSync(()=>root.render(null));},
});
