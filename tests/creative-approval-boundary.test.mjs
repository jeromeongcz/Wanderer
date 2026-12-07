import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectProduction} from '../app/shared/creative-review.ts';
import {configDefault} from '../app/server/creative/schema.mjs';
import {validateMotionIntents} from '../app/server/creative/motion-intent.mjs';

const openIntent={id:'intent',subjectId:'mara',type:'folds into a moth while walking backward',visible:'Mara transforms into a moth',start:0,end:4,
  evidence:'Story direction',importance:'required',actionIds:[],coverage:'unresolved',reason:'No matching action yet.'};

test('open-ended motion descriptions validate and unresolved execution remains visible',()=>{
  const [intent]=validateMotionIntents([openIntent],{sequences:[],seconds:4,subjects:['mara']});
  assert.equal(intent.type,openIntent.type);
  assert.equal(intent.coverage,'unresolved');

  const shot={id:'shot',title:'Mara transforms',seconds:4,fields:{Poses:'Mara becomes a moth'},characterIds:['mara'],objectIds:[],camera:'Static',
    dialogue:[],motions:[{subjectId:'mara',action:'becomes a moth',capability:'painted shape-shifting',entranceSeconds:0,start:0,end:4,exitSeconds:0}],
    assets:[],reuseIds:[],style:{},sequences:[],motionIntents:[intent]};
  const draft={title:'Change',logline:'A change',storyArc:'Mara transforms',characters:[{name:'Mara',description:'Traveler',identity:{id:'mara',fields:{},referenceIds:[],referenceUses:[]}}],environments:[],props:[],
    artDirection:{fields:{Style:'illustrated'},referenceIds:[]},continuity:'',scenes:[{id:'scene',title:'Change',beat:'change',shot:'close-up',art:'moth',
      characters:['Mara'],environment:'',motion:'transformation',transition:'cut',audio:'wind',narration:'A change occurs.',dialogue:[],sourceIds:[],seconds:4,production:{id:'scene',shots:[shot]}}]};
  const config={...configDefault,duration:4,details:{research:'disabled',fields:{'Production plan format':'Sequences'}}};
  const review=inspectProduction({draft,config,kind:'Folklore',concept:'A change',library:[]});
  assert.equal(review.issues.some(issue=>issue.severity==='Blocking'),false,JSON.stringify(review.issues));
  assert.ok(review.issues.some(issue=>['Warning','Unverified'].includes(issue.severity)&&/Animation readiness/.test(issue.text)));
  const invalid=structuredClone(draft);invalid.scenes[0].production.shots[0].seconds=3;
  const invalidReview=inspectProduction({draft:invalid,config,kind:'Folklore',concept:'A change',library:[]});
  assert.ok(invalidReview.issues.some(issue=>issue.severity==='Blocking'&&/shot lengths must equal/.test(issue.text)));
});
