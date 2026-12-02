import {useEffect,useRef} from 'react';
import {dialogueSourceTime,voiceBusGain} from '../shared/sound.ts';
import type {SceneSound} from '../shared/sound.ts';

// At most one imported dialogue clip per scene time. Pause inactive players;
// reuse them across frames and release media when the editor is left.
export function useDialoguePlayback(sound:SceneSound|undefined,visible=true){
  const players=useRef(new Map<string,HTMLAudioElement>());
  const sources=[...new Set(sound?.dialogue?.map(c=>c.asset_id)??[])].sort().join(',');
  useEffect(()=>{
    if(!visible||!sources)return;
    const map=new Map(sources.split(',').map(id=>{
      const audio=new Audio('/api/assets/'+id);audio.preload='none';return [id,audio];
    }));
    players.current=map;
    return ()=>{
      for(const player of map.values()){player.pause();player.removeAttribute('src');player.load();}
      map.clear();
    };
  },[visible,sources]);
  return (time:number,playing:boolean)=>{
    const cue=playing&&visible&&sound?.dialogue?.find(c=>dialogueSourceTime(c,time)!==null);
    for(const [id,player] of players.current){
      if(!cue||cue.asset_id!==id||!sound){player.pause();continue;}
      const at=dialogueSourceTime(cue,time);
      if(at===null){player.pause();continue;}
      if(player.readyState>=1&&Math.abs(player.currentTime-at)>.12)player.currentTime=at;
      player.volume=voiceBusGain(sound)*cue.gain;
      if(player.paused)void player.play().catch(()=>{});
    }
  };
}
