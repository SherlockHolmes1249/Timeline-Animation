# Timeline Animation — Your Year in Motion

Turn your **Google Maps `Timeline.json`** export into a glowing, interactive animated travel map with stats, road-trip highlights, and real **H.264 `.mp4` video export** — running **100% locally in your browser** so your location history never leaves your device.

## Features
- **100% Private (Client-Side Only):** Drag & drop your `Timeline.json` directly into the browser — zero backend, zero uploads.
- **Supports Both Google Formats:** Modern on-device `semanticSegments` exports and legacy Google Takeout `timelineObjects` exports.
- **Auto-Detects Your Region & Timezone:** Works anywhere in the world across multiple years and months.
- **Smart Pace Animation:** Smoothly lingers on long road trips and flights while speeding through idle nights, with glowing trails, arrival ripples, and density heatmaps.
- **Interactive Insights Drawer:** Monthly distance chart, transport mode breakdown, major road trips, and top visited places.
- **Real H.264 `.mp4` Video Export:** Uses WebCodecs + `mp4-muxer` (with progressive `fastStart`) or native `MediaRecorder` MP4 so videos play cleanly on Windows, macOS, WhatsApp, Instagram, and mobile phones.
- **Free English Map Out of the Box:** Uses [OpenFreeMap](https://openfreemap.org) vector tiles with English labels and no API key (OpenStreetMap tiles as fallback). A [Carto Basemap API Key](https://carto.com/basemaps/apikey/) can optionally be pasted in **Map & Style** for Carto tiles.

## How Users Export `Timeline.json`
- **Android:** Google Maps → Profile picture → **Your Timeline** → `⋮` → **Location & privacy settings** → **Export Timeline data** → save `Timeline.json`.
- **iPhone (iOS):** Google Maps → Profile picture → **Your Timeline** → `⋯` → **Location & privacy settings** → **Export Timeline data**.

## Run Locally
Double-click `Start Timeline.bat` (Windows), or run:
```bash
node server.js
```
Then open `http://127.0.0.1:4173/`.

*(Optional)* Copy `config.local.example.js` to `config.local.js` and add your free Carto API key. `config.local.js`, `Timeline.json`, and `timeline-data.js` are all listed in `.gitignore` so your private data and API key are never committed.

## Publish Free for Everyone to Use

### Option 1: GitHub Pages (Free, Easiest)
1. Create a **new public repository** on GitHub (e.g., `timeline-animation`).
2. Double-check that **`Timeline.json`**, **`timeline-data.js`**, and **`config.local.js`** are **NOT** uploaded (`.gitignore` already blocks them).
3. Push the public files (`index.html`, `styles.css`, `app.js`, `parser.js`, `README.md`, `LICENSE`, `.gitignore`, `config.local.example.js`):
   ```bash
   git init
   git add .
   git commit -m "Initial release: Timeline Animation"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/timeline-animation.git
   git push -u origin main
   ```
4. On GitHub → **Settings** → **Pages** → **Build and deployment** → Source: **Deploy from a branch** → Branch: `main` / `(root)` → **Save**.
5. Your app will be live at `https://YOUR_USERNAME.github.io/timeline-animation/`!

### Option 2: Netlify Drop / Vercel (Drag & Drop)
- Go to **app.netlify.com/drop** (or **vercel.com**) and drag the public files folder in — instant HTTPS link in ~15 seconds. (Be sure NOT to include `Timeline.json`, `timeline-data.js`, or `config.local.js`!)

## Privacy Checklist Before Publishing
- [ ] `Timeline.json` is NOT in the repo
- [ ] `timeline-data.js` is NOT in the repo
- [ ] `config.local.js` (your Carto API key) is NOT in the repo
- [ ] Test the **Try Interactive Demo** button (it uses a fictional European dataset)

## License
MIT
