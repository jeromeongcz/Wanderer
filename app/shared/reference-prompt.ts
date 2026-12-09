/** Prompts for identity references. Local and deterministic. Shot artwork has its own compiler. */
import {renderingStyleByName} from './rendering-styles.ts';

export const referenceCompilerVersion='reference-2';
/** ComfyUI encodes long prompts in chunks, so this keeps prompts focused rather than meeting a hard limit. */
const wordBudget=120;

type Part={label:string;value:string};
export type ReferencePrompt={positive:string;negative:string;omitted:string[];visibleText:boolean;compiler:{version:string;wordBudget:number}};

const fieldOrder:Record<string,string[]>={
  character:['Ethnicity and race','Age','Clothing','Hair','Physical appearance','Facial characteristics','Accessories','Anatomy and proportions'],
  background:['Architecture','Location description','Environmental details','Lighting','Color palette','Landscape','Atmosphere'],
  // Relative scale describes handling (held, on a desk), which draws hands and furniture into a reference.
  object:['Materials','Colors'],
};
const framing:Record<string,string>={
  character:'one person, full body head to toe in frame, standing, neutral pose, plain studio background',
  background:'empty location, no people, wide establishing view',
  object:'only the object, entire object in frame, product photograph, plain studio background',
};
const unwanted:Record<string,string>={
  character:'multiple people, duplicate person, character sheet, multiple views, cropped body, scenery, deformed anatomy, extra fingers',
  background:'people, person, character, figure, split screen, multiple views',
  object:'person, people, hands, fingers, face, holding, room, scenery, multiple objects',
};

// Instructions to an author or renderer, and internal ids, describe nothing a picture can show.
const instruction=/\b(?:do not|don't|keep|maintain|preserve|follow|ensure|infer|alter|consistent|fixed canon|specified by|the brief|throughout)\b|\b[a-z]+_[a-z0-9_]+\b/i;
const absent=/^(?:no|none|not)\b/i;
// A reference shows one moment; how someone changes during the story belongs to shots.
const overTime=/\b(?:becomes?|later|initially|at first|as events)\b/i;
/** Only wording that asks for lettering to be seen. "No text" or "text artifacts" do not count. */
export const requiresVisibleText=(text:string)=>/\b(?:headline|masthead|signage|sign (?:reading|saying)|labell?ed|lettering|inscription|text (?:message|reading|saying)|reads?|written|message)\b/i.test(text)||/[“"][^“”"]{3,}[”"]/.test(text);

const words=(value:string)=>value.split(/\s+/).filter(Boolean).length;
const tidy=(value:string)=>value.replace(/\s+/g,' ').replace(/[\s.;,]+$/,'').trim();
/** Whole sentences and semicolon clauses. A phrase is never cut. */
const clauses=(value:string)=>String(value??'').split(/(?:[.!?](?=\s|$)(?![”"])|;|\n)+/).map(tidy).filter(Boolean);

export function compileReferencePrompt({kind,name,description='',fields={},style='Illustrated',theme='',tags=false}:{kind:string;name:string;description?:string;fields?:Record<string,string>;style?:string;theme?:string;tags?:boolean}):ReferencePrompt{
  const type=Object.hasOwn(framing,kind)?kind:'object';
  const technique=renderingStyleByName(style);
  // Wording about anatomy or subjects invites a person into places and objects.
  const styleText=[style,...String(technique?.positive??'').split(',')].map(s=>s.trim()).filter(s=>s&&(type==='character'||!/anatomy|face|skin|portrait|subject|character|figure|pose/i.test(s)));
  const look=[...new Set([...styleText,tidy(theme),'even lighting, detailed texture'].filter(Boolean))].join(', ');
  const authored=description+' '+Object.values(fields).join(' ');
  const visibleText=requiresVisibleText(authored);
  // A page or frame that carries a photograph needs the face in it.
  const showsPicture=type==='object'&&/\b(?:photo|photograph|portrait|picture)\b/i.test(name+' '+authored);
  const tail=[framing[type],look].join(', ')+(visibleText?'':', no text');
  const head=tags?'masterpiece, best quality':'';

  const detail:Part[]=fieldOrder[type]!.map(label=>({label,value:fields[label]??''}));
  // A character description tells the story and can pull scenery into the picture, so authored appearance wins.
  const described=['Physical appearance','Clothing','Hair'].some(label=>fields[label]?.trim());
  const summary:Part={label:'Description',value:description||name};
  const parts=type!=='character'?[summary,...detail]:described?detail:[...detail,summary];
  let left=wordBudget-words(tail)-words(head);
  const kept:string[]=[],omitted:string[]=[],seen=new Set<string>();
  // An object's name says what it is ("Blue Bicycle Bell"); a description often says only whose it is.
  const title=type==='object'?tidy(name):'';
  if(title){seen.add(title.toLowerCase());kept.push(title);left-=words(title);}
  for(const {label,value} of parts){
    for(const clause of clauses(value)){
      if(instruction.test(clause)||absent.test(clause)||overTime.test(clause))continue;
      const key=clause.toLowerCase();
      if(seen.has(key))continue;
      if(words(clause)>left){if(!omitted.includes(label))omitted.push(label);continue;}
      seen.add(key);kept.push(clause);left-=words(clause);
    }
  }
  // Without any authored detail the name is the only identity available.
  if(!kept.length)kept.push(tidy(name));
  const positive=[head,...kept,tail].filter(Boolean).join(', ');
  const negative=[
    ['Photorealistic','Documentary'].includes(style)?'anime, manga, cartoon rendering':'',
    technique?.negative??'',unwanted[type],'collage, comic panels, lowres, watermark',visibleText?'':'text',
    style==='Watercolor'||style==='Pixel Art'?'':'blurry',
  ].join(',').split(',').map(s=>s.trim()).filter(s=>s&&!(showsPicture&&s==='face')&&!(visibleText&&/\b(?:text|lettering|words)\b/i.test(s)));
  return {positive,negative:[...new Set(negative)].join(', '),omitted,visibleText,compiler:{version:referenceCompilerVersion,wordBudget}};
}
