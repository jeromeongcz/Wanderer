import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
const run = promisify(execFile);

export async function inspect(file, spec) {
  const ffmpeg = process.env.HYPERFRAMES_FFMPEG_PATH || 'ffmpeg';
  const ffprobe = process.env.HYPERFRAMES_FFPROBE_PATH || 'ffprobe';
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const { streams, format } = JSON.parse(stdout);
  const picture = streams.find(stream => stream.codec_type === 'video');
  const sound = streams.find(stream => stream.codec_type === 'audio');
  const duration = Number(picture?.duration);
  const frames = Number(picture?.nb_frames);
  if (!picture || picture.codec_name !== 'h264' || picture.pix_fmt !== 'yuv420p' ||
      picture.width !== 1920 || picture.height !== 1080 || picture.avg_frame_rate !== '30/1' ||
      frames !== spec.seconds * 30 || Math.abs(duration - spec.seconds) > .04 ||
      Math.abs(Number(format.duration) - spec.seconds) > .09) {
    throw new Error('Unexpected video stream dimensions, codec, rate, frames or duration');
  }
  if (spec.voice && (!sound || sound.codec_name !== 'aac')) throw new Error('Dialogue track missing');
  if (sound && Math.abs(Number(sound.duration) - spec.seconds) > .09) throw new Error('Incorrect audio track duration');
  await run(ffmpeg, ['-v', 'error', '-xerror', '-i', file, '-map', '0', '-f', 'null', '-']);
  const { stdout: raw } = await run(ffmpeg, ['-v', 'error', '-i', file, '-an', '-vf', 'fps=6,scale=64:36,format=gray',
    '-threads', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { encoding: 'buffer', maxBuffer: 4e6 });
  const n = 64 * 36;
  if (raw.length !== Math.round(spec.seconds * 6) * n) throw new Error('Unexpected diagnostic frame count');
  let motionDelta = 0, darkest = 256, activeFrames = 0;
  for (let i = 0; i < raw.length; i += n) {
    let diff = 0, sum = 0;
    for (let j = i; j < i + n; j++) {
      sum += raw[j];
      if (i) diff += Math.abs(raw[j] - raw[j - n]);
    }
    darkest = Math.min(darkest, sum/n);
    if (diff/n > .25) activeFrames++;
    motionDelta += diff/n;
  }
  if (darkest < 16 || activeFrames < spec.seconds) throw new Error('Black or unexpectedly static video');
  let audioPeakDbfs = null;
  if (spec.voice) {
    const { stderr } = await run(ffmpeg, ['-hide_banner', '-i', file, '-vn', '-af', 'volumedetect,silencedetect=noise=-45dB:d=0.85', '-f', 'null', '-']);
    audioPeakDbfs = Number(stderr.match(/max_volume: ([-.\d]+) dB/)?.[1]);
    if (!Number.isFinite(audioPeakDbfs) || audioPeakDbfs >= -.1 || audioPeakDbfs < -24) {
      throw new Error('Dialogue is too quiet, missing, or clips');
    }
    // The outer silence is intentional. The middle of the speech may not be empty.
    const starts = [...stderr.matchAll(/silence_start: ([.\d]+)/g)].map(match => Number(match[1]));
    if (starts.some(start => start > 1.4 && start < 5.05)) throw new Error('Unexpected silence in dialogue');
  }
  return { duration, frames, audio: !!sound, audioPeakDbfs,
    darkestSampleMean: Number(darkest.toFixed(2)), activeFrames,
    motionDelta: Number((motionDelta / (raw.length/n - 1)).toFixed(2)),
    pictureSha256: createHash('sha256').update(raw).digest('hex') };
}
