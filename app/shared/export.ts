export type QualityReport={frameSamples:number;nearBlackSamples:number;longestNearBlackSeconds:number;peakDb:number|null;maxSilence:number|null;captionCount:number;stagedDistinct:number;assetReferences:number;wallSeconds:number;concerns:string[]};
export type ExportOptions={resolution:'720p'|'1080p';fps:24|30;quality:'draft'|'looks'|'delivery';
  captions:'off'|'embedded'|'srt';transition:'Cut'|'Dip to black';sceneId:string|null};
export type ExportRecord={sequenceStale?:boolean;id:string;project_id:string;state:'queued'|'paused'|'running'|'completed'|'failed'|'interrupted'|'cancelled';stage:string;
  options:ExportOptions;priority:number|null;parent_id:string|null;saved_plan:number;done:number|null;total:number|null;created:number;updated:number;detail:string|null;
  result:{width:number;height:number;seconds:number;frames:number;audio:boolean;srt:boolean;bytes:number;timelineVersion?:number;quality?:QualityReport|null}|null};
export const defaultExport:ExportOptions={resolution:'1080p',fps:30,quality:'looks',captions:'embedded',transition:'Cut',sceneId:null};
