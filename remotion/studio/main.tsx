import {createRoot} from 'react-dom/client';
import Studio from './App';
import './theme.css';
import {validateProjectV2,type ProjectV2} from './project-v2.mjs';

// Task 6A.1 only: synthetic browser contexts on an isolated dev server.
const preview=import.meta.env.DEV && ['127.0.0.1','localhost','[::1]'].includes(location.hostname)
  && new URLSearchParams(location.search).get('task6a1')==='1';
const rawSeed=preview?(window as Window & {__task6a1Seed?:unknown}).__task6a1Seed:undefined;
const seed:ProjectV2|undefined=rawSeed===undefined?undefined:validateProjectV2(rawSeed);
createRoot(document.getElementById('root')!).render(<Studio v2Preview={preview} previewSeed={seed}/>);