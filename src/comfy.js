// ComfyUI bağlantısı: video üretim iş akışları
export const API = 'http://127.0.0.1:8188';
export const NEG = 'blurry, low quality, distorted, deformed, extra fingers, warped text, watermark, subtitles, flicker, jitter, static frame, overexposed, ugly, artifacts, morphing';

// seçimlerin İngilizce karşılıkları (prompta eklenir)
export const CAM = {
  auto: '', push: 'slow cinematic push-in camera movement', orbit: 'smooth orbit around the subject',
  drone: 'aerial drone shot slowly descending', hand: 'handheld camera with subtle natural shake',
  still: 'static locked-off camera', track: 'smooth lateral tracking shot', pull: 'slow pull-back reveal',
};
export const LIGHT = {
  auto: '', gold: 'warm golden hour sunlight', day: 'soft natural daylight', neon: 'night scene with neon lights and reflections',
  studio: 'clean studio lighting', moody: 'low-key dramatic lighting with deep shadows',
};
export const STYLE = {
  cine: 'cinematic, shallow depth of field, film look, high detail', ad: 'premium commercial product shot, crisp details, clean composition',
  real: 'realistic smartphone footage look, natural colors', lux: 'luxury high-end aesthetic, elegant, rich tones',
  social: 'energetic social media style, vibrant colors', doc: 'documentary style, natural and authentic',
};
export const SIZES = { // [genişlik, yükseklik] — 32'nin katı
  '9:16': { fast: [480, 832], hq: [704, 1280] },
  '16:9': { fast: [832, 480], hq: [1280, 704] },
  '1:1': { fast: [640, 640], hq: [960, 960] },
};


export async function api(path, opts = {}) {
  const r = await fetch(API + path, opts);
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text().catch(() => '')}`.slice(0, 300));
  return r.json();
}

export function graph5(prompt, s, img) {
  const g = {
    1: { class_type: 'UNETLoader', inputs: { unet_name: 'wan2.2_ti2v_5B_fp16.safetensors', weight_dtype: 'default' } },
    2: { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
    3: { class_type: 'VAELoader', inputs: { vae_name: 'wan2.2_vae.safetensors' } },
    4: { class_type: 'ModelSamplingSD3', inputs: { model: ['1', 0], shift: 8.0 } },
    5: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: prompt } },
    6: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 0], text: NEG } },
    7: { class_type: 'Wan22ImageToVideoLatent', inputs: { vae: ['3', 0], width: s.w, height: s.h, length: s.frames, batch_size: 1 } },
    8: { class_type: 'KSampler', inputs: { model: ['4', 0], positive: ['5', 0], negative: ['6', 0], latent_image: ['7', 0],
      seed: Math.floor(Math.random() * 1e15), steps: s.steps, cfg: 5.0, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1.0 } },
    9: { class_type: 'VAEDecode', inputs: { samples: ['8', 0], vae: ['3', 0] } },
    10: { class_type: 'CreateVideo', inputs: { images: ['9', 0], fps: 24.0 } },
    11: { class_type: 'SaveVideo', inputs: { video: ['10', 0], filename_prefix: 'editlab/video', format: 'mp4', codec: 'h264' } },
  };
  if (img) {
    g[12] = { class_type: 'LoadImage', inputs: { image: img } };
    g[7].inputs.start_image = ['12', 0];
  }
  return { g, decode: '9', stages: { 8: 1 } };
}

// Wan 2.2 I2V 14B (GGUF) + lightx2v 4 adım: 2 adım yüksek gürültü, 2 adım düşük gürültü
export function graph14(prompt, s, img, end) {
  const seed = Math.floor(Math.random() * 1e15);
  const ks = (mdl, from, to, latent, first) => ({ class_type: 'KSamplerAdvanced', inputs: {
    model: mdl, add_noise: first ? 'enable' : 'disable', noise_seed: seed, steps: 4, cfg: 1.0, sampler_name: 'euler', scheduler: 'simple',
    positive: ['12', 0], negative: ['12', 1], latent_image: latent, start_at_step: from, end_at_step: to,
    return_with_leftover_noise: first ? 'enable' : 'disable' } });
  const g = {
    1: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'Wan2.2-I2V-A14B-HighNoise-Q4_K_M.gguf' } },
    2: { class_type: 'UnetLoaderGGUF', inputs: { unet_name: 'Wan2.2-I2V-A14B-LowNoise-Q4_K_M.gguf' } },
    3: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['1', 0], lora_name: 'wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors', strength_model: 1.0 } },
    4: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['2', 0], lora_name: 'wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors', strength_model: 1.0 } },
    5: { class_type: 'ModelSamplingSD3', inputs: { model: ['3', 0], shift: 5.0 } },
    6: { class_type: 'ModelSamplingSD3', inputs: { model: ['4', 0], shift: 5.0 } },
    7: { class_type: 'CLIPLoader', inputs: { clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', type: 'wan', device: 'default' } },
    8: { class_type: 'CLIPTextEncode', inputs: { clip: ['7', 0], text: prompt } },
    9: { class_type: 'CLIPTextEncode', inputs: { clip: ['7', 0], text: NEG } },
    10: { class_type: 'VAELoader', inputs: { vae_name: 'wan_2.1_vae.safetensors' } },
    11: { class_type: 'LoadImage', inputs: { image: img } },
    13: ks(['5', 0], 0, 2, ['12', 2], true),
    14: ks(['6', 0], 2, 10000, ['13', 0], false),
    15: { class_type: 'VAEDecode', inputs: { samples: ['14', 0], vae: ['10', 0] } },
    16: { class_type: 'CreateVideo', inputs: { images: ['15', 0], fps: s.fps } },
    17: { class_type: 'SaveVideo', inputs: { video: ['16', 0], filename_prefix: 'editlab/video14', format: 'mp4', codec: 'h264' } },
  };
  const base = { positive: ['8', 0], negative: ['9', 0], vae: ['10', 0], width: s.w, height: s.h, length: s.frames, batch_size: 1, start_image: ['11', 0] };
  if (end) {
    g[18] = { class_type: 'LoadImage', inputs: { image: end } };
    g[12] = { class_type: 'WanFirstLastFrameToVideo', inputs: { ...base, end_image: ['18', 0] } };
  } else {
    g[12] = { class_type: 'WanImageToVideo', inputs: base };
  }
  return { g, decode: '15', stages: { 13: 1, 14: 2 } };
}

