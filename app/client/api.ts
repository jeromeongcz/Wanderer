export async function request<T>(path:string, body?:unknown):Promise<T> {
  const response = await fetch('/api'+path, body===undefined?{}:{
    method:'POST', headers:{'Content-Type':'application/json','X-Wanderer':'1'}, body:JSON.stringify(body),
  });
  const value=await response.json();
  if (!response.ok) throw new Error(value.error || 'Wanderer could not complete the request.');
  return value as T;
}
export const accepted='image/jpeg,image/png,image/webp,video/mp4,video/webm';
export function upload(scene:string,file:File,retry:string|undefined,onProgress:(done:number,total:number)=>void) {
  return transfer('/scenes/'+scene+'/import'+(retry?'?retry='+encodeURIComponent(retry):''),
    file,file.type,accepted.split(','),'Choose a JPG, PNG, WebP, MP4 or WebM file between 16 bytes and 128 MB.',onProgress);
}
export function uploadLibraryImage(scene:string,file:File,role:string,rights:string,onProgress:(done:number,total:number)=>void){
  return transfer('/scenes/'+scene+'/visual-library-import?'+new URLSearchParams({role,rights}),file,file.type,
    ['image/jpeg','image/png','image/webp'],'Choose a JPG, PNG or WebP file under 128 MB.',onProgress);
}
export function uploadSound(scene:string,slot:string,file:File,onProgress:(done:number,total:number)=>void){
  const mime=file.name.toLowerCase().endsWith('.wav')?'audio/wav':file.type;
  return transfer('/scenes/'+scene+'/sound/import/'+slot,file,mime,['audio/wav','audio/mpeg'],
    'Choose a WAV or MP3 file under 128 MB.',onProgress);
}
function transfer(path:string,file:File,mime:string,allowed:string[],message:string,onProgress:(done:number,total:number)=>void){
  return new Promise<void>((resolve,reject)=>{
    if (!allowed.includes(mime)||file.size>128*1024*1024||file.size<16) {
      reject(new Error(message)); return;
    }
    const xhr=new XMLHttpRequest();
    xhr.open('POST','/api'+path);
    xhr.setRequestHeader('Content-Type',mime);
    xhr.setRequestHeader('X-Wanderer','1');
    xhr.setRequestHeader('X-File-Name',encodeURIComponent(file.name));
    xhr.upload.addEventListener('progress',e=>{ if(e.lengthComputable) onProgress(e.loaded,e.total); });
    xhr.addEventListener('load',()=>{
      if(xhr.status===201) resolve();
      else {
        let message='The file could not be imported.';
        try { message=JSON.parse(xhr.responseText).error||message; } catch { /* non-JSON response */ }
        reject(new Error(message));
      }
    });
    xhr.addEventListener('error',()=>reject(new Error('The upload ended. Check Jobs for its status.')));
    xhr.send(file);
  });
}
