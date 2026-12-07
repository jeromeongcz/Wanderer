/** Structured-action v1 types. Persisted times are seconds with millisecond precision. */
export const actionSchemaVersion = 1 as const;

export const actionCategories = ['character','object','environment','camera','audio'] as const;
export type ActionCategory = typeof actionCategories[number];

export const actionChannels = [
  'root','body','legs','arms','hands','head','eyes','face','mouth','clothing','hair',
  'object','environment','background','midground','foreground','particles','atmosphere',
  'lighting','camera','audio','narration','dialogue','music','ambience','sound',
] as const;
export type ActionChannel = typeof actionChannels[number];

export const actionEventKinds = ['state-change','trigger','exit','transition'] as const;
export type ActionEventKind = typeof actionEventKinds[number];
export type ActionTiming =
  | {type:'interval';start:number;end:number}
  | {type:'event';at:number;eventKind:ActionEventKind};

export type ActionGuidance = {
  positive:string; negative:string; framing:string; perspective:string; lighting:string;
  transparency:'opaque'|'transparent'|'partial'|'native-alpha'|'procedural'|'';
  generationBackground:string; alignment:string;
};
export type ActionProgression = {at:number;state:string;note:string};
export type ActionVisualState = {id:string;at:number;description:string;prompt:string;anchor?:{x:number;y:number;contactX?:number;contactY?:number}};
export type ActionDependencies = {previous:string[];next:string[];concurrent:string[];requires:string[];conflicts:string[]};
export type CharacterActionDetails = {
  bodyPosture:string;limbPositions:string;headOrientation:string;eyeDirection:string;facialExpression:string;
  handGesture:string;weightTransfer:string;balance:string;groundContact:string;clothingBehavior:string;hairBehavior:string;interaction:string;
};
export type ObjectActionDetails = {
  position:string;orientation:string;rotation:string;scale:string;attachment:string;contact:string;manipulation:string;interactionState:string;
};
export type EnvironmentActionDetails = {
  targetLayer:string;direction:string;speed:string;parallax:string;atmosphere:string;particleBehavior:string;density:string;lightingChange:string;
};
export type CameraActionDetails = {
  initialFraming:string;finalFraming:string;cameraPosition:string;trackingDirection:string;zoom:string;rotation:string;subjectFocus:string;transitionBehavior:string;
};
export type AudioActionDetails = {
  sourceId:string;speakerId:string;emotionalDelivery:string;volumeChanges:string;synchronization:string;pauses:string;
};
export type ActionDetails = CharacterActionDetails|ObjectActionDetails|EnvironmentActionDetails|CameraActionDetails|AudioActionDetails;

export type StructuredAction = {
  id:string; name:string; category:ActionCategory; subjectId:string; channel:ActionChannel;
  timing:ActionTiming; objective:string; description:string; initialState:string;
  progression:ActionProgression[]; finalState:string; direction:string; speed:number;
  intensity:number; transition:{duration:number;easing:string}; hold:boolean;
  productionMethod:'static'|'frames'|'procedural'|'layered'|'rig'|'audio'|'unsupported';
  keyStates:string[]; guidance:ActionGuidance; dependencies:ActionDependencies; details:ActionDetails;
  visualStates?:ActionVisualState[];
  motionType?:import('./motion-intent.ts').MotionType;
};

export type ActionCycle = {
  duration:number; phase:number; finalBehavior:'truncate'|'exit'|'continue';
};

export type ActionPlanningStatus = 'available'|'enhancement-required'|'legacy-compatible'|'unsupported-version';
export type ActionCompatibility={firstSequenceId:string;firstActionId:string;secondSequenceId:string;secondActionId:string;status:'conflicting'|'requires-combined-pose'|'available-but-unverified'|'unverified-compatibility';tracksSeparated:boolean};

/** Round non-negative seconds to integer milliseconds using round-half-up. */
export function roundHalfUpMilliseconds(seconds:number):number {
  if(!Number.isFinite(seconds)||seconds<0)throw new RangeError('Time must be a finite non-negative number of seconds.');
  const scaled=seconds*1000;
  return Math.floor(scaled+0.5+Number.EPSILON*Math.max(1,Math.abs(scaled))*2);
}

/** Sequence-local authored seconds become wall-clock milliseconds exactly once. */
export function actionWallMilliseconds(sequence:{start:number;speed:number},localSeconds:number):number{
  return roundHalfUpMilliseconds(sequence.start+localSeconds/sequence.speed);
}

/** Accept a rounded local boundary only when the actual evaluated wall clock also fits.
 * Do not accept a genuine local overrun just because it lands on the same video frame. */
export function actionTimeFitsSequence(sequence:{start:number;end:number;speed:number},localMs:number):boolean{
  const limit=roundHalfUpMilliseconds((sequence.end-sequence.start)*sequence.speed);
  return localMs<=limit&&actionWallMilliseconds(sequence,localMs/1000)<=roundHalfUpMilliseconds(sequence.end);
}

/** Speed has no effect on an explicitly static held interval. No moving action is eligible. */
export function staticHoldSpeedRepair(action:Pick<StructuredAction,'productionMethod'|'timing'|'hold'|'speed'>):number|null{
  return action.productionMethod==='static'&&action.timing.type==='interval'&&action.hold===true&&action.speed===0?1:null;
}

export function normalizeActionSeconds(seconds:number):number {
  return roundHalfUpMilliseconds(seconds)/1000;
}

export function actionPlanningStatus(sequence:{kind?:string;method?:string;action?:string;actions?:unknown;actionSchemaVersion?:number}):ActionPlanningStatus {
  if((sequence.actions!==undefined||sequence.actionSchemaVersion!==undefined)&&sequence.actionSchemaVersion!==actionSchemaVersion)return 'unsupported-version';
  if(sequence.actions!==undefined&&Array.isArray(sequence.actions)&&sequence.actions.length>0)return 'available';
  const animated=sequence.method!==undefined&&sequence.method!=='static'&&sequence.method!=='audio';
  const movement=['character','expression','face','mouth','object','camera'].includes(sequence.kind??'')||
    (['environment','background','midground','foreground','lighting'].includes(sequence.kind??'')&&animated);
  return movement||Boolean(sequence.action?.trim())?'enhancement-required':'legacy-compatible';
}
