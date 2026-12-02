import {audioWindow,dialogueLength} from '../../shared/sound.ts';
// All src values come from staged, sanitized names, not user-facing labels.
export function nativeAudio(track,spec,sceneSeconds,sceneStart=0,prefix='clip'){
  const window=audioWindow(spec,track.slot,track.duration);
  const offset=window.start,startSource=window.in;
  const available=Math.min(window.length,sceneSeconds-offset);
  if(window.muted||!(available>0))return '';
  const gain=track.slot==='voice'?spec.voiceGain:track.slot==='bed'?spec.bedGain:spec.effectGain;
  const create=(key,start,span,vol,trim=0)=>span>.001&&vol>0?
    `<audio class="clip" id="${prefix}-${key}" src="${track.src}" data-start="${(sceneStart+start).toFixed(4)}" data-media-start="${trim.toFixed(4)}" data-duration="${span.toFixed(4)}" data-track-index="${track.slot==='voice'?2:track.slot==='bed'?3:4}" data-volume="${vol}"></audio>`:'';
  const voice=audioWindow(spec,'voice',track.voiceDuration);
  if(track.slot!=='bed'||!spec.ducking||!(track.voiceDuration>0)||voice.muted||!voice.length)
    return create(track.slot,offset,available,gain,startSource);
  const begin=Math.max(0,Math.min(available,voice.start-offset));
  const end=Math.max(0,Math.min(available,voice.start+voice.length-offset));
  return create('bed-start',offset,begin,gain,startSource)+create('bed-duck',offset+begin,end-begin,gain*.36,startSource+begin)
    +create('bed-end',offset+end,available-end,gain,startSource+end);
}

export function nativeDialogue(clip,gain,sceneSeconds,sceneStart,prefix){
  const length=Math.min(dialogueLength(clip),sceneSeconds-clip.start);
  if(length<=.001||gain<=0||clip.gain<=0)return '';
  return `<audio class="clip" id="${prefix}" src="${clip.src}" data-start="${(sceneStart+clip.start).toFixed(4)}" data-media-start="${clip.sourceIn.toFixed(4)}" data-duration="${length.toFixed(4)}" data-track-index="5" data-volume="${gain*clip.gain}"></audio>`;
}
