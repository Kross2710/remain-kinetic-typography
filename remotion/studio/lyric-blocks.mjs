import {FPS,MAX_SECONDS} from './project.mjs';
import {clipSpans} from './video-track.mjs';

// Match the render comparison (frame / fps >= seconds) even at floating-point frame boundaries.
function firstFrame(seconds, fps) {
  const floor = Math.floor(seconds * fps);
  return floor / fps >= seconds ? floor : floor + 1;
}

function songWindows(cues, legacy = false) {
  const windows = [];
  let end = Infinity;
  for (let index = cues.length - 1; index >= 0; index--) {
    const cue = cues[index];
    if (!legacy && cue.attachment) continue;
    windows.push({cue,index,end});
    // Original starts remain boundary markers for legacy rows, even when a cue
    // gets an independent visibility window. Explicit rows ignore these markers.
    end = cue.start;
  }
  return windows.reverse();
}

export function activeSongCue(cues, frame, fps) {
  const time = frame / fps;
  let end = Infinity;
  for (let index = cues.length - 1; index >= 0; index--) {
    const cue = cues[index];
    if (cue.attachment) continue;
    const timing = cue.timing;
    if (timing) {
      const {startFrame,endFrame,offsetFrames} = timing;
      if (frame >= startFrame && frame < endFrame) return {cue,index,time:(frame-offsetFrames)/fps,end:(endFrame-offsetFrames)/fps};
    } else if (time >= cue.start && time < end) {
      return {cue,index,time,end};
    }
    end = cue.start;
  }
  return null;
}

// The segment offset maps from source frames back to the original attachment clock.
export function attachmentFrameDelta(span, segment) {
  return span.inFrame - span.startFrame - segment.offsetFrames;
}

function projectBlocks(cues, spans, length, legacy = false) {
  const blocks = [];
  function add(index, timing, lower, upper, span, delta = 0) {
    const projectedStart = timing.startFrame - delta;
    const projectedEnd = timing.endFrame - delta;
    const startFrame = Math.max(lower,projectedStart);
    const endFrame = Math.min(upper,projectedEnd);
    if (startFrame >= endFrame) return;
    const block = {index,startFrame,endFrame,...(span ? {clipId:span.id} : {}),
      canTrimStart:!legacy && startFrame === projectedStart,canTrimEnd:!legacy && endFrame === projectedEnd};
    blocks.push({block,timing,lower,upper});
  }
  for (const {cue,index,end} of songWindows(cues,legacy)) {
    add(index, (!legacy && cue.timing) || {startFrame:firstFrame(cue.start,FPS),endFrame:Number.isFinite(end)?firstFrame(end,FPS):length,offsetFrames:0}, 0, length);
  }
  if (!legacy) {
    const byId = new Map(spans.map(span => [span.id,span]));
    cues.forEach((cue,index) => {
      if (!cue.attachment) return;
      const timing = cue.timing ?? {startFrame:firstFrame(cue.start,FPS),endFrame:firstFrame(cue.attachment.end,FPS),offsetFrames:0};
      for (const segment of cue.attachment.segments) {
        const span = byId.get(segment.clipId);
        if (span) add(index,timing,span.startFrame,Math.min(span.endFrame,length),span,attachmentFrameDelta(span,segment));
      }
    });
  }
  return blocks.sort((a,b) => a.block.startFrame-b.block.startFrame || a.block.index-b.block.index);
}

// Web Match uses the original karaoke clock and does not expose timing handles.
export function lyricBlocks(cues, clips, length, legacy = false) {
  return projectBlocks(cues,clipSpans(clips ?? []),length,legacy).map(({block}) => block);
}

const outOfBounds = () => Error('Khối lời phải nằm trong giới hạn timeline.');
const overlaps = (a,b) => a.startFrame < b.endFrame && b.startFrame < a.endFrame;

export function editLyricBlock(cues, clips, length, block, action, deltaFrames) {
  if (!Number.isSafeInteger(deltaFrames) || !['move','start','end'].includes(action)) throw outOfBounds();
  if (!deltaFrames) return cues;
  const spans = clipSpans(clips ?? []);
  const before = projectBlocks(cues,spans,length);
  const target = before.find(({block:row}) => row.index === block.index && row.clipId === block.clipId);
  if (!target || (action === 'start' && !target.block.canTrimStart) || (action === 'end' && !target.block.canTrimEnd)) throw outOfBounds();
  const {index,clipId,startFrame,endFrame} = target.block;
  const shiftStart = action === 'end' ? 0 : deltaFrames;
  const shiftEnd = action === 'start' ? 0 : deltaFrames;
  if (startFrame+shiftStart < target.lower || endFrame+shiftEnd > target.upper || startFrame+shiftStart >= endFrame+shiftEnd) throw outOfBounds();
  const timing = {
    startFrame:target.timing.startFrame+shiftStart,
    endFrame:target.timing.endFrame+shiftEnd,
    offsetFrames:target.timing.offsetFrames+(action === 'move' ? deltaFrames : 0),
  };
  if (timing.startFrame < 0 || timing.endFrame > MAX_SECONDS*FPS || Math.abs(timing.offsetFrames) > MAX_SECONDS*FPS ||
      (!clipId && timing.endFrame > length)) throw outOfBounds();

  const next = cues.slice();
  next[index] = {...cues[index],timing};
  if (!clipId && !cues[index].timing) {
    // Record the predecessor's old exclusive end, not a position derived from
    // the edit. Skipping attachments matches the legacy song renderer.
    const predecessor = cues.findLastIndex((cue,i) => i < index && !cue.attachment);
    const previous = before.find(({block:row}) => row.index === predecessor && row.clipId === undefined);
    if (previous && !cues[predecessor].timing) next[predecessor] = {...cues[predecessor],timing:previous.timing};
  }
  const after = projectBlocks(next,spans,length).map(({block:row}) => row);
  for (const row of after) {
    if (row.index !== index) continue;
    if (after.some(other => other.index !== index && Boolean(row.clipId) === Boolean(other.clipId) && overlaps(row,other))) {
      throw Error('Khối lời không được chồng lên khối khác cùng nhóm.');
    }
  }
  return next;
}
