import {emptyVisual,newShot} from '../../app/shared/creative-v2.ts';
import {newSequence} from '../../app/shared/sequences.ts';
const identity=(id,fields)=>({...emptyVisual(),id,fields,referenceUses:[]});
/** Deterministic acceptance fixture reconstructed from the approved plan's Mara/Lola examples. No AI calls. */
export function horrorPlan(){
 const characters=[
  {name:'Mara',description:'Young adult Filipina, black hair tied back, faded blue T-shirt, brown trousers, smartphone.',identity:identity('mara',{Clothing:'Faded blue T-shirt and brown trousers',Hair:'Black hair tied back'})},
  {name:'Lola Ising',description:'Elderly Filipina, silver hair in a low bun, cream blouse, dark green long skirt, wooden cross necklace.',identity:identity('lola',{Clothing:'Cream blouse, dark green long skirt, wooden cross necklace',Hair:'Silver hair in a low bun'})},
  {name:'Lola duplicate',description:'The same physical appearance as Lola Ising, elderly Filipina, silver low bun, cream blouse, dark green skirt, wooden cross. Unnaturally still.',identity:identity('duplicate',{Clothing:'Cream blouse, dark green long skirt, wooden cross necklace',Hair:'Silver hair in a low bun'})}
 ];
 const house={name:'Barrio house',description:'Traditional Philippine bamboo house interior at night, wooden table, amber oil lamp at left, moonlit window at right, woven walls.',identity:identity('house',{})};
 const names=['Mara hears the roof','Lola looks up','Mara walks to the window','A face at the window','Do not answer','The second Lola'];
 const seq=(id,kind,subjectId,patch={})=>({...newSequence(5),id,name:kind+' '+subjectId,kind,track:kind+subjectId,subjectId,description:kind+' '+subjectId,...patch});
 const shots=names.map((title,i)=>{
  const cast=i===5?['mara','lola','duplicate']:i===1?['lola']:i===4?['mara','lola']:['mara'];
  const wide=i!==3;
  const q={...newShot(5,title),id:'horror-shot-'+i,characterIds:cast,fields:{Framing:wide?'Full-body side view':'Close-up'},camera:'Static'};
  q.sequences=[seq(q.id+'-house','background','house',{description:house.description,perspective:wide?'wide interior':'close window',reuseKey:wide?'house-wide':'house-close'}),
   ...cast.map(id=>seq(q.id+'-'+id,'character',id,{alpha:true,method:id==='duplicate'?'static':'frames',frameHint:i===0?3:4,
    perspective:wide?'side profile':'close-up',description:id==='duplicate'?'Unnaturally still, cold moonlight':'Natural anatomy, same clothing and lighting',
    action:i===2?'walking right':i===1?'eyes lift toward roof':i===0?'eyes lift then head turns':'subtle expression changes',
    poses:i===0?['0s - looking down at phone','1.5s - eyes lift','3.5s - head turns left']:i===2?['left heel contact','weight drops','right foot passes','right heel contact']:['looking ahead','eyes lift','concerned gaze','slight head turn']})),
   seq(q.id+'-light','lighting','',{method:'procedural',action:'soft lighting flicker'}),
   ...(i===4?[seq(q.id+'-dialogue-mara','dialogue','mara',{method:'audio',start:0,end:2,description:'Lola, who is outside?'}),seq(q.id+'-dialogue-lola','dialogue','lola',{method:'audio',start:2.2,end:5,description:'Do not answer the window.'})]:[])];
  return q;
 });
 return {schemaVersion:2,title:'Do Not Answer the Window',logline:'Mara hears her grandmother outside while Lola sits beside her.',storyArc:'A sound interrupts an ordinary evening. Mara discovers an impossible duplicate.',script:{Setup:'Mara checks her phone.',Resolution:'A second Lola waits outside.'},continuity:'Keep Mara, Lola, their clothes and the bamboo house unchanged. The duplicate shares Lola’s physical identity.',characters,environments:[house],props:[],artDirection:{...emptyVisual(),fields:{'Art style':'Photorealistic','Lighting style':'Amber oil lamp and cool moonlight'}},scenes:[{title:'Do not answer',seconds:30,beat:'A familiar voice comes from outside.',narration:'',dialogue:[],characters:characters.map(c=>c.name),environment:house.name,shot:'Wide interior to close-up',art:'Photorealistic Philippine rural horror',motion:'Timed reactions and walking',transition:'Cut',audio:'Quiet room tone and two-person dialogue',sourceIds:[],production:{id:'horror-scene',objective:'Reveal the duplicate without changing physical identity.',emotion:'Dread',style:{},shots}}]};
}
export const scenarios=[['B01','Photorealistic Mara reference'],['B02','Photorealistic Lola reference'],['B03','Bamboo house continuity'],['B04','Mara looks up at 1.5 seconds, turns at 3.5 seconds'],['B05','Lola looks toward the roof'],['B06','Walking sequence'],['B07','Wide to close-up'],['B08','Two-character dialogue'],['B09','Duplicate shares Lola identity'],['B10','Complete 30-second horror film']];
