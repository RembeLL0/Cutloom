import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;

let asr = null;
let current = '';

async function load(model) {
  if (asr && current === model) return asr;
  const gpu = !!(self.navigator && navigator.gpu && (await navigator.gpu.requestAdapter().catch(() => null)));
  const opts = {
    progress_callback: (p) => {
      if (p.status === 'progress' && p.file?.endsWith('.onnx')) postMessage({ type: 'load', file: p.file, progress: p.progress / 100 });
    },
  };
  if (gpu) {
    opts.device = 'webgpu';
    opts.dtype = { encoder_model: 'fp32', decoder_model_merged: 'q4' };
  } else {
    opts.dtype = 'q8';
  }
  asr = await pipeline('automatic-speech-recognition', model, opts);
  current = model;
  postMessage({ type: 'ready', gpu });
  return asr;
}

self.onmessage = async ({ data }) => {
  try {
    const p = await load(data.model);
    postMessage({ type: 'status', msg: 'Yazıya dökülüyor…' });
    const out = await p(data.audio, {
      language: 'turkish',
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: data.words ? 'word' : true,
    });
    postMessage({ type: 'done', chunks: out.chunks || [] });
  } catch (err) {
    postMessage({ type: 'error', msg: err.message || String(err) });
  }
};
