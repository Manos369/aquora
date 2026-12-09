// AQUORA voice server: talks to Sarvam AI so the browser never sees the API key.
// Saaras v4 (speech to text), Mayura (translation), Bulbul v3 (text to speech).
const API = process.env.SARVAM_BASE || 'https://api.sarvam.ai';
const KEY = () => process.env.SARVAM_API_KEY || '';
const LANGS = ['en-IN','kn-IN','hi-IN','ta-IN','te-IN','ml-IN','bn-IN','gu-IN','mr-IN','od-IN','pa-IN'];
// One Bulbul v3 voice per language. Change these to taste: see docs.sarvam.ai voices page.
const SPEAKER = { 'en-IN':'priya','kn-IN':'kavya','hi-IN':'priya','ta-IN':'kavitha','te-IN':'shreya','ml-IN':'ritu' };

async function sarvam(path, init) {
  const r = await fetch(API + path, { ...init, headers: { 'api-subscription-key': KEY(), ...(init.headers || {}) } });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = { raw: text }; }
  if (!r.ok) { const m = json?.error?.message || json?.message || text.slice(0, 200); throw Object.assign(new Error(`Sarvam ${path} ${r.status}: ${m}`), { status: r.status }); }
  return json;
}

export function health() { return { ok: true, sarvam: !!KEY(), chat: !!KEY() }; }

// audio: Buffer, type: mime type, lang: 'unknown' or a BCP-47 code
export async function stt(audio, type0, lang) {
  // Browsers label recordings like 'audio/webm;codecs=opus'; Sarvam only accepts the plain type.
  const type = String(type0 || 'audio/webm').split(';')[0].trim().toLowerCase();
  const form = (mode) => {
    const f = new FormData();
    f.append('file', new Blob([audio], { type }), 'speech.' + (type.includes('mp4') || type.includes('m4a') || type.includes('aac') ? 'mp4' : type.includes('ogg') ? 'ogg' : type.includes('wav') ? 'wav' : type.includes('mpeg') || type.includes('mp3') ? 'mp3' : 'webm'));
    f.append('model', 'saaras:v4');
    f.append('mode', mode);
    f.append('language_code', LANGS.includes(lang) ? lang : 'unknown');
    return f;
  };
  const [tr, en] = await Promise.all([
    sarvam('/speech-to-text', { method: 'POST', body: form('transcribe') }),
    lang === 'en-IN' ? Promise.resolve(null) : sarvam('/speech-to-text', { method: 'POST', body: form('translate') }).catch(() => null),
  ]);
  return { transcript: tr.transcript || '', english: en?.transcript || (tr.language_code === 'en-IN' ? tr.transcript : ''), language: tr.language_code || lang };
}

// text: English text from the app (or already-native text when translate is false)
export async function speak({ text, lang = 'en-IN', translate = false, speak = true }) {
  if (!text || typeof text !== 'string') throw Object.assign(new Error('text is required'), { status: 400 });
  if (!LANGS.includes(lang)) lang = 'en-IN';
  let out = text.slice(0, 1000);
  if (translate && lang !== 'en-IN') {
    const t = await sarvam('/translate', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: out, source_language_code: 'en-IN', target_language_code: lang, model: 'mayura:v1', mode: 'modern-colloquial', numerals_format: 'international' }) });
    out = t.translated_text || out;
  }
  if (!speak) return { text: out };
  const a = await sarvam('/text-to-speech', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: out.slice(0, 2500), language_code: lang, model: 'bulbul:v3', speaker: SPEAKER[lang] || 'priya', pace: 1.05, output_audio_codec: 'mp3', speech_sample_rate: 24000 }) });
  return { text: out, audio: (a.audios || []).join(''), mime: 'audio/mpeg' };
}

export async function readBody(req, limit = 8 * 1024 * 1024) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw Object.assign(new Error('audio too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
export function send(res, status, obj) { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(obj)); }

// ---- fair-use guard: stops a shared juror link from running up your Sarvam bill ----
// Per visitor (IP) per minute, plus a daily cap per server instance. Vercel keeps these counters in memory,
// so treat them as a safety net and also set a spending limit in the Sarvam dashboard.
const hits = new Map(); let day = '', dayN = 0;
const PER_MIN = +process.env.RATE_PER_MIN || 30, DAILY = +process.env.DAILY_CAP || 2000;
export function guard(req, res) {
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '?').toString().split(',')[0].trim();
  const now = Date.now(), d = new Date().toISOString().slice(0, 10);
  if (d !== day) { day = d; dayN = 0; }
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000); arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  if (++dayN > DAILY) { send(res, 429, { error: 'daily demo limit reached' }); return false; }
  if (arr.length > PER_MIN) { send(res, 429, { error: 'too many requests, wait a moment' }); return false; }
  return true;
}

// ---- conversation brain: Sarvam chat model answers open questions from the live data ----
const CHAT_MODEL = () => process.env.SARVAM_CHAT_MODEL || 'sarvam-105b';
export async function chat({ q, state, history }) {
  if (!q || typeof q !== 'string') throw Object.assign(new Error('q is required'), { status: 400 });
  const sys = `You are AQUORA, a calm voice co-driver for riders and drivers (bikes, autos, cabs, fleets) in Bengaluru during monsoon flooding. Answers are heard, not read.
Rules: reply in plain English, at most two short sentences, no lists, no markdown. Use only the LIVE DATA below and never invent readings. If the rider asks to go somewhere, see a camera or see a junction on the map, include an action. If the data cannot answer, say briefly what you can help with.
Reply ONLY as JSON: {"say":"...","act":null} or {"say":"...","act":{"type":"navigate_to","arg":"<saved place key>"}} or {"type":"open_camera","arg":"<bollard id>"} or {"type":"show_on_map","arg":"<bollard id>"}.
LIVE DATA
${String(state || '').slice(0, 6000)}`;
  const msgs = [{ role: 'system', content: sys }];
  for (const h of Array.isArray(history) ? history.slice(-6) : []) if (h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string') msgs.push({ role: h.role, content: h.content.slice(0, 400) });
  msgs.push({ role: 'user', content: q.slice(0, 400) });
  const j = await sarvam('/v1/chat/completions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: CHAT_MODEL(), messages: msgs, temperature: 0.3, max_tokens: 400 }) });
  let t = String(j?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const m = t.match(/\{[\s\S]*\}/);
  try { const o = JSON.parse(m ? m[0] : t); return { say: String(o.say || '').slice(0, 400), act: o.act && o.act.type ? { type: String(o.act.type), arg: String(o.act.arg || '') } : null }; }
  catch { return { say: t.replace(/[{}"]/g, '').slice(0, 300), act: null }; }
}

// One-tap check for every language: opens /api/selftest and shows which step works or fails.
export async function selftest() {
  const out = {};
  await Promise.all(['en-IN', 'kn-IN', 'hi-IN', 'ta-IN', 'ml-IN', 'te-IN'].map(async (lang) => {
    const r = { translate: 'skipped', speak: '' };
    try {
      if (lang !== 'en-IN') { const t = await speak({ text: 'There is water ahead. Please go slowly.', lang, translate: true, speak: false }); r.translate = 'ok: ' + t.text; }
      const a = await speak({ text: lang === 'en-IN' ? 'Water ahead.' : 'Water ahead.', lang, translate: false, speak: true });
      r.speak = a.audio ? 'ok (' + Math.round(a.audio.length / 1000) + ' kb audio)' : 'no audio returned';
    } catch (e) { r[r.translate === 'skipped' || r.translate.startsWith('ok') ? 'speak' : 'translate'] = 'FAILED: ' + e.message; if (!r.speak) r.speak = 'not reached'; }
    out[lang] = r;
  }));
  return out;
}
