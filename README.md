# AQUORA voice server

The AQUORA rider app plus a tiny server that connects its co-driver to Sarvam AI:

- **Saaras v4** hears the rider in any Indian language (and gives an English copy for the app to understand)
- **Mayura** turns the app's answers into everyday Kannada, Hindi, Tamil, Telugu or Malayalam
- **Bulbul v3** speaks the answer in a natural Indian voice

Your Sarvam API key stays on the server. The browser only talks to `/api/stt` and `/api/speak`.

## 1. Get a Sarvam API key
Sign in at https://dashboard.sarvam.ai and create an API key.

## 2a. Run it on your laptop
Needs Node 18 or newer. No packages to install.

```
SARVAM_API_KEY=your_key node server.js
```
Open http://localhost:3000. The co-driver card should say "Sarvam Bulbul". The microphone works on localhost.

On Windows PowerShell: `$env:SARVAM_API_KEY="your_key"; node server.js`

## 2b. Put it online with Vercel
1. Push this folder to a GitHub repo (the `.gitignore` keeps your key out).
2. In Vercel: Add New → Project → import the repo. Framework preset: **Other**. Leave build settings empty.
3. Settings → Environment Variables → add `SARVAM_API_KEY`.
4. Deploy. Open the site on your phone; the mic needs https, which Vercel gives you.

## Sharing the link with jurors
- Languages: English, Kannada, Hindi, Tamil, Telugu and Malayalam. The mic listens in any of them and switches the app's language by itself.
- Known questions (water ahead, take me home, is X ok) are answered instantly by the app. Anything else goes to `/api/chat`, where Sarvam's chat model answers from the live junction data and can start navigation, open a camera or show a junction. Set `SARVAM_CHAT_MODEL` to change the model.
- Every voice call costs credits. The server limits each visitor to 30 calls a minute and 2,000 calls a day (`RATE_PER_MIN`, `DAILY_CAP`). Also set a spending limit in the Sarvam dashboard.
- After the demo, delete or rotate the `SARVAM_API_KEY` in Vercel.

## What's where
- `public/index.html` the app on its own: share this with jurors
- `public/present.html` the presenter view: the app plus screen switch (phone, landscape, car), scenes and storm controls
- `public/how-it-works.html` how AQUORA could run on top of Google Maps, plus footage credits
- `public/` also holds the map data and camera footage
- `api/health.js` tells the app Sarvam is available
- `api/stt.js` audio in → `{ transcript, english, language }`
- `api/speak.js` `{ text, lang, translate }` → `{ text, audio (base64 mp3) }`
- `lib/sarvam.js` the Sarvam calls; change the voice for each language in `SPEAKER`

Costs: each spoken answer is one Bulbul call (plus one Mayura call when not in English); each question is one or two Saaras calls. Check current pricing on sarvam.ai.

Without the server (for example the claude.ai preview), the app falls back to Claude's voice or the device voice.

## Optional: AQUORA on top of Google Maps (sample endpoints)
These show how the flood data would plug into Google's routing and into Waze. They are samples: the flood store starts with a few simulated Bengaluru readings and lives in memory (on Vercel each instance has its own copy; use a database such as Postgres or Redis for real use).

- `POST /api/route` with `{"origin":{"lat":..,"lng":..},"destination":{"lat":..,"lng":..}}`
  calls the Google Routes API (`computeRoutes`, driving, traffic-aware, alternatives on, route token in the field mask), checks each option against the flood store now and in 30 minutes, and returns them driest first. In an Android or iOS app built on the Google Navigation SDK, pass `pick.routeToken` to `setDestinations`, then re-check the remaining route on progress updates. Needs `GOOGLE_MAPS_API_KEY` with the Routes API enabled; this is billed per request by Google.
- `GET /api/floods` returns GeoJSON points (status, cm of water, 30-minute forecast) to draw on a Google map. `POST /api/floods` is the bollard and camera upload; it needs `INGEST_TOKEN`, sent as the `X-Ingest-Token` header.
- `GET /api/waze-cifs` (also `/api/waze-cifs.json` locally) is a Waze for Cities CIFS feed: wet roads as `HAZARD` / `HAZARD_WEATHER_FLOOD`, and `ROAD_CLOSED` only when every lane is blocked. Register the URL in the Waze Partner Hub; Waze validates feeds before they go live.

Limits worth knowing: Google routes can't be told to avoid an area, so AQUORA picks among Google's alternatives; no alternatives come back for trips with intermediate stops; route tokens need traffic-aware driving.
