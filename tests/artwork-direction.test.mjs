import test from 'node:test';
import assert from 'node:assert/strict';
import {approveNarrative,compileNarrative,compileScene,narrativeSchema} from '../app/server/creative/staged.mjs';
import {settingsInput} from '../app/server/creative/schema.mjs';
import {formatCheckpointPrompt,leadWithSubject} from '../app/server/sequence/visual-spec.mjs';
import {shotReferenceConditioning} from '../app/shared/image-generation-v2.ts';
import {configDefault} from '../app/shared/creative.ts';

const p={title:'Bell',title_custom:1,premise:'A boy returns a bell',kind:'Original short story',format:'16:9'};
const config={...configDefault,duration:6,sceneCount:1,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
const raw={title:'Bell',logline:'A boy returns a bell',storyArc:'He rides in and leaves it.',script:[],
 characters:[{name:'Nico',description:'A boy who says thank you',fields:[{key:'Hair',value:'Short brown hair'},{key:'Clothing',value:'Blue shirt'},{key:'Personality',value:'Shy'}]}],
 environments:[{name:'Street',description:'A shop street'}],props:[],
 scenes:[{title:'Return',seconds:6,beat:'Nico arrives',narration:'',dialogue:[],characters:['Nico'],environment:'Street',sourceIds:[]}]};

test('a new script saves what each character looks like and never replaces written details',()=>{
 assert.ok(narrativeSchema.properties.characters.items.required.includes('fields'));
 const draft=compileNarrative(raw,null,p,config,'ns');
 assert.deepEqual(draft.characters[0].identity.fields,{Hair:'Short brown hair',Clothing:'Blue shirt'});
 const changed={...raw,characters:[{...raw.characters[0],fields:[{key:'Hair',value:'Long red hair'}]}]};
 assert.equal(compileNarrative(changed,draft,p,config,'ns').characters[0].identity.fields.Hair,'Short brown hair');
 const bare={...raw,characters:[{name:'Nico',description:'A boy'}]};
 assert.deepEqual(compileNarrative(bare,null,p,config,'ns').characters[0].identity.fields,{},'an older response is still accepted');
});

test('a scene plan cannot use the still-shot label as its description',()=>{
 const draft=approveNarrative(compileNarrative(raw,null,p,config,'ns'),p,config,'ns');
 const character=draft.characters[0].identity.id;
 const plan=description=>({objective:'Arrive',emotion:'Calm',style:[],shots:[{title:'Arrive',seconds:6,fields:[],characterIds:[character],objectIds:[],camera:'Static',narration:'',dialogue:[],movements:[],
   states:[{at:0,description,change:'new-composition',preserve:'',visibleSubjectIds:[character],focus:'Nico',framing:'Wide',visibleText:''}]}]});
 for(const label of ['Static composition','static.','No change'])assert.throws(()=>compileScene(plan(label),draft,draft.scenes[0],p,config,'ns'),/describe what each visual state shows/);
 assert.ok(compileScene(plan('Nico stands beside a still pond'),draft,draft.scenes[0],p,config,'ns'));
});

test('the dispatched shot prompt leads with its subject and keeps every part',()=>{
 const fragments=[{label:'Composition',value:'complete full-frame composition'},{label:'Visual focus',value:'The bell'},{label:'Complete artwork direction',value:'Nico holds a blue bell, close to the lens'},{label:'Rendering style',value:'Concept Art'}];
 const compiled=fragments.map(f=>f.label+': '+f.value).join(', ');
 const sent=formatCheckpointPrompt(compiled,{model:'sdxl',renderingStyle:'Concept Art',fragments}).positive;
 assert.match(sent,/^Complete artwork direction: Nico holds a blue bell, close to the lens, Visual focus: The bell/);
 assert.equal(sent.length,compiled.length);
 for(const f of fragments)assert.ok(sent.includes(f.label+': '+f.value));
 assert.equal(leadWithSubject(compiled+', hand-written extra',fragments),compiled+', hand-written extra','unknown text is left alone');
 assert.equal(formatCheckpointPrompt(compiled,{model:'sdxl',explicit:true,fragments}).positive,compiled);
});

test('stronger reference influence is opt-in and leaves explicit and style guidance alone',()=>{
 const standard=shotReferenceConditioning({kind:'character',weight:.75});
 assert.deepEqual([standard.weight,standard.startAt,standard.endAt],[.30,.25,.85]);
 const stronger=shotReferenceConditioning({kind:'character',weight:.75,strength:'stronger'});
 assert.deepEqual([+stronger.weight.toFixed(2),stronger.startAt,stronger.endAt],[.45,.1,.9]);
 assert.equal(shotReferenceConditioning({kind:'object',weight:.75,strength:'stronger'}).weight,.5);
 assert.equal(shotReferenceConditioning({kind:'object',weight:.75,explicit:true,strength:'stronger'}).weight,.75);
 assert.equal(shotReferenceConditioning({kind:'background',weight:.75,strength:'stronger'}).weight,.35);
 assert.equal(settingsInput(config).generation.referenceStrength,undefined,'existing settings are unchanged');
 assert.equal(settingsInput({...config,generation:{referenceStrength:'stronger'}}).generation.referenceStrength,'stronger');
 assert.throws(()=>settingsInput({...config,generation:{referenceStrength:'max'}}),/referenceStrength/);
});
