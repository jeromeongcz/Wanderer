import { cp, mkdir, readFile, rename, stat, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { platform, arch, cpus, availableParallelism, totalmem } from 'node:os';
import { dialogueStart, captions } from './src/cues.mjs';
import { inspect } from './src/verify.mjs';
import { verifySpeechPlacement } from './src/speech-check.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const specs = {
  b01: { id: 'b01', name: 'Swimming Koi', seconds: 3 },
  b02: { id: 'b02', name: 'Balete Watcher', seconds: 4, art: true },
  b03: { id: 'b03', name: 'Forbidden Spell', seconds: 6, art: true },
  b04: { id: 'b04', name: 'Talking Witch', seconds: 10, art: true, voice: true },
};
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(PATH|HOME|TMPDIR|TEMP|TMP|LANG|LC_[A-Z]+|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|SystemRoot|WINDIR|HYPERFRAMES_(BROWSER|FFMPEG|FFPROBE)_PATH)$/.test(key)));
env.HYPERFRAMES_NO_TELEMETRY = '1';
env.DO_NOT_TRACK = '1';
env.HYPERFRAMES_RENDER_LOCK_DIR = path.join(root, '.runs', 'locks');
env.XDG_CACHE_HOME = path.join(root, '.runs', 'xdg-cache');
const cli = path.join(root, 'node_modules/hyperframes/dist/cli.js');

function run(argv, { capture = false, cwd = root } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...argv], {
      cwd, env, stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    });
    const interrupt = () => child.kill('SIGTERM');
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    let stdout = '';
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.once('error', reject);
    child.on('close', (code, signal) => {
      process.removeListener('SIGINT', interrupt);
      process.removeListener('SIGTERM', interrupt);
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(`HyperFrames ${argv[0]} failed (${signal || code}); no fallback invoked`));
    });
  });
}

const ids = process.argv.slice(2);
if (!ids.length) ids.push(...Object.keys(specs));
if (new Set(ids).size !== ids.length || ids.some(id => !Object.hasOwn(specs, id))) {
  throw new Error('Select each benchmark at most once: b01 b02 b03 b04');
}
const output = path.join(root, 'output');
const cache = path.join(root, '.runs');
await mkdir(output, { recursive: true });
await mkdir(cache, { recursive: true });
const version = await run(['--version'], { capture: true });
const pkg = JSON.parse(await readFile(path.join(root, 'node_modules/hyperframes/package.json'), 'utf8'));
for (const id of ids) {
  const spec = specs[id];
  const project = path.join(cache, id);
  const stage = path.join(output, `.${id}.${process.pid}.mp4`);
  const video = path.join(output, id + '.mp4');
  await mkdir(project, { recursive: true });
  try {
    let html = await readFile(path.join(root, 'src/index.html'), 'utf8');
    const speech = spec.voice ? JSON.parse(await readFile(path.join(root, 'assets/speech.json'), 'utf8')) : null;
    const data = JSON.stringify({ ...spec, speech, dialogueStart, captions }).replaceAll('<', '\\u003c');
    html = html.replaceAll('__DURATION__', String(spec.seconds))
      .replace('__DATA__', `<script id="config" type="application/json">${data}</script>`)
      .replace('__ART__', spec.art ? '<img id="plate" src="balete.jpg" alt="" style="display:none">' : '')
      .replace('__AUDIO__', spec.voice
        ? `<audio class="clip" id="dialogue" src="voice.wav" data-start="${dialogueStart}" data-duration="${speech.seconds}" data-track-index="1" data-volume="0.9"></audio>` : '');
    await writeFile(path.join(project, 'index.html'), html);
    const cues = (await readFile(path.join(root, 'src/cues.mjs'), 'utf8')).replace(/^export /gm, '');
    const scene = await readFile(path.join(root, 'src/scene.js'), 'utf8');
    await writeFile(path.join(project, 'scene.js'), cues + '\n' + scene);
    await cp(path.join(root, 'node_modules/gsap/dist/gsap.min.js'), path.join(project, 'gsap.min.js'));
    if (spec.art) await cp(path.join(root, 'assets/balete.jpg'), path.join(project, 'balete.jpg'));
    if (spec.voice) await cp(path.join(root, 'assets/voice.wav'), path.join(project, 'voice.wav'));

    await run(['lint', '.'], { cwd: project });
    console.log(`[${id}] Rendering ${spec.name} natively`);
    const before = performance.now();
    await run(['render', '.', '--output', stage, '--fps', '30', '--workers', '1',
      '--no-browser-gpu', '--no-best-effort', '--strict', '--refuse-outside-files',
      '--no-wait', '--quality', 'looks'], { cwd: project });
    const renderSeconds = Number(((performance.now() - before) / 1000).toFixed(2));
    const verified = await inspect(stage, spec);
    const alignment = spec.voice ? await verifySpeechPlacement(stage) : {};
    const metrics = { ...spec, renderer: 'HyperFrames CLI', version: pkg.version, cli: version,
      hardware: { platform: platform(), arch: arch(), cpu: cpus()[0]?.model,
        visibleThreads: availableParallelism(), visibleMemoryMiB: Math.round(totalmem() / 1048576), workers: 1, gpu: false },
      duration: verified.duration, frames: verified.frames, audio: verified.audio,
      audioPeakDbfs: verified.audioPeakDbfs, ...alignment, activeFrames: verified.activeFrames,
      darkestSampleMean: verified.darkestSampleMean, motionDelta: verified.motionDelta,
      renderSeconds, realtimeRatio: Number((renderSeconds / spec.seconds).toFixed(2)),
      bytes: (await stat(stage)).size, pictureSha256: verified.pictureSha256,
      usage: { renderTextProviderRequests: 0, renderImageRequests: 0,
        rasterGenerationCallsSharedAcrossB02B03B04: spec.art ? 1 : 0,
        rasterProviderReportedTokens: null, rasterProviderReportedLatency: null,
        note: 'The imported raster is reused; the local rerender does not invoke a provider. Authoring session usage is not measured by the benchmark.' } };
    await rename(stage, video);
    await writeFile(video.replace(/\.mp4$/, '.json'), JSON.stringify(metrics, null, 2) + '\n');
    console.log(JSON.stringify(metrics));
  } finally {
    await rm(stage, { force: true });
  }
}
