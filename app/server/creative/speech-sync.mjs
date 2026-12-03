// Keep already-linked speech in sync using stable scene/shot/cue IDs. Don't reinterpret previously independent cues.
const line=value=>String(value??'').trim().replace(/\s+/g,' ');
const speech=(s,kind)=>s.production?.shots?.flatMap(q=>(q.sequences??[])
  .filter(x=>x.kind===kind&&x.method==='audio').sort((a,b)=>a.start-b.start).map(cue=>({q,cue})))??[];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function synchronizeSpeech(previous,next,fail){
  if(!previous?.scenes||!next?.scenes)return next;
  const before=new Map(previous.scenes.map(s=>[s.production?.id,s]));
  const people=new Map(next.characters.map(c=>[c.name,c.identity?.id]));
  const previousPeople=new Map(previous.characters.map(c=>[c.name,c.identity?.id]));
  for(const scene of next.scenes){
    if(!scene.production?.id)continue;
    const old=before.get(scene.production.id);
    if(!old)continue;
    const oldNarr=speech(old,'narration'), narr=speech(scene,'narration');
    const oldLine=line(old.narration),newLine=line(scene.narration);
    const aligned=oldNarr.length&&oldLine===oldNarr.map(x=>line(x.cue.description)).join(' ');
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
  return next;
}
