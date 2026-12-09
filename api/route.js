// POST {"origin":{"lat":12.91,"lng":77.649},"destination":{"lat":12.9265,"lng":77.68}}
// → { pick, options[] } ranked driest first, each with Google's routeToken.
import { readBody, send } from '../lib/sarvam.js';
import { routes } from '../lib/floods.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try { const b = JSON.parse((await readBody(req, 10000)).toString() || '{}'); if (!b.origin || !b.destination) return send(res, 400, { error: 'origin and destination {lat,lng} are required' }); send(res, 200, await routes(b.origin, b.destination)); }
  catch (e) { send(res, e.status || 500, { error: e.message }); }
}
