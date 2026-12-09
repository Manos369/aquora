// POST {"q":"is silk board ok?","state":"<live data text>","history":[{role,content}]} -> {say, act}
import { chat, guard, readBody, send } from '../lib/sarvam.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST JSON to this endpoint' });
  if (!guard(req, res)) return;
  try { const b = JSON.parse((await readBody(req, 32 * 1024)).toString() || '{}'); send(res, 200, await chat(b)); }
  catch (e) { send(res, e.status || 500, { error: e.message }); }
}
