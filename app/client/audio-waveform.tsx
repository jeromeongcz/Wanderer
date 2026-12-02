import {useEffect,useRef,useState} from 'react';
import {Progress} from './progress.tsx';

const maxBytes=8*1024*1024;
const maxSeconds=120;
const buckets=128;

// Decode only on request and cap both transfer and decoded duration.
export function AudioWaveform({asset,duration,trimIn,trimOut}:{asset:string;duration?:number;trimIn:number;trimOut:number|null}){
  const [samples,setSamples]=useState<number[]|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const [requested,setRequested]=useState(false);
  const request=useRef<AbortController|null>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  async function load(){
    if(!duration||duration>maxSeconds||loading)return;
    const ac=new AbortController();request.current=ac;
    setLoading(true);setRequested(true);setError('');
    const url='/api/assets/'+encodeURIComponent(asset);
    try{
      const headers=await fetch(url,{method:'HEAD',signal:ac.signal});
      const size=Number(headers.headers.get('content-length'));
      if(!headers.ok||!Number.isSafeInteger(size)||size<=0||size>maxBytes)throw Error('Waveform preview supports audio files up to 8 MB.');
      const media=await fetch(url,{headers:{Range:'bytes=0-'+(size-1)},signal:ac.signal});
      if(!media.ok||Number(media.headers.get('content-length'))!==size)throw Error('The audio size changed. Reload and try again.');
      const ctx=new OfflineAudioContext(1,1,16000);
      const bytes=await media.arrayBuffer();ac.signal.throwIfAborted();
      const waveform=await ctx.decodeAudioData(bytes);ac.signal.throwIfAborted();
      if(waveform.duration>maxSeconds+.1)throw Error('Waveform preview supports up to 120 seconds.');
      const samples=Array.from({length:buckets},()=>0);
      for(let channel=0;channel<Math.min(2,waveform.numberOfChannels);channel++){
        const data=waveform.getChannelData(channel);
        for(let i=0;i<data.length;i++){
          const bucket=Math.min(buckets-1,Math.floor(i*buckets/data.length));
          samples[bucket]=Math.max(samples[bucket]!,Math.abs(data[i]!));
        }
      }
      setSamples(samples);
    }catch(e){if(!ac.signal.aborted)setError(e instanceof Error?e.message:'Could not decode the waveform.');}
    finally{if(!ac.signal.aborted)setLoading(false);}
  }
  const bounded=(t:number)=>Math.min(100,Math.max(0,100*t/(duration||1)));
  if(!duration||duration>maxSeconds)return <small className="muted">Waveform requires locally readable audio under 120 seconds.</small>;
  return <div className="form">
    {!samples&&<button type="button" onClick={()=>void load()} disabled={loading}>{requested?'Retry waveform':'Show waveform'}</button>}
    {loading&&<Progress label="Reading audio waveform"/>}
    {error&&<small className="error" role="status">{error}</small>}
    {samples&&<svg role="img" width="100%" height="44" viewBox="0 0 128 44" preserveAspectRatio="none" aria-label="Audio waveform. The highlighted range is the part selected by the trim.">
      <rect x={bounded(trimIn)*1.28} width={Math.max(0,bounded(trimOut??duration)-bounded(trimIn))*1.28} height="44" fill="currentColor" opacity=".14"/>
      <path d={samples.map((amplitude,i)=>'M'+(i+.5)+' '+(22-amplitude*20).toFixed(1)+'v'+(amplitude*40).toFixed(1)).join(' ')} fill="none" stroke="currentColor" strokeWidth=".8"/>
    </svg>}
  </div>;
}
