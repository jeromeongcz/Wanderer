import type { Job } from '../shared/model.ts';

const models=['Animagine XL','Stable Diffusion XL'] as const;
/**
 * Image jobs run on the user's own ComfyUI. Names the engine and, from the job's own progress text, the model in use
 * right now (a batch can switch between the two). Returns null for every other kind of job.
 */
export function imageEngine(job:Pick<Job,'name'|'stage'|'state'>|undefined):{engine:'ComfyUI';model:string}|null{
  if(!job||!/^(Local images?|Sequence visuals)\b/.test(job.name))return null;
  const found=models.find(m=>job.stage.includes(m))??models.find(m=>job.name.includes(m));
  // A finished job's text no longer says which model ran; only a running one is "loading" it.
  return {engine:'ComfyUI',model:found??(job.state==='running'?'Loading the image model':'')};
}
