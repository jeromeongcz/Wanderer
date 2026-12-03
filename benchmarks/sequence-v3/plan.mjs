import {newSequence} from '../../app/shared/sequences.ts';
import {emptyVisual,newShot} from '../../app/shared/creative-v2.ts';
const identity=(id,fields={})=>({...emptyVisual(),id,fields,referenceUses:[]});
export function forestPlan({minutes=false,withActions=false}={}){
  const roster=[{name:'Traveler',description:'An adult traveler with an olive hood, russet wool coat, leather boots and warm lantern light.',identity:identity('traveler',{Clothing:'Olive hood and russet coat'})}];
  const forest={name:'Ancient forest',description:'Ancient cedars, blue-green dusk, low mist and amber lantern glow.',identity:identity('cedar-forest')};
  const props=[{name:'Lantern',description:'Brass lantern with amber glass',...identity('lantern')}];
  const narration=['The forest grew quiet as the traveler followed the last light.','Then the trees seemed to lean closer.'];
  const makeShot=(key,seconds,close)=> {
    const sq=(id,kind,track,patch)=>({...newSequence(seconds),id:key+'-'+id,name:id.replaceAll('-',' '),kind,track,description:'Forest journey: '+id,...patch});
    return {...newShot(seconds,close?'Concerned close-up':'Full-body tracking'),id:key,characterIds:['traveler'],objectIds:['lantern'],camera:'Tracking',fields:{Framing:close?'Upper-body side view':'Full-body side view',Continuity:'Preserve rightward travel, pace, coat and lantern light',Narration:narration[+close]},sequences:[
      sq('distant-forest','background','distance',{subjectId:'cedar-forest',action:'slow horizontal scroll',perspective:'side profile',reuseKey:'distance'}),
      sq('tree-line','midground','tree-line',{subjectId:'cedar-forest',action:'medium horizontal scroll',perspective:'side profile',reuseKey:'tree-line',alpha:true}),
      sq('foliage','foreground','foliage',{subjectId:'cedar-forest',action:'fast horizontal scroll',perspective:'side profile',reuseKey:'foliage',alpha:true}),
      (()=>{
        const walk=sq('walk','character','traveler',{subjectId:'traveler',method:'frames',alpha:true,frameHint:8,loop:true,description:'Olive-hooded traveler walks continuously, facing right with steady foot contact.',perspective:'side profile',action:'rightward walk',poses:['left heel contact','left weight drops','right foot passes','left heel lifts','right heel contact','right weight drops','left foot passes','right heel lifts'],reuseKey:'traveler-walk',continuity:'Keep gait phase across the cut at second five.'});
        if(withActions&&key==='shot-0-0')Object.assign(walk,{actionSchemaVersion:1,actionCycle:{duration:1,phase:0,finalBehavior:'truncate'},actions:[{
          id:'forest-walk-gait-v1',name:'Rightward walking gait',category:'character',subjectId:'traveler',channel:'legs',timing:{type:'interval',start:0,end:1},
          objective:'Keep the traveler moving steadily toward the right.',description:'Alternate planted foot contact with a balanced weight transfer while preserving the same outfit and silhouette.',
          initialState:'left heel contact',progression:[{at:.5,state:'weight transfers through mid-stride',note:'Keep the torso balanced.'}],finalState:'right heel contact',direction:'rightward',speed:1,intensity:55,
          transition:{duration:.08,easing:'ease-in-out'},hold:false,productionMethod:'frames',keyStates:['left heel contact','right heel contact'],
          guidance:{positive:'full-body side view; preserve traveler identity and coat',negative:'background scenery; extra people',framing:'full body',perspective:'side profile',lighting:'amber lantern at blue dusk',transparency:'transparent',generationBackground:'white',alignment:'keep both boots visible'},
          dependencies:{previous:[],next:[],concurrent:[],requires:[],conflicts:[]},details:{bodyPosture:'balanced forward lean',limbPositions:'alternating leg contact',weightTransfer:'left to right',groundContact:'one planted foot at a time'},
        }]});
        return walk;
      })(),
      ...(close?[sq('reaction','expression','reaction',{subjectId:'traveler',method:'layered',description:'Concerned brow; compatible face detail for the walking frames.',action:'concerned reaction',start:.75})]:[]),
      sq('lantern-swing','object','lantern',{subjectId:'lantern',method:'layered',action:'swing from hand',loop:true,reuseKey:'lantern'}),
      sq('ground-fog','environment','mist',{subjectId:'cedar-forest',method:'procedural',action:'soft moving fog'}),
      sq('track-camera','camera','camera',{method:'procedural',action:close?'close-up tracking':'full-body tracking'}),
      sq('voice','narration','voice',{method:'audio',description:narration[+close]}),
    ]};
  };
  const scenes=Array.from({length:minutes?6:1},(_,i)=>{
    const lengths=minutes?[6,4]:[5,3],seconds=lengths[0]+lengths[1];
    return {title:i?'Deeper in the woods '+(i+1):'Forest journey',seconds,beat:'The traveler crosses a cedar grove as dusk settles.',narration:narration.join(' '),dialogue:[],characters:['Traveler'],environment:'Ancient forest',shot:'Wide tracking followed by a close-up',art:'Painterly layers and amber lantern glow',motion:'Walk and parallax',transition:'Cut',audio:'Narration and quiet forest',sourceIds:[],
      production:{id:'scene-'+i,objective:'Build suspense and continuity across the cut.',emotion:'Concern',style:{},shots:lengths.map((n,j)=>makeShot('shot-'+i+'-'+j,n,!!j))}};
  });
  return {schemaVersion:2,title:'Forest journey',logline:'A lone traveler follows a light through an ancient forest.',storyArc:'A traveler enters a grove, senses a presence and presses on.',script:{Setup:'A traveler enters the grove.',Resolution:'The traveler presses on.'},continuity:'Preserve the coat and the orange lantern.',characters:roster,environments:[forest],props,artDirection:{...emptyVisual(),fields:{'Art style':'Painterly dark folk tale','Color palette':'Deep teal, slate and amber','Lighting style':'Moonlit backlight and amber lantern'}},scenes};
}
