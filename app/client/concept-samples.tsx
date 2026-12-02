import { Check, Sparkles } from 'lucide-react';

// Small procedural sample illustrations for genres and visual styles (160x90). Generated in code so there are no image files to
// maintain. They are examples of a mood, not artwork that is ever used in a project.
const rng=(seed:number)=>()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
const hash=(s:string)=>[...s].reduce((h,c)=>Math.imul(h^c.charCodeAt(0),16777619),2166136261)>>>0;
const stars=(n:number,seed:number,c='#fff',maxY=55)=>{const r=rng(seed);return Array.from({length:n},()=>`<circle cx="${(r()*160).toFixed(0)}" cy="${(r()*maxY).toFixed(0)}" r="${(r()*.9+.3).toFixed(1)}" fill="${c}" opacity="${(r()*.6+.3).toFixed(2)}"/>`).join('');};
const moon=(x:number,y:number,r:number,c='#fff1c9')=>`<circle cx="${x}" cy="${y}" r="${r*2.2}" fill="${c}" opacity=".16"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const crescent=(x:number,y:number,r:number,c:string,bg:string)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x+r*.45}" cy="${y-r*.1}" r="${r*.85}" fill="${bg}"/>`;
const ridge=(y:number,c:string,amp:number,seed:number,step=20)=>{const r=rng(seed);let d=`M0 90V${y}`;for(let x=0;x<=160;x+=step)d+=`L${x} ${(y-r()*amp).toFixed(0)}`;return `<path d="${d}V90Z" fill="${c}"/>`;};
const hill=(y:number,c:string)=>`<path d="M0 90V${y}Q40 ${y-14} 80 ${y}T160 ${y-4}V90Z" fill="${c}"/>`;
const tree=(x:number,b:number,h:number,c:string)=>`<path d="M${x} ${b}V${b-h*.5}M${x} ${b-h*.4}l-${h*.25} -${h*.25}M${x} ${b-h*.55}l${h*.28} -${h*.3}M${x} ${b-h*.7}l-${h*.18} -${h*.2}" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
const pine=(x:number,b:number,h:number,c:string)=>`<path d="M${x} ${b-h}l${h*.3} ${h}h-${h*.6}z" fill="${c}"/>`;
const castle=(x:number,b:number,c:string,lit='#ffd98a')=>`<g fill="${c}"><rect x="${x-18}" y="${b-22}" width="36" height="22"/><rect x="${x-22}" y="${b-34}" width="9" height="34"/><rect x="${x+13}" y="${b-34}" width="9" height="34"/><path d="M${x-22} ${b-34}l4.5 -9 4.5 9zM${x+13} ${b-34}l4.5 -9 4.5 9z"/><path d="M${x-6} ${b-22}l6 -14 6 14z"/></g><rect x="${x-2}" y="${b-12}" width="4" height="7" fill="${lit}"/><rect x="${x-19}" y="${b-26}" width="3" height="4" fill="${lit}"/>`;
const skyline=(c:string,seed:number,lit:string)=>{const r=rng(seed);let s='';for(let x=0;x<160;x+=14){const h=18+r()*34;s+=`<rect x="${x}" y="${90-h}" width="13" height="${h}" fill="${c}"/>`;for(let k=0;k<3;k++)if(r()>.4)s+=`<rect x="${x+3+k*3.5}" y="${90-h+5+k*8}" width="2" height="2.5" fill="${lit}" opacity=".85"/>`;}return s;};
const planet=(x:number,y:number,r:number,a:string,b:string)=>`<defs><radialGradient id="pl${x}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient></defs><ellipse cx="${x}" cy="${y}" rx="${r*1.8}" ry="${r*.38}" fill="none" stroke="${a}" stroke-width="1.4" opacity=".7" transform="rotate(-18 ${x} ${y})"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#pl${x})"/>`;
const rune=(x:number,y:number,r:number,c:string)=>{const pts=Array.from({length:5},(_,i)=>{const a=-Math.PI/2+i*4*Math.PI/5;return `${(x+r*.8*Math.cos(a)).toFixed(1)},${(y+r*.8*Math.sin(a)).toFixed(1)}`;}).join(' ');return `<g fill="none" stroke="${c}" stroke-width="1.1" opacity=".9"><circle cx="${x}" cy="${y}" r="${r}"/><circle cx="${x}" cy="${y}" r="${r*.78}"/><polygon points="${pts}"/></g>`;};
const bolt=(x:number,y:number,c:string)=>`<path d="M${x+4} ${y}l-9 14h6l-4 12 12 -17h-6z" fill="${c}"/>`;
const figure=(x:number,b:number,h:number,c:string,extra='')=>`<g fill="${c}"><circle cx="${x}" cy="${b-h*.86}" r="${h*.13}"/><path d="M${x-h*.16} ${b}l${h*.06} -${h*.62}h${h*.2}l${h*.06} ${h*.62}z"/>${extra}</g>`;
const hat=(x:number,y:number,s:number,c:string)=>`<path d="M${x-s} ${y}h${s*2}l-${s*.8} 0 -${s*.2} -${s*1.7}z" fill="${c}"/>`;
const sun=(x:number,y:number,r:number,c:string)=>`<circle cx="${x}" cy="${y}" r="${r*2.4}" fill="${c}" opacity=".18"/><circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const fog=(y:number,c='#fff',o=.18)=>`<ellipse cx="40" cy="${y}" rx="60" ry="6" fill="${c}" opacity="${o}"/><ellipse cx="120" cy="${y+6}" rx="55" ry="5" fill="${c}" opacity="${o}"/>`;
const lamp=(x:number,b:number,c:string)=>`<path d="M${x} ${b}V${b-30}" stroke="#14141f" stroke-width="2"/><circle cx="${x}" cy="${b-31}" r="14" fill="${c}" opacity=".25"/><circle cx="${x}" cy="${b-31}" r="3.4" fill="${c}"/>`;
const cloud=(x:number,y:number,s:number,c='#fff',o=.9)=>`<g fill="${c}" opacity="${o}"><ellipse cx="${x}" cy="${y}" rx="${s}" ry="${s*.38}"/><ellipse cx="${x+s*.5}" cy="${y-s*.18}" rx="${s*.55}" ry="${s*.34}"/><ellipse cx="${x-s*.45}" cy="${y-s*.1}" rx="${s*.5}" ry="${s*.3}"/></g>`;
const wrap=(id:string,top:string,bottom:string,body:string,after='')=>{
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><defs><linearGradient id="g${id}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="160" height="90" fill="url(#g${id})"/>${body}${after}</svg>`;
  return 'data:image/svg+xml;utf8,'+encodeURIComponent(svg);
};

const genreBody:Record<string,()=>string>={
  'AI decides':()=>wrap('ai','#2a1f55','#7a5ad6',stars(26,3)+`<path d="M80 18l5 15 15 5-15 5-5 15-5-15-15-5 15-5z" fill="#fff" opacity=".95"/><path d="M34 54l2.5 7 7 2.5-7 2.5-2.5 7-2.5-7-7-2.5 7-2.5z" fill="#ffd98a"/><path d="M124 50l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2z" fill="#9be7ff"/>`),
  Witchcraft:()=>wrap('wi','#1d1038','#5b2a86',stars(20,11,'#e9d4ff')+crescent(120,22,13,'#f1e4ff','#2a1450')+ridge(70,'#150a28',14,4)+rune(54,62,16,'#cfa4ff')+figure(100,76,34,'#0e0720')+hat(100,56,7,'#0e0720')),
  'Magic academy':()=>wrap('ma','#1a2a6b','#6f7fe0',stars(30,21,'#fff7d1')+moon(130,18,8)+ridge(72,'#141c4f',10,6)+castle(80,76,'#0d1340')+`<g fill="#ffd98a"><circle cx="36" cy="30" r="1.4"/><circle cx="52" cy="22" r="1"/><circle cx="108" cy="40" r="1.3"/></g>`),
  Superpowers:()=>wrap('sp','#ff9b5e','#7a2450',sun(122,30,10,'#ffe28a')+skyline('#2a0f2f',9,'#ffd98a')+figure(60,64,38,'#12081a',`<path d="M${60-6} ${64-24}l-14 14 6 4z" fill="#d6283e"/>`)+bolt(34,24,'#fff3a8')),
  'Dark fantasy':()=>wrap('df','#120a12','#4a1420',moon(118,24,11,'#d65a4e')+ridge(60,'#0a0508',26,12,14)+tree(40,78,46,'#050203')+tree(128,80,38,'#050203')+fog(74,'#b06070',.14)),
  'High fantasy':()=>wrap('hf','#4fa3c7','#f3d08a',sun(40,26,10,'#fff3c2')+ridge(60,'#5a8f7d',16,8)+hill(74,'#3b6d5c')+castle(112,66,'#e9e2d0','#e5a83c')+cloud(78,18,14,'#fff',.8)),
  'Urban fantasy':()=>wrap('uf','#2c1553','#d4558f',moon(124,20,8,'#fff0d8')+skyline('#150a2a',14,'#ffd98a')+rune(54,40,13,'#9be7ff')),
  Adventure:()=>wrap('ad','#f6a65a','#fbe3a0',sun(118,28,10,'#fff7d6')+ridge(58,'#8a5a44',24,15,16)+ridge(72,'#5b3a34',14,16)+hill(82,'#2f4a3a')+figure(40,82,26,'#1b140f',`<rect x="${40+3}" y="${82-22}" width="5" height="10" fill="#1b140f"/>`)),
  Horror:()=>wrap('ho','#0b1210','#2b3a33',moon(118,20,7,'#d9e8d0')+tree(44,82,52,'#020504')+tree(112,84,40,'#020504')+fog(70,'#b9d0c4',.2)+`<circle cx="76" cy="60" r="2" fill="#d33" opacity=".9"/>`),
  'Sci-fi':()=>wrap('sf','#0b1c3f','#0f6d8e',stars(32,31,'#cfefff')+planet(114,28,13,'#ffbf7a','#a03a2a')+ridge(74,'#06121f',10,17)+`<rect x="40" y="58" width="22" height="3" rx="1.5" fill="#7fe6ff"/><path d="M64 58l8 1.5-8 1.5z" fill="#7fe6ff"/>`),
  Drama:()=>wrap('dr','#f2a35e','#6c3a52',sun(104,48,12,'#ffe0a3')+hill(70,'#3a2236')+figure(54,76,32,'#1a0e1a')+figure(70,76,28,'#1a0e1a')),
  Comedy:()=>wrap('co','#ffd35a','#ff7aa8',`<circle cx="80" cy="38" r="17" fill="#fff3a8"/><circle cx="74" cy="34" r="2" fill="#4a2a1a"/><circle cx="86" cy="34" r="2" fill="#4a2a1a"/><path d="M71 42q9 9 18 0" stroke="#4a2a1a" stroke-width="2" fill="none" stroke-linecap="round"/>`+hill(78,'#5ac2a0')+`<g><circle cx="24" cy="24" r="3" fill="#6ad1ff"/><circle cx="136" cy="20" r="3" fill="#fff"/><rect x="30" y="50" width="5" height="5" fill="#fff" transform="rotate(25 32 52)"/><rect x="128" y="52" width="5" height="5" fill="#6ad1ff" transform="rotate(-20 130 54)"/></g>`),
  Mystery:()=>wrap('my','#1a2236','#5a6b85',fog(56,'#cfd8ea',.2)+skyline('#0c1220',19,'#9fb4d8')+lamp(46,82,'#ffd98a')+figure(104,82,34,'#080b14')+`<path d="M96 54h16l-3 -5h-10z" fill="#080b14"/>`),
  Folklore:()=>wrap('fo','#2a2038','#7a5a52',moon(124,22,9,'#ffe7b0')+hill(76,'#2c2030')+tree(52,80,54,'#120c16')+`<circle cx="80" cy="66" r="9" fill="#ffb347" opacity=".25"/><rect x="77" y="62" width="6" height="8" rx="1.5" fill="#ffb347"/>`),
  Isekai:()=>wrap('is','#8fe3ff','#ffc2e6',cloud(30,20,14)+cloud(126,28,12)+`<circle cx="104" cy="44" r="22" fill="#fff" opacity=".5"/><circle cx="104" cy="44" r="16" fill="none" stroke="#7a5ad6" stroke-width="3"/><circle cx="104" cy="44" r="10" fill="#fff"/>`+hill(78,'#6fd0a8')+figure(52,80,28,'#2b1e4a')),
  Documentary:()=>wrap('dc','#9fb4c4','#d9d2c0',`<rect x="0" y="62" width="160" height="28" fill="#6f7a74"/><g fill="#efe9d9"><rect x="44" y="30" width="6" height="32"/><rect x="58" y="30" width="6" height="32"/><rect x="72" y="30" width="6" height="32"/><rect x="86" y="30" width="6" height="32"/><rect x="100" y="30" width="6" height="32"/><path d="M40 30l34 -12 34 12z"/><rect x="40" y="62" width="68" height="4"/></g>`),
  Educational:()=>wrap('ed','#2aa6a0','#ffe08a',`<circle cx="80" cy="30" r="12" fill="#fff3a8"/><rect x="76" y="40" width="8" height="5" fill="#d9a83a"/><path d="M80 12v-6M62 20l-5 -4M98 20l5 -4" stroke="#fff3a8" stroke-width="2" stroke-linecap="round"/>`+`<path d="M80 52L40 58v20l40 -6z" fill="#fff"/><path d="M80 52l40 6v20l-40 -6z" fill="#e8f6f4"/><path d="M80 52v20" stroke="#2aa6a0" stroke-width="1.5"/>`),
};

const styleBody:Record<string,()=>string>={
  'AI decides':()=>genreBody['AI decides']!(),
  'Cinematic fantasy':()=>wrap('cf','#12304a','#e08a4a',moon(110,26,9,'#ffe7c0')+ridge(58,'#15283a',22,41)+ridge(70,'#0d1824',12,42)+hill(82,'#070d14'),`<rect width="160" height="90" fill="#000" opacity=".12"/><rect y="0" width="160" height="9" fill="#000"/><rect y="81" width="160" height="9" fill="#000"/>`),
  Anime:()=>wrap('an','#5ab8ff','#bfe9ff',cloud(34,26,16)+cloud(116,18,13)+sun(130,36,9,'#fff7a8')+hill(70,'#59c97a')+hill(80,'#2fa468')+figure(56,80,30,'#1a2a55')),
  'Stylized 3D':()=>wrap('3d','#c9b8ff','#ffd9e8',`<circle cx="50" cy="52" r="20" fill="#ff8fb3"/><circle cx="44" cy="46" r="7" fill="#fff" opacity=".35"/><rect x="82" y="40" width="30" height="30" rx="7" fill="#7ad0ff"/><rect x="82" y="40" width="30" height="9" rx="4" fill="#fff" opacity=".35"/><ellipse cx="80" cy="78" rx="52" ry="6" fill="#000" opacity=".12"/><circle cx="130" cy="30" r="9" fill="#ffd35a"/>`),
  'Dark folklore':()=>wrap('dk','#130f1c','#3a2a38',moon(122,22,8,'#e8d4a0')+hill(76,'#0c0910')+tree(56,80,56,'#050308')+`<circle cx="96" cy="64" r="11" fill="#ffb347" opacity=".22"/><rect x="93" y="60" width="6" height="8" rx="1.5" fill="#ffb347"/>`+fog(72,'#9a8aa8',.16)),
  Painterly:()=>wrap('pt','#e9b88a','#7aa6b8',`<g filter="url(#b)"><circle cx="40" cy="30" r="22" fill="#f4d58d" opacity=".8"/><ellipse cx="100" cy="50" rx="40" ry="18" fill="#5b8fa8" opacity=".85"/><ellipse cx="50" cy="72" rx="48" ry="14" fill="#6a8a5a" opacity=".9"/><circle cx="124" cy="24" r="14" fill="#d9776a" opacity=".7"/></g><defs><filter id="b"><feGaussianBlur stdDeviation="3.2"/></filter></defs>`),
  Realistic:()=>wrap('rl','#8fb5d8','#d8c9a8',ridge(52,'#6f7f7a',14,51)+hill(72,'#4a5d3a')+hill(84,'#33422a'),`<filter id="n"><feTurbulence baseFrequency=".9" numOctaves="2" seed="4"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .5  0 0 0 0 .5  0 0 0 .5 0"/></filter><rect width="160" height="90" filter="url(#n)" opacity=".35"/>`),
  Documentary:()=>wrap('dm','#8a9aa4','#c9c4b4',ridge(56,'#5f6b66',12,61)+hill(78,'#4a544c'),`<g stroke="#fff" stroke-width="1.6" fill="none" opacity=".85"><path d="M10 22v-12h12M138 10h12v12M10 68v12h12M138 80h12v-12"/></g><circle cx="146" cy="16" r="2.2" fill="#e5483e"/>`),
  Minimalist:()=>wrap('mn','#f4f1ea','#e7e1d4',`<circle cx="80" cy="42" r="15" fill="#d9573e"/><path d="M20 68h120" stroke="#2a2a2a" stroke-width="1.6"/>`),
};
export const genreArt=(name:string)=>(genreBody[name]??genreBody['AI decides']!)();
export const styleArt=(name:string)=>(styleBody[name]??styleBody['AI decides']!)();

/** Small illustrated option tiles. Single or multi select; `order` shows 1/2 on picked tiles for ordered picks. */
export function SampleGrid({items,art,selected,onPick,label,max}:{items:readonly string[];art:(name:string)=>string;selected:string[];
  onPick:(name:string)=>void;label:string;max?:number}){
  return <div className="sample-grid" role="group" aria-label={label}>{items.map(name=>{
    const i=selected.indexOf(name),on=i>=0;
    return <button key={name} type="button" className={'sample-tile'+(on?' on':'')} aria-pressed={on} onClick={()=>onPick(name)} title={name}>
      <span className="sample-cover"><img src={art(name)} alt="" width={160} height={90} loading="lazy"/>
        {on&&<span className="sample-check" aria-hidden="true">{max&&max>1?i+1:<Check size={11}/>}</span>}</span>
      <span className="sample-name">{name==='AI decides'&&<Sparkles size={11}/>} {name}</span>
    </button>;})}</div>;
}
