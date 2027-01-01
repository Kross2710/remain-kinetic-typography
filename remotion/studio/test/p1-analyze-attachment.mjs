// Frame-by-frame evidence for the original clip-attached export.
// Run: node studio/test/p1-analyze-attachment.mjs <mp4> <evidence.json>
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const [input, output] = process.argv.slice(2);
assert.ok(input && output, 'provide input MP4 and output JSON');
const metadata = JSON.parse(execFileSync('ffprobe', ['-v','error','-select_streams','v:0','-show_entries','stream=width,height,nb_frames','-of','json',input]));
const {width,height,nb_frames} = metadata.streams[0];
const crop = {x:Math.round(width*.1),y:Math.round(height*.84),w:Math.round(width*.8),h:Math.round(height*.1)};
const rgb = execFileSync('ffmpeg',['-v','error','-i',input,'-vf',`crop=${crop.w}:${crop.h}:${crop.x}:${crop.y}`,'-f','rawvideo','-pix_fmt','rgb24','pipe:1'],{maxBuffer:128*1024*1024});
const stride = crop.w * crop.h * 3;
assert.equal(rgb.length / stride, Number(nb_frames));
const profile = [];
for (let start=0; start<rgb.length; start+=stride) {
  let mass=0;
  for(let i=start;i<start+stride;i+=3) mass+=Math.max(0,rgb[i]-rgb[i+2]-20);
  profile.push(mass);
}
const peak=Math.max(...profile);
assert.ok(peak>1000,'gold glyph pixels are present');
const normalized=profile.map(value=>value/peak);
assert.ok(normalized[0]<.01);
assert.ok(normalized[6]>.1 && normalized[6]<.8);
assert.ok(normalized[12]>.95 && normalized[60]>.95 && normalized[78]>.95);
assert.ok(normalized[84]>.1 && normalized[84]<.8);
assert.ok(normalized[89]<.02);
const evidence={input,frameCount:profile.length,crop,profile,normalized,pass:6,fail:0};
writeFileSync(output,JSON.stringify(evidence,null,2));
console.log(JSON.stringify({input,frames:profile.length,samples:Object.fromEntries([0,3,6,9,12,60,78,81,84,87,89].map(f=>[f,normalized[f]])),assertions:6,pass:true}));
