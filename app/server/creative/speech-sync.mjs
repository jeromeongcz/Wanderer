// Keep already-linked speech in sync using stable scene/shot/cue IDs. Don't reinterpret previously independent cues.
const line=value=>String(value??'').trim().replace(/\s+/g,' ');
const speech=(s,kind)=>s.production?.shots?.flatMap(q=>(q.sequences??[])
  .filter(x=>x.kind===kind&&x.method==='audio').sort((a,b)=>a.start-b.start).map(cue=>({q,cue})))??[];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const shotDialogue=q=>(q.dialogue??[]).map(x=>[x.speakerId,line(x.line)]);
const cueDialogue=rows=>rows.map(x=>[x.cue.subjectId,line(x.cue.description)]);
function syncShot(old,q,fail){
  const inShot=(shot,kind)=>speech({production:{shots:[shot]}},kind);
  const before=inShot(old,'narration'),after=inShot(q,'narration');
  const beforeText=line(old.fields.Narration),afterText=line(q.fields.Narration);
  if(before.length===1&&after.length===1&&before[0].cue.id===after[0].cue.id&&beforeText&&line(before[0].cue.description)===beforeText){
    const cue=after[0].cue,desired=line(cue.description);
    if(afterText!==beforeText&&desired!==beforeText&&afterText!==desired)
      throw fail(409,'Shot narration and its timed cue disagree in '+q.title+'. Match their text before saving.');
    if(afterText!==beforeText)cue.description=afterText;
    else if(desired!==beforeText)q.fields.Narration=desired;
  }
  const prior=shotDialogue(old),newScript=shotDialogue(q);
  const beforeDialogue=inShot(old,'dialogue'),now=inShot(q,'dialogue'),newCues=cueDialogue(now);
  if(prior.length&&same(prior,cueDialogue(beforeDialogue))&&same(beforeDialogue.map(x=>x.cue.id),now.map(x=>x.cue.id))&&!same(newScript,newCues)){
    if(!same(prior,newScript)&&!same(prior,newCues))
      throw fail(409,'Shot dialogue and its timed cues disagree in '+q.title+'. Match them before saving.');
    if(same(prior,newScript))q.dialogue=newCues.map(([speakerId,line])=>({speakerId,line}));
    else{
      if(now.length!==newScript.length)throw fail(409,'Add or remove the corresponding timed dialogue cue in '+q.title+'.');
      now.forEach(({cue},i)=>{const [speakerId,description]=newScript[i];cue.subjectId=speakerId;cue.description=description;});
    }
  }
}
// Approved script wording: the narration and dialogue of a scene as the script defines them.
const scriptOf=scene=>JSON.stringify({narration:line(scene?.narration),dialogue:(scene?.dialogue??[]).map(x=>[x.speaker,line(x.line)])});
// The words a scene speaks, in order, wherever they sit. Adding, splitting or removing silent shots changes nothing here.
const speechText=scene=>{
  const shots=scene?.production?.shots??[];
  const cues=kind=>shots.flatMap(q=>(q.sequences??[]).filter(x=>x.method==='audio'&&x.kind===kind).sort((a,b)=>a.start-b.start));
  return JSON.stringify({narration:line(shots.map(q=>q.fields?.Narration??'').join(' ')),dialogue:shots.flatMap(shotDialogue),
    narrationCues:line(cues('narration').map(x=>x.description).join(' ')),dialogueCues:cues('dialogue').map(x=>[x.subjectId??null,line(x.description)])});
};
export function synchronizeSpeech(previous,next,fail){
  if(!previous?.scenes||!next?.scenes)return next;
  // Shot and cue text may follow an approved script change, never drive one. Snapshot the script before any sync runs.
  const scriptChanged=new Map(previous.scenes.map(s=>[s.production?.id,null])),rawScripts=new Map(next.scenes.map(s=>[s.production?.id,scriptOf(s)]));
  for(const old of previous.scenes){const id=old.production?.id;if(id&&rawScripts.has(id))scriptChanged.set(id,rawScripts.get(id)!==scriptOf(old));}
  const priorSpeech=new Map(previous.scenes.map(s=>[s.production?.id,speechText(s)]));
  const before=new Map(previous.scenes.map(s=>[s.production?.id,s]));
  const people=new Map(next.characters.map(c=>[c.name,c.identity?.id]));
  const previousPeople=new Map(previous.characters.map(c=>[c.name,c.identity?.id]));
  for(const scene of next.scenes){
    if(!scene.production?.id)continue;
    const old=before.get(scene.production.id);
    if(!old)continue;
    const oldShots=new Map(old.production.shots.map(q=>[q.id,q]));
    for(const q of scene.production.shots){const was=oldShots.get(q.id);if(was)syncShot(was,q,fail);}
    const oldNarr=speech(old,'narration'), narr=speech(scene,'narration');
    const oldLine=line(old.narration),newLine=line(scene.narration);
    const aligned=oldNarr.length&&oldLine===oldNarr.map(x=>line(x.cue.description)).join(' ');
    const fromCues=narr.map(x=>line(x.cue.description)).join(' ');
    if(aligned&&newLine===oldLine&&fromCues!==oldLine)scene.narration=fromCues;
    if(aligned&&newLine!==oldLine&&newLine!==narr.map(x=>line(x.cue.description)).join(' ')){
      const sameSlots=same(narr.map(x=>x.cue.id),oldNarr.map(x=>x.cue.id));
      const unchanged=same(narr.map(x=>line(x.cue.description)),oldNarr.map(x=>line(x.cue.description)));
      const split=text=>text.match(/[^.!?]+(?:[.!?]+|$)/gu)?.map(line).filter(Boolean)??[];
      const chunks=narr.length===1&&newLine?[newLine]:split(newLine);
      const safeBoundaries=narr.length===1||same(split(oldLine),oldNarr.map(x=>line(x.cue.description)));
      if(!sameSlots||!unchanged||!safeBoundaries||chunks.length!==narr.length||(!newLine&&narr.length))
        throw fail(409,'Narration changed in '+scene.title+'. Update the timed narration cues so they match the script, then save again.');
      narr.forEach(({q,cue},i)=>{
        const prior=oldNarr[i].cue.description;
        cue.description=chunks[i];
        if(line(q.fields.Narration)===line(prior))q.fields.Narration=chunks[i];
      });
    }
    const oldDialogue=speech(old,'dialogue'), dialogue=speech(scene,'dialogue');
    const script=(s,roster)=>(s.dialogue??[]).map(x=>[roster.get(x.speaker)??null,line(x.line)]);
    const cues=rows=>rows.map(x=>[x.cue.subjectId,line(x.cue.description)]);
    const prior=script(old,previousPeople),edited=script(scene,people);
    if(prior.length&&same(prior,cues(oldDialogue))&&same(prior,edited)&&!same(prior,cues(dialogue))){
      const names=new Map(next.characters.map(c=>[c.identity?.id,c.name]));
      scene.dialogue=cues(dialogue).map(([id,text])=>({speaker:names.get(id)??'',line:text}));
    }
    if(prior.length&&same(prior,cues(oldDialogue))&&!same(prior,edited)&&!same(edited,cues(dialogue))){
      if(edited.length!==dialogue.length||!same(prior,cues(dialogue))||!same(dialogue.map(x=>x.cue.id),oldDialogue.map(x=>x.cue.id)))
        throw fail(409,'Dialogue changed in '+scene.title+'. Update its timed dialogue cues to match before saving.');
      dialogue.forEach(({q,cue},i)=>{
        const [speakerId,description]=edited[i];
        if(!speakerId||!q.characterIds.includes(speakerId))throw fail(409,'Add the new speaker to the shot before saving its dialogue.');
        const priorSpeaker=cue.subjectId,priorText=line(cue.description);
        cue.subjectId=speakerId;cue.description=description;
        const matching=q.dialogue.filter(x=>x.speakerId===priorSpeaker&&line(x.line)===priorText);
        if(matching.length===1){matching[0].speakerId=speakerId;matching[0].line=description;}
      });
    }
  }
  // A shot, cue or timing edit must not change approved wording. Changing it requires the script to be unlocked and approved again.
  // Only an approved script is protected. Without one, shot edits keep syncing with the script as before.
  const approved=!!previous.stagedPlanning?.approvedScript;
  for(const scene of next.scenes){
    const id=scene.production?.id,old=before.get(id);
    if(!approved||!id||!old||scriptChanged.get(id))continue;
    if(scriptOf(scene)!==scriptOf(old))throw fail(409,'The approved wording of '+scene.title+' cannot change from a shot or timing edit. Unlock the script to change its narration or dialogue.');
    if(speechText(scene)!==priorSpeech.get(id))throw fail(409,'Shot speech in '+scene.title+' differs from the approved script. Restore the approved wording, or unlock the script to change it.');
  }
  return next;
}
