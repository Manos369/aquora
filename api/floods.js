// GET → GeoJSON of every bollard's status (draw it as markers/polylines on a Google map).
// POST {id,lat,lng,place,street,status,road,fc30,lanes} → bollard or camera ingest.
// Protect POST with INGEST_TOKEN (sent as the X-Ingest-Token header) before going live.
import { readBody, send } from '../lib/sarvam.js';
import { geojson, upsert } from '../lib/floods.js';
export default async function handler(req, res) {
  if (req.method === 'POST') {
    if (!process.env.INGEST_TOKEN || req.headers['x-ingest-token'] !== process.env.INGEST_TOKEN) return send(res, 401, { error: 'set INGEST_TOKEN and send it as X-Ingest-Token' });
    try { send(res, 200, upsert(JSON.parse((await readBody(req, 10000)).toString()))); } catch (e) { send(res, e.status || 400, { error: e.message }); }
    return;
  }
  send(res, 200, geojson());
}
