import type { Sequence } from './sequences.ts';

export type Capability = 'supported' | 'unsupported' | 'unverified';
type Span = Pick<Sequence,'kind'|'method'|'start'|'end'> & Pick<Sequence,'fullFrame'>;
export const nativeSequenceMethods=['static','frames','procedural','audio'] as const;
export const sequenceMethodCapability = (method:string):Capability =>
  nativeSequenceMethods.some(value=>value===method) ? 'supported' : 'unsupported';

export function canProposeSequenceRepair(s:Sequence):boolean{
  return ['character','object','environment','lighting'].includes(s.kind)&&s.actionSchemaVersion===1&&
    !!s.actions?.length&&(sequenceMethodCapability(s.method)==='unsupported'||s.actions.some(a=>sequenceMethodCapability(a.productionMethod)==='unsupported'));
}

// Complete full-frame artwork or legacy background layers can provide coverage.
// The renderer evaluates half-open intervals, so touching clips are valid and gaps are not.
// Procedural effects never count as visual coverage.
export function hasBackgroundCoverage(seconds:number, sequences:readonly Span[]):boolean {
  if(!Number.isFinite(seconds)||seconds<=0)return false;
  let cursor=0;
  for(const s of sequences.filter(s=>s.kind==='background'&&['static','frames'].includes(s.method)&&
    Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.start>=0&&s.end<=seconds&&s.end>s.start)
    .sort((a,b)=>a.start-b.start)){
    if(s.start>cursor)return false;
    cursor=Math.max(cursor,s.end);
    if(cursor>=seconds)return true;
  }
  return false;
}

const visualKinds=new Set(['background','midground','foreground','character','expression','face','mouth','object','environment','lighting']);
export function fullFrameCompositionIssue(sequences:readonly Pick<Sequence,'id'|'name'|'kind'|'method'|'fullFrame'>[]):string|undefined{
  if(!sequences.some(s=>s.fullFrame))return;
  const separate=sequences.find(s=>!s.fullFrame&&visualKinds.has(s.kind)&&
    !(['environment','lighting'].includes(s.kind)&&s.method==='procedural'));
  return separate?`Complete shot artwork cannot be mixed with the separate visual layer “${separate.name}”. Add its visual changes to the complete-frame sequence.`:undefined;
}

// These names correspond to the active sequence renderer, not the older motion editor.
// Tracking is a fixed screen-space pan. Dolly and parallax do not imply a 3D camera.
export function sequenceCameraCapability(camera:string):{state:Capability; approximation?:string}{
  if(['Static','Pan','Tilt','Zoom','Shake','Focus'].includes(camera))return {state:'supported'};
  if(camera==='Dolly')return {state:'supported',approximation:'a 2D pan and scale change, not a 3D dolly'};
  if(camera==='Tracking')return {state:'supported',approximation:'a 2D pan, not automatic subject tracking'};
  if(camera==='Parallax')return {state:'supported',approximation:'a screen-space camera move; true depth requires compatible layers'};
  return {state:'unsupported'};
}
