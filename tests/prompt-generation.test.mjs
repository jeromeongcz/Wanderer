import test from 'node:test';
import assert from 'node:assert/strict';

// P2: the checkpoint formatter must lead the dispatched prompt with the visible subject, using the segments the compiler actually emitted.

const input=(state)=>({shot:{fields:{Framing:'Low angle inside a tram','Visual focus':'character',Narration:'VOICE_ONLY',Poses:'A traveler grips the rail'},camera:'Static'},
  sequence:{method:'frames',description:'A complete shot',action:'A traveler grips the rail',positive:'FUTURE_ONLY',negative:'',continuity:'Stable location'},
  scene:{},subjects:[],style:{},visual:{renderingStyle:'Photorealistic',visualTheme:''},draft:{},state,stateDirection:{preserve:'Same coat, rail and camera'}});

// P2: the strategy recorded with a dispatched prompt must say whether the subject-first reorder actually changed it.
test('a prompt the subject reorder cannot change is recorded as compiler order kept',async()=>{
  const {formatCheckpointPrompt}=await import('../app/server/sequence/visual-spec.mjs');
  const fragments=[{label:'Composition',value:'complete full-frame composition'},{label:'Visual focus',value:'The bell'}];
  // The composition fragment is written without its label, so the reorder cannot match every part and leaves the prompt alone.
  const compiled='complete full-frame composition, Visual focus: The bell';
  const sent=formatCheckpointPrompt(compiled,{model:'sdxl',renderingStyle:'Concept Art',fragments});
  assert.equal(sent.positive,compiled);
  assert.match(sent.strategy,/compiler order kept/);
});

test('a prompt the subject reorder changes is recorded as subject first',async()=>{
  const {formatCheckpointPrompt}=await import('../app/server/sequence/visual-spec.mjs');
  const fragments=[{label:'Composition',value:'complete full-frame composition'},{label:'Visual focus',value:'The bell'},{label:'Complete artwork direction',value:'Nico holds a blue bell'}];
  const compiled=fragments.map(f=>f.label+': '+f.value).join(', ');
  const sent=formatCheckpointPrompt(compiled,{model:'sdxl',renderingStyle:'Concept Art',fragments});
  assert.match(sent.positive,/^Complete artwork direction: /);
  assert.match(sent.strategy,/subject first/);
});
