import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decodePng,encodePng} from './matte.mjs';
import {ImageError} from './png.mjs';

const exec=promisify(execFile);
const helper=fileURLToPath(new URL('./vision-mask.swift',import.meta.url));
export function applySubjectMask(original,mask,{tight=false}={}){
  const image=decodePng(original),cut=decodePng(mask);
  if(image.width!==cut.width||image.height!==cut.height)throw new ImageError('The subject mask dimensions do not match the original.');
  let kept=0,clear=0;
  for(let i=0;i<image.rgba.length;i+=4){
    const confidence=tight?Math.min(255,Math.max(0,(cut.rgba[i]-56)*255/199)):cut.rgba[i];
    const a=Math.round(image.rgba[i+3]*confidence/255);
    image.rgba[i+3]=a;
    if(a>=128)kept++;
    if(a<=12)clear++;
  }
  const total=image.width*image.height;
  if(kept<total*.025||clear<total*.025)throw new ImageError('Could not separate a clear subject from the background. The approved reference was not changed.');
  return {png:encodePng(image),removed:clear/total};
}
export async function macSubjectMask(source,signal,{tight=false}={}){
  if(process.platform!=='darwin')throw new ImageError('Subject-aware cutout needs macOS 14 or later. The basic background remover is still available.');
  const dir=await mkdtemp(join(tmpdir(),'wanderer-subject-mask-'));
  try{
    const out=join(dir,'mask.png');
    try{await exec('/usr/bin/swift',[helper,source,out],{timeout:65_000,maxBuffer:256_000,signal});}
    catch(e){signal?.throwIfAborted();if(e.killed)throw new ImageError('The local subject mask timed out. No reference was changed.');throw new ImageError('The Mac could not isolate the subject. This option requires macOS 14 or later and Apple Command Line Tools.');}
    return applySubjectMask(await readFile(source),await readFile(out),{tight});
  }finally{await rm(dir,{recursive:true,force:true});}
}
