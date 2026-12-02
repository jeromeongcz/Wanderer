import type { Series } from './series.ts';
import type { Timeline } from './timeline.ts';
import type { ExportRecord } from './export.ts';
import type { SceneSound } from './sound.ts';
import type { MotionRecord } from './motion.ts';
import type { AiMeta, Creative, Provider, Route, Routes } from './creative.ts';
// Four workflow steps. Stored step values: 0 Creative Studio, 1 Visuals & Animation, 2 Compose and Refine, 3 Export & Publish.
// (Schema version 2 migrated the former five-step values; see app/server/store.mjs.)
export const steps = ['Creative Studio', 'Visuals & Animation', 'Compose and Refine', 'Export & Publish'] as const;
export const formats = ['16:9', '9:16', '1:1'] as const;
export const kinds = ['Original short story','Original series','Facts & discoveries','Mysteries','Folklore','History & documentary','Science & education','Custom'] as const;
export type Project = { id:string; title:string; format:typeof formats[number]; kind:typeof kinds[number]; premise:string; step:number; updated:number; title_custom:number };
export type Scene = { id:string; project_id:string; title:string; asset_id:string|null; duration:number|null; trim_in:number; created:number };
export type Asset = { id:string; scene_id:string|null; project_id?:string; process?:string; localArtwork?:boolean; nativeExport?:boolean; priority?:number; saved_plan?:number; route?:Route; resultMeta?:AiMeta|null; name:string; mime:string; bytes:number; created:number };
export type JobState = 'queued'|'paused'|'running'|'completed'|'failed'|'interrupted'|'cancelled'|'limit';
export type Job = { id:string; scene_id:string|null; project_id?:string; process?:string; localArtwork?:boolean; nativeExport?:boolean; priority?:number; saved_plan?:number; route?:Route; resultMeta?:AiMeta|null; name:string; state:JobState; stage:string; done:number|null; total:number|null; created:number; updated:number; detail:string|null };
export type Notice = { id:string; job_id:string; title:string; detail:string; created:number; seen:0|1 };
export type LibraryEntry = {id:string;asset_id:string;digest:string;role:string;title:string;license:string;tags:string[]; approved:number|null;parent_id:string|null;created:number; mime:string;bytes:number};
export type ArtLayer = {scene_id:string;item_id:string};
import type { PublishKit } from './publish.ts';
export type Gate = { plan:boolean; visuals:boolean; compose:boolean; max:number };
export const gateMessages = ['Approve the creative plan in Creative Studio first.','Every scene needs artwork and approved motion in Visuals & Animation first.','Approve the composition in Compose and Refine first.'] as const;
export type State = { projects:Project[]; scenes:Scene[]; assets:Asset[]; jobs:Job[]; notices:Notice[]; unread:number; aiRoutes:Routes; aiLimits:Provider[]; creative:Record<string,Creative>; library:LibraryEntry[]; artLayers:ArtLayer[]; motion:Record<string,MotionRecord>; sound:Record<string,SceneSound>; exports:ExportRecord[]; timelines:Record<string,Timeline>;publish:Record<string,PublishKit>; gates:Record<string,Gate>; series:Series[] };
