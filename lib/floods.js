// AQUORA flood store + Google Routes helpers (sample code for the "on top of Google Maps" version).
// In production the store is fed by bollards, cameras and rider reports. Here it starts with a few
// simulated Bengaluru readings so the endpoints return something. Coordinates are approximate.
const ROUTES = process.env.GOOGLE_ROUTES_BASE || 'https://routes.googleapis.com';
const GKEY = () => process.env.GOOGLE_MAPS_API_KEY || '';

// status: clear | caution (shallow) | avoid (waterlogged) | unknown (no reading)
// road: cm of water on the road. fc30: forecast status in 30 minutes. lanes: 'all' when fully blocked.
const store = new Map([
  ['SB-01', { id:'SB-01', place:'Silk Board junction', street:'Hosur Road', lat:12.9177, lng:77.6238, status:'avoid',   road:16, fc30:'avoid',   lanes:'some' }],
  ['AG-02', { id:'AG-02', place:'Agara junction',      street:'Sarjapur Road', lat:12.9237, lng:77.6487, status:'avoid', road:12, fc30:'avoid', lanes:'all' }],
  ['IB-03', { id:'IB-03', place:'Iblur junction',      street:'Outer Ring Road', lat:12.9213, lng:77.6654, status:'caution', road:5, fc30:'avoid', lanes:'some' }],
  ['BL-04', { id:'BL-04', place:'Bellandur',           street:'Outer Ring Road', lat:12.9260, lng:77.6762, status:'caution', road:4, fc30:'caution', lanes:'some' }],
  ['DM-05', { id:'DM-05', place:'Domlur flyover',      street:'Old Airport Road', lat:12.9610, lng:77.6387, status:'clear', road:0, fc30:'caution', lanes:'some' }],
]);
const since = new Date().toISOString();

export function list() { return [...store.values()]; }

// Bollard / camera ingest: { id, lat, lng, place, street, status, road, fc30, lanes }
export function upsert(r) {
  if (!r || typeof r.id !== 'string' || !isFinite(r.lat) || !isFinite(r.lng)) throw Object.assign(new Error('id, lat and lng are required'), { status: 400 });
  const ok = ['clear','caution','avoid','unknown'];
  const cur = store.get(r.id) || {};
  const next = { ...cur, ...r, status: ok.includes(r.status) ? r.status : cur.status || 'unknown', fc30: ok.includes(r.fc30) ? r.fc30 : cur.fc30 || 'unknown', at: new Date().toISOString() };
  store.set(r.id, next); return next;
}

export function geojson() {
  return { type:'FeatureCollection', features: list().map(f => ({ type:'Feature', geometry:{ type:'Point', coordinates:[f.lng, f.lat] }, properties:{ id:f.id, place:f.place, street:f.street, status:f.status, road_cm:f.road, forecast_30min:f.fc30 } })) };
}

// Waze for Cities CIFS feed. Wet roads → HAZARD / HAZARD_WEATHER_FLOOD.
// ROAD_CLOSED only when every lane is blocked. Polyline is "lat lon lat lon" around the spot.
export function cifs() {
  const off = 0.0007; // ~75 m either side of the junction
  const incidents = list().filter(f => f.status === 'avoid' || f.status === 'caution').map(f => {
    const closed = f.status === 'avoid' && f.lanes === 'all';
    return {
      id: 'aquora-' + f.id,
      type: closed ? 'ROAD_CLOSED' : 'HAZARD',
      ...(closed ? {} : { subtype: 'HAZARD_WEATHER_FLOOD' }),
      polyline: `${(f.lat - off).toFixed(6)} ${f.lng.toFixed(6)} ${(f.lat + off).toFixed(6)} ${f.lng.toFixed(6)}`,
      street: f.street,
      starttime: f.at || since,
      description: f.status === 'avoid' ? `Waterlogged, about ${Math.round(f.road)} cm (AQUORA bollard ${f.id})` : `Shallow water, about ${Math.round(f.road)} cm (AQUORA bollard ${f.id})`,
      direction: 'BOTH_DIRECTIONS',
      source: { reference: 'aquora', name: 'AQUORA smart bollards' },
    };
  });
  return { incidents };
}

// Google encoded polyline → [[lat,lng],...]
export function decode(str) {
  const out = []; let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, s = 0, r = 0;
      do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32);
      const d = r & 1 ? ~(r >> 1) : r >> 1;
      if (k === 0) lat += d; else lng += d;
    }
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}
const R = 6371000, rad = x => x * Math.PI / 180;
function distToSeg(p, a, b) { // metres from point p to segment ab, flat-earth (fine at city scale)
  const kx = Math.cos(rad(p[0])) * R * Math.PI / 180, ky = R * Math.PI / 180;
  const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * ky, bx = (b[1] - p[1]) * kx, by = (b[0] - p[0]) * ky;
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}
const COST = { clear: 0, caution: 1, unknown: 3, avoid: 10 };
// Which flood points sit on this line (within 40 m)? Score now and in 30 minutes.
export function score(pts) {
  const hits = [];
  for (const f of list()) {
    let best = Infinity; for (let i = 1; i < pts.length; i++) best = Math.min(best, distToSeg([f.lat, f.lng], pts[i - 1], pts[i]));
    if (best <= 40 && f.status !== 'clear' || best <= 40 && f.fc30 !== 'clear') hits.push({ id: f.id, place: f.place, status: f.status, road_cm: f.road, forecast_30min: f.fc30 });
  }
  const now = hits.reduce((s, h) => s + COST[h.status], 0), soon = hits.reduce((s, h) => s + COST[h.forecast_30min], 0);
  return { hits, wet: now + 0.5 * soon, blocked: hits.some(h => h.status === 'avoid') };
}

// Ask Google for traffic-aware options with route tokens, then rank them by water, then time.
export async function routes(origin, destination) {
  if (!GKEY()) throw Object.assign(new Error('Set GOOGLE_MAPS_API_KEY to use /api/route'), { status: 503 });
  const ll = p => ({ location: { latLng: { latitude: +p.lat, longitude: +p.lng } } });
  const r = await fetch(ROUTES + '/directions/v2:computeRoutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': GKEY(),
      'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.routeToken,routes.routeLabels' },
    body: JSON.stringify({ origin: ll(origin), destination: ll(destination), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', computeAlternativeRoutes: true }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Routes API ' + r.status + ': ' + (j?.error?.message || 'error')), { status: 502 });
  const opts = (j.routes || []).map((rt, i) => {
    const s = score(decode(rt.polyline?.encodedPolyline || ''));
    return { index: i, labels: rt.routeLabels || [], durationSec: parseInt(rt.duration) || 0, distanceMeters: rt.distanceMeters || 0, routeToken: rt.routeToken, polyline: rt.polyline?.encodedPolyline, ...s };
  });
  opts.sort((a, b) => a.blocked - b.blocked || a.wet - b.wet || a.durationSec - b.durationSec);
  return { pick: opts[0] || null, options: opts, note: 'Pass pick.routeToken to the Navigation SDK setDestinations call. Re-check the remaining route on progress updates, as the SDK may adapt it for traffic.' };
}
