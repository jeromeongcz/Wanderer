import {actionSchemaVersion,actionWallMilliseconds,roundHalfUpMilliseconds} from './actions.ts';
import type {Sequence} from './sequences.ts';
import type {ActionOccurrence} from './action-playback.ts';

/** Evaluates action occurrences using authored seconds, quantizing only final boundaries. */
export function* actionOccurrences(sequence:Sequence):Generator<ActionOccurrence>{
  const actions=sequence.actions;
  if(!Array.isArray(actions)||sequence.actionSchemaVersion!==actionSchemaVersion)return;
  const sequenceStart=sequence.start,sequenceEnd=sequence.end,speed=sequence.speed;
  if(!Number.isFinite(sequenceStart)||!Number.isFinite(sequenceEnd)||sequenceStart<0||sequenceEnd<=sequenceStart||!Number.isFinite(speed)||speed<=0)throw new RangeError('Invalid action occurrence clock.');
  const cycle=sequence.actionCycle;
  if(!cycle){
    for(const action of actions){
      if(action.timing.type==='event'){
        const at=actionWallMilliseconds(sequence,action.timing.at);
        const end=roundHalfUpMilliseconds(sequenceEnd);
        if(at<end||(at===end&&['exit','transition'].includes(action.timing.eventKind)))yield {actionId:action.id,type:'event',eventKind:action.timing.eventKind,atMs:at};
      }else{
        const start=actionWallMilliseconds(sequence,action.timing.start),end=actionWallMilliseconds(sequence,action.timing.end);
        if(end>start)yield {actionId:action.id,type:'interval',startMs:start,endMs:end};
      }
    }
    return;
  }
  const cycleMs=roundHalfUpMilliseconds(cycle.duration),phaseMs=cycle.phase*1000;
  if(cycleMs<1||!Number.isFinite(phaseMs)||phaseMs<0||phaseMs>=cycle.duration*1000)throw new RangeError('Invalid action occurrence cycle.');
  const sequenceStartMs=roundHalfUpMilliseconds(sequenceStart),sequenceEndMs=roundHalfUpMilliseconds(sequenceEnd);
  for(const action of actions){
    for(let index=0;;index++){
      if(action.timing.type==='event'){
        const authoredAt=roundHalfUpMilliseconds(action.timing.at);
        // Endpoint events are the next cycle's start. Their first occurrence is cycle 1, never the initial sequence boundary.
        const cycleBoundary=index*cycleMs+authoredAt;
        const exact=sequenceStart+(cycleBoundary-phaseMs)/1000/speed;
        if(exact<sequenceStart-1e-9)continue;
        const at=roundHalfUpMilliseconds(exact);
        if(at>sequenceEndMs)break;
        if(at===sequenceEndMs&&!['exit','transition'].includes(action.timing.eventKind))break;
        if(at>=sequenceStartMs)yield {actionId:action.id,type:'event',eventKind:action.timing.eventKind,atMs:at,cycle:index};
      }else{
        const exactStart=sequenceStart+(index*cycleMs+action.timing.start*1000-phaseMs)/1000/speed;
        const exactEnd=sequenceStart+(index*cycleMs+action.timing.end*1000-phaseMs)/1000/speed;
        if(exactEnd<=sequenceStart+1e-9)continue;
        const start=exactStart<=sequenceStart?sequenceStartMs:roundHalfUpMilliseconds(exactStart);
        const end=Math.min(sequenceEndMs,roundHalfUpMilliseconds(exactEnd));
        if(start>=sequenceEndMs)break;
        if(end>start)yield {actionId:action.id,type:'interval',startMs:start,endMs:end,cycle:index};
      }
    }
  }
}

