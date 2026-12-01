export type TimelineEntry={id:string;title:string|null;duration:number|null;trimIn:number};
export type TimelineVersion={seq:number;label:string;created:number};
export type Timeline={version:number;cursor:number;entries:TimelineEntry[];history:TimelineVersion[]};
