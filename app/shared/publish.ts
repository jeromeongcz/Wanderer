export const platforms=['youtube','tiktok','facebook','instagram'] as const;
export type Platform=typeof platforms[number];
export const platformNames:Record<Platform,string>={youtube:'YouTube',tiktok:'TikTok',facebook:'Facebook',instagram:'Instagram'};
// Documented per-platform text limits; Wanderer only checks length, it does not publish.
export const limits={title:100,description:5000,hashtags:30,youtubeTitle:100,youtubeText:5000,tiktok:2200,facebook:5000,instagram:2200} as const;
export type PlatformMeta={title:string;text:string};
export type PublishKit={version:number;title:string;description:string;hashtags:string[];thumbnailAssetId:string|null;platforms:Record<Platform,PlatformMeta>};
export const blankKit:PublishKit={version:0,title:'',description:'',hashtags:[],thumbnailAssetId:null,
  platforms:{youtube:{title:'',text:''},tiktok:{title:'',text:''},facebook:{title:'',text:''},instagram:{title:'',text:''}}};
export const tag=(raw:string)=>{const t=raw.trim().replace(/^#+/,'').replace(/[^\p{L}\p{N}_]/gu,'');return t?'#'+t.slice(0,40):'';};
export function parseTags(text:string):string[]{
  return [...new Set(text.split(/[\s,]+/).map(tag).filter(Boolean))].slice(0,limits.hashtags);
}
/** Platform text = base description plus hashtags, trimmed to that platform's limit. Deterministic, no AI. */
export function platformText(kit:Pick<PublishKit,'description'|'hashtags'>,platform:Platform){
  const max=platform==='tiktok'?limits.tiktok:platform==='instagram'?limits.instagram:platform==='facebook'?limits.facebook:limits.youtubeText;
  const tags=kit.hashtags.slice(0,platform==='instagram'?limits.hashtags:platform==='tiktok'?8:12).join(' ');
  const body=kit.description.trim();
  const room=Math.max(0,max-(tags?tags.length+2:0));
  return (body.slice(0,room)+(tags?'\n\n'+tags:'')).trim();
}
export function localDraft(title:string,logline:string,kind:string,genre:string[]):PublishKit{
  const hashtags=parseTags([kind,...genre.filter(g=>g!=='AI decides'),'AIVideo'].join(' '));
  const base:PublishKit={...blankKit,title:title.slice(0,limits.title),description:logline,hashtags};
  const platformsMeta=Object.fromEntries(platforms.map(p=>[p,{title:p==='youtube'?title.slice(0,limits.youtubeTitle):title.slice(0,limits.title),text:platformText(base,p)}])) as Record<Platform,PlatformMeta>;
  return {...base,platforms:platformsMeta};
}
