import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import coreURL from '@ffmpeg/core?url';
import wasmURL from '@ffmpeg/core/wasm?url';

let ff = null;
let loading = null;
let logSink = null;
let progSink = null;
let lastLogs = [];

export async function getFF() {
  if (ff) return ff;
  if (!loading) {
    loading = (async () => {
      const f = new FFmpeg();
      f.on('log', ({ message }) => {
        lastLogs.push(message);
        logSink?.(message);
      });
      f.on('progress', ({ progress }) => progSink?.(Math.max(0, Math.min(1, progress))));
      await f.load({ coreURL, wasmURL });
      // altyazı yakmak için yazı tipi
      const font = await fetchFile('/fonts/DejaVuSans-Bold.ttf');
      await f.createDir('/fonts');
      await f.writeFile('/fonts/DejaVuSans-Bold.ttf', font);
      ff = f;
      return f;
    })();
  }
  return loading;
}

export function onLog(fn) { logSink = fn; }
export function onProgress(fn) { progSink = fn; }

// komutu çalıştırır, o komutun loglarını döner
export async function run(args) {
  const f = await getFF();
  lastLogs = [];
  const code = await f.exec(args);
  const logs = lastLogs.join('\n');
  if (code !== 0) throw new Error('ffmpeg hata verdi:\n' + logs.split('\n').slice(-8).join('\n'));
  return logs;
}

// hata verse de logları döner (bilgi almak için)
export async function probe(args) {
  const f = await getFF();
  lastLogs = [];
  await f.exec(args);
  return lastLogs.join('\n');
}

export async function put(name, file) {
  const f = await getFF();
  await f.writeFile(name, file instanceof Uint8Array ? file : await fetchFile(file));
}

export async function get(name) {
  const f = await getFF();
  return f.readFile(name);
}

export async function del(...names) {
  const f = await getFF();
  for (const n of names) {
    try { await f.deleteFile(n); } catch {}
  }
}

export async function info(name) {
  const log = await probe(['-hide_banner', '-i', name]);
  const v = log.match(/Video: .*?(\d{2,5})x(\d{2,5})/);
  const d = log.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const rot = log.match(/rotation of (-?[\d.]+)/);
  let w = v ? +v[1] : 0, h = v ? +v[2] : 0;
  if (rot && Math.abs(Math.round(+rot[1])) % 180 === 90) [w, h] = [h, w];
  return {
    w, h,
    dur: d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0,
    audio: /Audio: /.test(log),
    video: !!v,
  };
}
