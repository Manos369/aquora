import { speak, guard, readBody, send } from '../lib/sarvam.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST JSON to this endpoint' });
  if (!guard(req, res)) return;
  try {
    const body = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : JSON.parse((await readBody(req, 64 * 1024)).toString() || '{}');
    send(res, 200, await speak(body));
  } catch (e) { send(res, e.status || 500, { error: e.message }); }
}
