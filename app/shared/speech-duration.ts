import {speakingSeconds} from './creative-v2.ts';

/** Estimated speech for one scene: narration and dialogue together, at the existing 145 words-per-minute rate. */
export function sceneSpeechSeconds(scene:{narration:string;dialogue:{line:string}[]}):number{
  const text=[scene.narration,...scene.dialogue.map(line=>line.line)].join(' ').trim();
  return text?speakingSeconds(text):0;
}

export type SpeechWarning={index:number;title:string;seconds:number;speech:number;excess:number};

/** Scenes whose estimated speech is longer than their allocated duration. Warnings only: nothing here changes the script. */
export function speechWarnings(scenes:{title:string;seconds:number;narration:string;dialogue:{line:string}[]}[]):SpeechWarning[]{
  return scenes.flatMap((scene,index)=>{
    const speech=sceneSpeechSeconds(scene);
    return speech>scene.seconds?[{index,title:scene.title,seconds:scene.seconds,speech,excess:speech-scene.seconds}]:[];
  });
}
