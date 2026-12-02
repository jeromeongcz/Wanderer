import { randomUUID,createHash } from 'node:crypto';
import { open, rename, readFile, rm, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile,spawn } from 'node:child_process';
import { CreativeError } from '../creative/providers.mjs';
import { defaultSound,dialogueLength,effects,slots } from '../../shared/sound.ts';
import {maxPhoneticSeconds,phoneticTiming} from './phonetic.mjs';
import {analyzeDialogue} from './activity.mjs';
const err=(status,message)=>new CreativeError(status,message);
const flite=fileURLToPath(new URL('./flite.py',import.meta.url));
const check=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
export function soundSpec(raw){
  if(!raw||!effects.includes(raw.effect)||typeof raw.color!=='string'||!/^#[0-9a-f]{6}$/i.test(raw.color)||
    !check(raw.strength,0,1)||!check(raw.speed,.25,3)||!check(raw.scale,.2,2)||!check(raw.x,0,1)||!check(raw.y,0,1)||
    !check(raw.start,0,60)||!check(raw.duration,.25,60)||!check(raw.voiceOffset,0,30)||
    typeof raw.captions!=='boolean'||typeof raw.speaker!=='boolean'||typeof raw.ducking!=='boolean'||
    !['voiceGain','bedGain','effectGain'].every(k=>check(raw[k],0,1))||
    raw.voiceGain+raw.bedGain+raw.effectGain>1.00001)throw err(400,'Use valid effect and volume controls. The gains must add up to 100% or less.');
  const cfg=Object.fromEntries(Object.keys(defaultSound).map(k=>[k,raw[k]]));
  if(raw.timing!==undefined){
    if(!raw.timing||typeof raw.timing!=='object'||Array.isArray(raw.timing)||Object.keys(raw.timing).some(k=>!slots.includes(k)))
      throw err(400,'Choose timing for a supported audio track.');
    const rows=Object.entries(raw.timing).map(([slot,v])=>{
      if(!v||!check(v.at,0,60)||!check(v.in,0,600)||!(v.out===null||check(v.out,v.in+.03,600))||typeof v.muted!=='boolean')
        throw err(400,'Check the scene start time and audio trim points.');
      return [slot,{at:slot==='voice'?0:v.at,in:v.in,out:v.out,muted:v.muted}];
    });
    if(rows.length)cfg.timing=Object.fromEntries(rows);
  }
  return cfg;
}
const sine=(f,t)=>Math.sin(f*t*2*Math.PI);
export function synthAmbience(duration,seed=43){
  const rate=24000,len=Math.floor(rate*duration)*2;
  const buff=Buffer.alloc(len+44);
  buff.write('RIFF');buff.writeUInt32LE(len+36,4);buff.write('WAVEfmt ',8);buff.writeUInt32LE(16,16);buff.writeUInt16LE(1,20);
  buff.writeUInt16LE(1,22);buff.writeUInt32LE(rate,24);buff.writeUInt32LE(rate*2,28);buff.writeUInt16LE(2,32);
  buff.writeUInt16LE(16,34);buff.write('data',36);buff.writeUInt32LE(len,40);
  let slow=0;
  for(let i=0;i<len/2;i++){
    const t=i/rate;seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    slow=slow*.95+.05*((seed&65535)/32768-1);
    const envelope=Math.max(0,Math.min(1,t/.22,(duration-t)/.55));
    const windy=.125*slow*(.5+.5*sine(.27,t));const bass=.068*sine(55,t)+.038*sine(82.4,t);
    const bells=.055*sine(328,t)*Math.exp(-((t+.45)%2.65)*3.3)+.028*sine(492,t)*Math.exp(-((t+1.55)%2.65)*4);
    buff.writeInt16LE(Math.round((windy+bass+bells)*envelope*32767),44+2*i);
  }
  return buff;
}
export function captionCues(text,seconds,phones){
  const chunks=[];
  for(const sentence of text.match(/[^.!?]+[.!?]*/g)??[text]){
    let line='';
    for(const word of sentence.trim().split(/\s+/)){
      if(line&&(line+' '+word).length>42){chunks.push(line);line='';}
      if(word)line+=(line?' ':'')+word;
    }
    if(line)chunks.push(line);
  }
  const weight=chunks.map(c=>c.split(/\s+/).length);
  const total=weight.reduce((a,b)=>a+b,0);
  const pauses=phones.filter(([a,b,p])=>p==='pau'&&a>.1&&b<seconds-.08&&b-a>.075);
  const matched=pauses.length===chunks.length-1;
  let cumulative=0;
  return chunks.map((text,i)=>{
    const estimated=seconds*cumulative/total;cumulative+=weight[i];
    const start=matched?(i?pauses[i-1][1]:(phones[0]?.[2]==='pau'?phones[0][1]:0)):estimated;
    const end=matched?(i<pauses.length?pauses[i][0]:seconds):seconds*cumulative/total;
    return {start,end,text};
  });
}
const voiceLabels={slt:'Flite SLT',rms:'Flite RMS'};
const knownVoice=id=>typeof id==='string'&&Object.hasOwn(voiceLabels,id);
const speechEnv=()=>Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|HOME|LANG|LC_[A-Z]+|TMPDIR|SystemRoot)$/.test(k)));
export async function installedVoices(){
  return new Promise(resolve=>{
    execFile('python3',[flite,'--list'],{env:speechEnv(),timeout:5000,maxBuffer:4096},(error,stdout)=>{
      if(error){resolve([]);return;}
      try{
        const raw=JSON.parse(stdout);
        resolve(Array.isArray(raw)?raw.filter(knownVoice).map(id=>({id,label:voiceLabels[id],language:'English (US)'})):[]);
      }catch{resolve([]);}
    });
  });
}
export function runSpeech(text,signal,voice='slt'){
  if(!knownVoice(voice))throw err(400,'Select a supported local voice.');

  return (async()=>{
    const cwd=await mkdtemp(join(tmpdir(),'wanderer-speech-'));
    try{
      const timeout=AbortSignal.any([signal,AbortSignal.timeout(15_000)]);
      await new Promise((resolve,reject)=>{
        const child=spawn('python3',[flite,cwd,voice],{cwd,env:speechEnv(),signal:timeout,stdio:['pipe','ignore','ignore']});
        child.once('error',()=>reject(err(503,'Local Flite is unavailable. Import a finished voice track instead.')));
        child.once('close',code=>code===0?resolve():reject(err(503,'Could not synthesize with '+voiceLabels[voice]+'. Check that voice’s local library; no alternative voice was used.')));
        child.stdin.on('error',()=>{});child.stdin.end(text);
      });
      const [bytes,info]=await Promise.all([readFile(join(cwd,'voice.wav')),readFile(join(cwd,'speech.json'),'utf8')]);
      const v=JSON.parse(info);
      if(v.voice!==voice||!check(v.seconds,.03,60)||!Array.isArray(v.phones)||bytes.length>5_000_000)throw err(400,'The line exceeds the local voice duration limit.');
      return {bytes,duration:v.seconds,phones:v.phones,captions:captionCues(text,v.seconds,v.phones),text,voice};
    }finally{await rm(cwd,{recursive:true,force:true});}
  })();
}

export function createSound({store,media,publish}){
  const {get,all,run,tx}=store;
  store.exec(`
    CREATE TABLE IF NOT EXISTS scene_sound (
      scene_id TEXT PRIMARY KEY REFERENCES scenes(id), spec TEXT NOT NULL, version INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sound_tracks (
      id TEXT PRIMARY KEY,scene_id TEXT NOT NULL REFERENCES scenes(id),slot TEXT NOT NULL,
      asset_id TEXT NOT NULL REFERENCES assets(id),duration REAL,phones TEXT NOT NULL,captions TEXT NOT NULL,
      text TEXT,cache_key TEXT, UNIQUE(scene_id,slot));
    CREATE TABLE IF NOT EXISTS dialogue_sources (
      asset_id TEXT PRIMARY KEY REFERENCES assets(id),scene_id TEXT NOT NULL REFERENCES scenes(id),duration REAL NOT NULL);
    CREATE INDEX IF NOT EXISTS dialogue_sources_scene ON dialogue_sources(scene_id);
    CREATE TABLE IF NOT EXISTS local_dialogue_speech (
      asset_id TEXT PRIMARY KEY REFERENCES dialogue_sources(asset_id),voice TEXT NOT NULL,line TEXT NOT NULL,
      phones TEXT NOT NULL,cache_key TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS local_dialogue_cache ON local_dialogue_speech(cache_key);
    CREATE TABLE IF NOT EXISTS dialogue_activity (
      asset_id TEXT PRIMARY KEY REFERENCES dialogue_sources(asset_id),activity TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dialogue_mouth_cues (
      asset_id TEXT PRIMARY KEY REFERENCES dialogue_sources(asset_id),cues TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS dialogue_edits (
      scene_id TEXT PRIMARY KEY REFERENCES scenes(id),clips TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sound_jobs (job_id TEXT PRIMARY KEY REFERENCES jobs(id));
  `);
  const active=new Map();
  const exists=id=>{if(!get('SELECT id FROM scenes WHERE id=?',id))throw err(404,'Scene not found.');};
  function read(id){
    const cfg=get('SELECT * FROM scene_sound WHERE scene_id=?',id);
    const tracks=all('SELECT id,slot,asset_id,duration,phones,captions,text FROM sound_tracks WHERE scene_id=?',id)
      .map(t=>({...t,phones:JSON.parse(t.phones),captions:JSON.parse(t.captions)}));
    const dialogue=get('SELECT clips FROM dialogue_edits WHERE scene_id=?',id);
    const dialogueSources=all(`SELECT d.asset_id,a.name,d.duration,s.voice,s.line,(e.asset_id IS NOT NULL) AS activityReady,(m.asset_id IS NOT NULL) AS phoneticReady FROM dialogue_sources d JOIN assets a ON a.id=d.asset_id
      LEFT JOIN local_dialogue_speech s ON s.asset_id=d.asset_id LEFT JOIN dialogue_activity e ON e.asset_id=d.asset_id LEFT JOIN dialogue_mouth_cues m ON m.asset_id=d.asset_id WHERE d.scene_id=? ORDER BY a.created,d.asset_id`,id);
    const clips=dialogue?JSON.parse(dialogue.clips):[];
    const used=new Set(clips.map(c=>c.asset_id));
    const phonemes=used.size?all(`SELECT s.asset_id,s.phones FROM dialogue_sources d JOIN local_dialogue_speech s USING(asset_id)
      WHERE d.scene_id=?`,id).filter(x=>used.has(x.asset_id)):[];
    const activity=used.size?all(`SELECT e.asset_id,e.activity FROM dialogue_sources d JOIN dialogue_activity e USING(asset_id)
      WHERE d.scene_id=?`,id).filter(x=>used.has(x.asset_id)):[];
    const mouthCues=used.size?all(`SELECT m.asset_id,m.cues FROM dialogue_sources d JOIN dialogue_mouth_cues m USING(asset_id)
      WHERE d.scene_id=?`,id).filter(x=>used.has(x.asset_id)):[];
    return {spec:cfg?JSON.parse(cfg.spec):defaultSound,tracks,version:cfg?.version??0,...(dialogue?{dialogue:clips}:{}),
      ...(dialogueSources.length?{dialogueSources:dialogueSources.map(x=>({...x,activityReady:!!x.activityReady,phoneticReady:!!x.phoneticReady}))}:{}),
      ...(mouthCues.length?{dialogueMouthCues:Object.fromEntries(mouthCues.map(x=>[x.asset_id,JSON.parse(x.cues)]))}:{}),
      ...(activity.length?{dialogueActivity:Object.fromEntries(activity.map(x=>[x.asset_id,x.activity]))}:{}),
      ...(phonemes.length?{dialoguePhonemes:Object.fromEntries(phonemes.map(x=>[x.asset_id,JSON.parse(x.phones)]))}:{})};
  }
  const list=()=>Object.fromEntries(all(`SELECT scene_id FROM scene_sound UNION SELECT scene_id FROM sound_tracks UNION SELECT scene_id FROM dialogue_sources`).map(({scene_id})=>[scene_id,read(scene_id)]));
  const jobIds=()=>new Set(all('SELECT job_id FROM sound_jobs').map(x=>x.job_id));
  function save(id,b){
    exists(id);
    const c=read(id);
    if(b.version!==c.version)throw err(409,'Sound settings changed. Reopen the scene before saving.');
    const cfg=soundSpec(b.spec);
    for(const track of c.tracks){
      const trim=cfg.timing?.[track.slot];
      if(trim&&track.duration!=null&&(trim.in>=track.duration||trim.out!=null&&trim.out>track.duration+.001))
        throw err(400,'The '+track.slot+' trim exceeds its source audio length.');
    }
    run(`INSERT INTO scene_sound VALUES (?,?,?) ON CONFLICT(scene_id) DO UPDATE SET spec=excluded.spec,version=excluded.version`,
      id,JSON.stringify(cfg),c.version+1);
    publish();return read(id);
  }
  function bump(id){
    run('INSERT INTO scene_sound VALUES (?,?,1) ON CONFLICT(scene_id) DO UPDATE SET version=version+1',id,JSON.stringify(defaultSound));
  }
  function writeDialogueSource(scene,asset,duration){
    if((get('SELECT COUNT(*) AS n FROM dialogue_sources WHERE scene_id=?',scene)?.n??0)>=24)
      throw err(409,'This scene already has 24 dialogue source recordings.');
    run('INSERT INTO dialogue_sources VALUES (?,?,?)',asset,scene,duration);
  }
  function saveDialogue(id,b){
    exists(id);
    const current=read(id);
    if(b.version!==current.version)throw err(409,'Scene sound changed. Reload the saved dialogue before editing.');
    if(!Array.isArray(b.clips)||b.clips.length>16)throw err(400,'Use at most 16 dialogue clips per scene.');
    const pool=new Map((current.dialogueSources??[]).map(x=>[x.asset_id,x]));
    const ids=new Set();
    const clips=b.clips.map((c,i)=>{
      const source=pool.get(c?.asset_id);
      const speaker=typeof c?.speaker==='string'?c.speaker.trim():'';
      const caption=typeof c?.caption==='string'?c.caption.trim().replace(/\s+/g,' '):null;
      if(!source||!speaker||speaker.length>60||caption===null||caption.length>160||/[\x00-\x1f]/.test(speaker+caption)||
        typeof c.id!=='string'||!/^[0-9a-f-]{36}$/.test(c.id)||ids.has(c.id)||!check(c.start,0,59.97)||
        !check(c.sourceIn,0,source.duration-.03)||!check(c.sourceOut,c.sourceIn+.03,source.duration)||!check(c.gain,0,1)||
        c.start+(c.sourceOut-c.sourceIn)>60.0000001)
        throw err(400,'Check the source, speaker and timing for dialogue clip '+(i+1)+'.');
      ids.add(c.id);
      return {id:c.id,asset_id:source.asset_id,speaker,caption,start:c.start,sourceIn:c.sourceIn,sourceOut:c.sourceOut,gain:c.gain};
    }).sort((a,b)=>a.start-b.start);
    if(clips.some((c,i)=>i&&c.start+1e-8<clips[i-1].start+dialogueLength(clips[i-1])))
      throw err(400,'Dialogue clips have to fit on one lane without overlap.');
    if(JSON.stringify(current.dialogue??[])===JSON.stringify(clips))return current;
    tx(()=>{
      run('INSERT INTO dialogue_edits VALUES (?,?) ON CONFLICT(scene_id) DO UPDATE SET clips=excluded.clips',id,JSON.stringify(clips));
      bump(id);
    });
    publish();return read(id);
  }
  function saveCaptions(id,b){
    exists(id);
    const c=read(id),voice=c.tracks.find(t=>t.slot==='voice');
    if(!voice||b.track!==voice.id||b.version!==c.version)throw err(409,'The scene audio changed. Reload captions before saving.');
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",id))throw err(409,'Wait for the active scene job before saving captions.');
    if(!Array.isArray(b.cues)||b.cues.length>100)throw err(400,'Use at most 100 captions per scene.');
    const max=voice.duration??60;
    const cues=b.cues.map((x,i)=>{
      const text=typeof x?.text==='string'?x.text.trim().replace(/\s+/g,' '):'';
      if(!text||text.length>120||!check(x?.start,0,max)||!check(x?.end,x.start+.03,max))
        throw err(400,'Caption '+(i+1)+' needs text (up to 120 characters) and valid voice-relative start and end times.');
      if(i>0&&x.start<b.cues[i-1].end-1e-8)throw err(400,'Put captions in timing order without overlaps.');
      return {start:x.start,end:x.end,text};
    });
    tx(()=>{
      run('UPDATE sound_tracks SET captions=? WHERE scene_id=? AND slot=?',JSON.stringify(cues),id,'voice');
      bump(id);
    });
    publish();return read(id);
  }
  function writeTrack(scene,slot,asset,{duration=null,phones=[],captions=[],text=null,cacheKey=null}={}){
    if(!slots.includes(slot))throw err(400,'Choose a sound track.');
    run(`INSERT INTO sound_tracks VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(scene_id,slot) DO UPDATE SET
      asset_id=excluded.asset_id,duration=excluded.duration,phones=excluded.phones,captions=excluded.captions,text=excluded.text,cache_key=excluded.cache_key`,
      randomUUID(),scene,slot,asset,duration,JSON.stringify(phones),JSON.stringify(captions),text,cacheKey);
    bump(scene);
  }
  const note=(id,title,detail)=>run('INSERT INTO notices VALUES (?,?,?,?,?,0)',randomUUID(),id,title,detail,Date.now());
  function synth(scene,b){
    exists(scene);
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",scene))throw err(409,'This scene already has an active job.');
    if(!['voice','bed','dialogue'].includes(b.slot))throw err(400,'Choose local narration, dialogue or ambience.');
    const dialogue=b.slot==='dialogue',voice=b.slot==='voice'||dialogue;
    const voiceId=dialogue?b.voice:'slt';
    if(dialogue&&!knownVoice(voiceId))throw err(400,'Choose a local dialogue voice.');

    const input=voice?(typeof b.text==='string'?b.text.trim():''):b.seconds;
    if(voice?(input.length<1||input.length>600):!check(input,1,60))throw err(400,voice?'Enter a line from 1 to 600 characters.':'Set a duration from 1 to 60 seconds.');
    const cacheKey=createHash('sha256').update(JSON.stringify(dialogue?['dialogue-v1',voiceId,input]:['sound-v1',b.slot,input])).digest('hex');
    if(dialogue){
      const cached=get(`SELECT d.asset_id FROM dialogue_sources d JOIN local_dialogue_speech s USING(asset_id)
        WHERE d.scene_id=? AND s.cache_key=?`,scene,cacheKey);
      if(cached)return {reused:true,asset_id:cached.asset_id};
      if((get('SELECT COUNT(*) AS n FROM dialogue_sources WHERE scene_id=?',scene)?.n??0)>=24)
        throw err(409,'This scene already has 24 dialogue source recordings.');
    }else if(get('SELECT id FROM sound_tracks WHERE scene_id=? AND slot=? AND cache_key=?',scene,b.slot,cacheKey))return {reused:true};
    const job=randomUUID(),id=randomUUID(),controller=new AbortController(),name=dialogue?voiceLabels[voiceId]+' dialogue.wav':voice?'Local narration.wav':'Moonlit ambience.wav';
    const path=join(media,id),tmp=path+'.part';
    tx(()=>{
      run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,scene,name,'running',voice?'Synthesizing local voice':'Preparing local ambience',null,null,Date.now(),Date.now(),null);
      run('INSERT INTO sound_jobs VALUES (?)',job);
    });
    const task={controller,promise:null};active.set(job,task);publish();
    task.promise=(async()=>{
      let saved=false;
      try{
        // Yield so the job can be observed before generating local samples.
        await new Promise(resolve=>setImmediate(resolve));
        const data=voice?await runSpeech(input,controller.signal,voiceId):{bytes:synthAmbience(input),duration:input};
        controller.signal.throwIfAborted();
        const fd=await open(tmp,'wx',0o600);
        try{await fd.writeFile(data.bytes);await fd.sync();}finally{await fd.close();}
        await rename(tmp,path);
        controller.signal.throwIfAborted();
        tx(()=>{
          run('INSERT INTO assets VALUES (?,?,?,?,?,?)',id,scene,name,'audio/wav',data.bytes.length,Date.now());
          if(dialogue){
            writeDialogueSource(scene,id,data.duration);
            run('INSERT INTO local_dialogue_speech VALUES (?,?,?,?,?)',id,voiceId,input,JSON.stringify(data.phones),cacheKey);
          }else writeTrack(scene,b.slot,id,{...data,cacheKey});
          run("UPDATE jobs SET state='completed',stage='Saved',updated=? WHERE id=?",Date.now(),job);
          note(job,'Sound ready',name+' is ready to audition.');
        });
        saved=true;
      }catch(e){
        const cancelled=controller.signal.aborted;
        const detail=cancelled?'Audio cancelled. Previous track was kept.':e instanceof CreativeError?e.message:'Could not prepare local audio.';
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',cancelled?'cancelled':'failed',cancelled?'Cancelled':'Sound not saved',detail,Date.now(),job);
          note(job,cancelled?'Sound cancelled':'Sound failed',detail);
        });
      }finally{
        if(!saved)await rm(path,{force:true}).catch(()=>{});
        await rm(tmp,{force:true}).catch(()=>{});
        active.delete(job);publish();
      }
    })();
    return {id:job};
  }
  function analyze(scene,b){
    exists(scene);
    const asset=b?.asset_id,mode=b?.mode??'volume';
    if(!['volume','phonetic'].includes(mode))throw err(400,'Choose volume-based or phonetic mouth timing.');
    const phonetic=mode==='phonetic';
    if(typeof asset!=='string'||!/^[0-9a-f-]{36}$/.test(asset))throw err(400,'Choose an imported dialogue recording.');
    const row=get(`SELECT a.mime,d.duration,s.voice,e.activity,m.cues FROM dialogue_sources d JOIN assets a ON a.id=d.asset_id
      LEFT JOIN local_dialogue_speech s ON s.asset_id=d.asset_id LEFT JOIN dialogue_activity e ON e.asset_id=d.asset_id
      LEFT JOIN dialogue_mouth_cues m ON m.asset_id=d.asset_id WHERE d.asset_id=? AND d.scene_id=?`,asset,scene);
    if(!row)throw err(404,'This dialogue recording does not belong to the scene.');
    if(row.voice)throw err(409,'This generated voice already has phoneme timing.');
    if(phonetic&&row.duration>maxPhoneticSeconds)throw err(400,'Phonetic lip sync supports recordings up to 120 seconds.');
    if(phonetic?row.cues:row.activity)return {reused:true,asset_id:asset};
    if(get("SELECT id FROM jobs WHERE scene_id=? AND state='running'",scene))throw err(409,'This scene already has an active job.');
    if([...active.values()].some(t=>t.analysis))throw err(409,'Another recording is being analyzed. Try again when it finishes.');
    const job=randomUUID(),controller=new AbortController();
    tx(()=>{
      run('INSERT INTO jobs VALUES (?,?,?,?,?,?,?,?,?,?)',job,scene,phonetic?'Phonetic lip sync':'Imported dialogue mouth timing','running',phonetic?'Recognizing speech sounds locally':'Analyzing audio locally',null,null,Date.now(),Date.now(),null);
      run('INSERT INTO sound_jobs VALUES (?)',job);
    });
    const task={controller,promise:null,analysis:true};active.set(job,task);publish();
    task.promise=(async()=>{
      try{
        const path=join(media,asset),signal=controller.signal;
        const timing=phonetic?JSON.stringify(await phoneticTiming(path,row.mime,row.duration,signal)):await analyzeDialogue(path,row.mime,signal);
        controller.signal.throwIfAborted();
        tx(()=>{
          run(phonetic?'INSERT INTO dialogue_mouth_cues VALUES (?,?)':'INSERT INTO dialogue_activity VALUES (?,?)',asset,timing);
          run("UPDATE jobs SET state='completed',stage='Mouth timing ready',updated=? WHERE id=?",Date.now(),job);
          note(job,'Mouth timing ready',phonetic?'Local speech-sound cues are ready. Assign the speaker in Character Animation.':'Assign the imported speaker in Character Animation. This uses audio levels, not phonemes.');
        });
      }catch(e){
        const cancelled=controller.signal.aborted;
        const detail=cancelled?'Analysis cancelled. The original recording was kept.':e instanceof CreativeError?e.message:'Could not analyze the recording locally.';
        tx(()=>{
          run('UPDATE jobs SET state=?,stage=?,detail=?,updated=? WHERE id=?',cancelled?'cancelled':'failed',cancelled?'Cancelled':'Mouth timing not saved',detail,Date.now(),job);
          note(job,cancelled?'Analysis cancelled':'Analysis failed',detail);
        });
      }finally{active.delete(job);publish();}
    })();
    return {id:job};
  }
  function remove(scene,slot){
    exists(scene);if(!slots.includes(slot))throw err(400,'Choose a track.');
    tx(()=>{if(run('DELETE FROM sound_tracks WHERE scene_id=? AND slot=?',scene,slot).changes)bump(scene);});publish();return {};
  }
  return {read,list,jobIds,save,saveCaptions,saveDialogue,synth,analyze,writeTrack,writeDialogueSource,remove,
    cancel(id){const t=active.get(id);if(!t)return false;t.controller.abort();return true;},
    async close(){const rows=[...active.values()];for(const t of rows)t.controller.abort();await Promise.allSettled(rows.map(t=>t.promise));}};
}
