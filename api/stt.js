import { stt, guard, readBody, send } from '../lib/sarvam.js';
export const config = { api: { bodyParser: false } };
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST audio to this endpoint' });
  if (!guard(req, res)) return;
  try {
    const buf = Buffer.isBuffer(req.body) ? req.body : await readBody(req);
    if (!buf.length) return send(res, 400, { error: 'no audio received' });
    send(res, 200, await stt(buf, req.headers['content-type'], req.headers['x-lang'] || 'unknown'));
  } catch (e) { send(res, e.status || 500, { error: e.message }); }
}
