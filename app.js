(() => {
  'use strict';

  const Parser = window.TimelineParser;
  if (!Parser) {
    document.body.innerHTML = '<div style="padding:40px;color:#fff;font-family:sans-serif">Failed to load parser.js.</div>';
    return;
  }

  const MODE_META = Parser.MODES; // 8 modes
  const EARTH_CIRC_KM = 40075;
  const PALETTES = {
    mode: MODE_META.map(m => m.color),
    electric: ['#22d3ee', '#38bdf8', '#818cf8', '#a78bfa', '#67e8f9', '#60a5fa', '#c084fc', '#2dd4bf'],
    ember: ['#fb7185', '#fb923c', '#facc15', '#f97316', '#fda4af', '#f59e0b', '#fde047', '#ef4444']
  };

  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const STORAGE_KEY_CARTO = 'timeline_carto_api_key';
  const savedKey = (() => { try { return localStorage.getItem(STORAGE_KEY_CARTO) || ''; } catch { return ''; } })();
  const initialCartoKey = (window.APP_CONFIG && window.APP_CONFIG.cartoApiKey) || savedKey || '';

  // Active dataset (replaced when user uploads a file, clicks Demo, or loads local)
  let DATA = null;
  let TZ_SEC = 0;
  let homePlace = { lat: 0, lng: 0 };

  // --- State ---
  const state = {
    onWelcome: true,
    isDemoBg: false,
    rangeKey: 'all',
    availableYears: [],
    basemap: 'dark',
    cartoKey: initialCartoKey,
    camera: 'overview',
    palette: 'mode',
    smartPace: true,
    durationSec: 60,
    playing: false,
    progress: 0,
    currentT: 0,
    showCumTrail: true,
    showGlow: true,
    showHeatmap: true,
    showPins: true,
    showCallouts: true,
    drawerOpen: false,
    activeTrips: [],
    activeVisits: [],
    activePlaces: [],
    activeMemories: [],
    activeDaily: [],
    minT: 0,
    maxT: 1,
    totalKm: 0,
    paceKnots: [],
    tripCumDist: [],
    ripples: [],
    seenPlaces: new Set(),
    lastCalloutTripIdx: -1,
    calloutHideTimer: null,
    lastFrameMs: 0,
    cam: null,
    holdToken: 0,
    exporting: false,
    exportStop: false,
    exportClock: 0,
    lastZoomMs: 0,
    currentHead: null,
    tileErrors: 0,
    usingOsmFallback: false
  };

  // --- DOM Helpers ---
  const $ = id => document.getElementById(id);
  const canvas = $('routeCanvas');
  const ctx = canvas.getContext('2d');
  const sparkCanvas = $('sparklineCanvas');
  const sparkCtx = sparkCanvas.getContext('2d');

  // --- Time Formatting (auto-adapted to uploaded dataset's timezone) ---
  function toLocalDate(epochSec) { return new Date((epochSec + TZ_SEC) * 1000); }
  function localYM(epochSec) { return toLocalDate(epochSec).toISOString().slice(0, 7); }
  function localYear(epochSec) { return toLocalDate(epochSec).toISOString().slice(0, 4); }
  function localDay(epochSec) { return toLocalDate(epochSec).toISOString().slice(0, 10); }
  function tzLabel() {
    const mins = Math.round(TZ_SEC / 60);
    if (mins === 0) return 'UTC';
    const sign = mins >= 0 ? '+' : '-';
    const abs = Math.abs(mins);
    const h = Math.floor(abs / 60), m = abs % 60;
    return `UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`;
  }
  function formatDateShort(epochSec) {
    const d = toLocalDate(epochSec);
    return `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
  }
  function formatSubDate(epochSec) {
    const d = toLocalDate(epochSec);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return `${DAY_NAMES[d.getUTCDay()]} · ${hh}:${mm} ${tzLabel()}`;
  }
  function formatNum(n, dec = 1) {
    return n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function formatInt(n) { return Math.round(n).toLocaleString('en-US'); }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function modeColor(m) {
    const arr = PALETTES[state.palette] || PALETTES.mode;
    return arr[m] || arr[0];
  }

  let toastTimer = null;
  function showToast(msg, ms = 3000) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // --- Leaflet Map Init ---
  const map = L.map('map', {
    zoomControl: false,
    preferCanvas: true,
    worldCopyJump: false,
    // Fractional zoom lets the camera glide; no CSS zoom animation, so map and routes never drift apart
    zoomSnap: 0,
    zoomAnimation: false,
    minZoom: 2,
    maxZoom: 18,
    attributionControl: true
  }).setView([46.5, 4.5], 5);

  L.control.zoom({ position: 'bottomleft' }).addTo(map);

  let currentTileLayer = null;
  let basemapRequest = 0;
  let basemapReady = Promise.resolve();

  function glMap() {
    return currentTileLayer && currentTileLayer.getMaplibreMap ? currentTileLayer.getMaplibreMap() : null;
  }

  // Resolves once the visible map has finished drawing (or after a timeout, so nothing can hang)
  async function waitForMap(timeoutMs = 8000) {
    const timeout = new Promise(resolve => setTimeout(resolve, timeoutMs));
    await Promise.race([basemapReady, timeout]);
    const gl = glMap();
    let drawn = Promise.resolve();
    if (gl) {
      if (!(gl.loaded() && gl.areTilesLoaded())) drawn = new Promise(resolve => gl.once('idle', resolve));
    } else if (currentTileLayer && currentTileLayer.isLoading && currentTileLayer.isLoading()) {
      drawn = new Promise(resolve => currentTileLayer.once('load', resolve));
    }
    await Promise.race([drawn, timeout]);
  }

  // Start playback only when there is a map under the route
  function playWhenMapReady() {
    updatePlayUI(false);
    const token = state.holdToken;
    showToast('Loading map\u2026', 8000);
    waitForMap().then(() => {
      if (token !== state.holdToken) return; // the user did something else meanwhile
      $('toast').hidden = true;
      updatePlayUI(true);
    });
  }
  const OFM_STYLES = { dark: 'dark', voyager: 'liberty', light: 'positron' };
  const OFM_ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

  function getCartoUrl(style, key) {
    const mapStyle = style === 'voyager' ? 'voyager' : style === 'light' ? 'light_all' : 'dark_all';
    return `https://{s}.basemaps.cartocdn.com/rastertiles/${mapStyle}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(key)}`;
  }

  function removeBasemapLayer() {
    if (currentTileLayer) map.removeLayer(currentTileLayer);
    currentTileLayer = null;
  }

  function applyBasemap(style, key) {
    state.basemap = style;
    state.cartoKey = (key || '').trim();
    state.tileErrors = 0;
    const request = ++basemapRequest;

    removeBasemapLayer();
    basemapReady = Promise.resolve();
    state.usingOsmFallback = false;
    document.body.classList.remove('osm-dark');
    document.body.classList.toggle('theme-light', style === 'light');
    $('map').style.background = style === 'light' ? '#eef2f6' : style === 'voyager' ? '#d4e2ea' : '#070b12';

    if (state.cartoKey) {
      // Use Carto raster basemaps when a key is provided
      const layer = L.tileLayer(getCartoUrl(style, state.cartoKey), {
        subdomains: 'abcd',
        maxZoom: 19,
        crossOrigin: 'anonymous',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
      });
      layer.on('tileload', () => {
        $('tileStatus').textContent = `Connected to Carto (${style === 'dark' ? 'Dark Matter' : style === 'light' ? 'Positron' : 'Voyager'}).`;
      });
      layer.on('tileerror', () => {
        state.tileErrors++;
        if (state.tileErrors === 6 && request === basemapRequest) {
          state.cartoKey = '';
          removeBasemapLayer();
          loadEnglishBasemap(style, request);
        }
      });
      currentTileLayer = layer.addTo(map);
    } else {
      basemapReady = loadEnglishBasemap(style, request);
    }
    renderFrame();
  }

  // Free vector map (no key) with every place label switched to English
  async function loadEnglishBasemap(style, request) {
    $('tileStatus').textContent = 'Loading English map\u2026';
    try {
      if (!window.maplibregl || !L.maplibreGL) throw new Error('MapLibre unavailable');
      const res = await fetch(`https://tiles.openfreemap.org/styles/${OFM_STYLES[style]}`);
      if (!res.ok) throw new Error(`Style request failed (${res.status})`);
      const glStyle = await res.json();
      if (request !== basemapRequest) return;

      for (const layer of glStyle.layers) {
        const field = layer.layout && layer.layout['text-field'];
        // Leave road-number shields alone; only rewrite name labels
        if (field && JSON.stringify(field).includes('name')) {
          layer.layout['text-field'] = ['coalesce', ['get', 'name_en'], ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']];
        }
      }

      currentTileLayer = L.maplibreGL({
        style: glStyle,
        attribution: OFM_ATTRIBUTION,
        // Needed so video export can copy the map pixels
        canvasContextAttributes: { preserveDrawingBuffer: true }
      }).addTo(map);
      $('tileStatus').textContent = 'Using free OpenFreeMap tiles with English labels.';
    } catch (err) {
      if (request !== basemapRequest) return;
      console.warn('English basemap unavailable:', err);
      removeBasemapLayer();
      switchToOsmTiles(style, 'English map unavailable, so showing OpenStreetMap tiles (local-language labels).');
    }
    renderFrame();
  }

  function switchToOsmTiles(style, statusText) {
    state.usingOsmFallback = true;
    document.body.classList.toggle('osm-dark', style === 'dark');
    currentTileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      crossOrigin: 'anonymous',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    $('tileStatus').textContent = statusText;
  }

  // --- Load a Parsed Dataset into the App ---
  function loadDataset(payload, { isWelcomePreview = false, labelPrefix = '' } = {}) {
    DATA = payload;
    TZ_SEC = (DATA.meta.tzOffsetMinutes || 0) * 60;
    homePlace = DATA.meta.home || { lat: DATA.trips[0].p[1], lng: DATA.trips[0].p[2] };

    state.onWelcome = isWelcomePreview;
    state.isDemoBg = isWelcomePreview;
    document.body.classList.toggle('mode-welcome', isWelcomePreview);

    // Populate dynamic years & months
    state.availableYears = [...new Set(DATA.trips.map(t => localYear(t.t0)))].sort().reverse();
    rebuildTimeframeControls();

    // Default to latest full year if >=2 years exist, otherwise All Data (or the single year)
    const defaultRange = state.availableYears.length >= 1 ? state.availableYears[0] : 'all';
    const yearTripsCount = DATA.trips.filter(t => localYear(t.t0) === defaultRange).length;
    const chosen = (state.availableYears.length > 1 && yearTripsCount < 10) ? 'all' : defaultRange;

    renderLegend();
    buildRange(chosen, true, labelPrefix);
  }

  function rebuildTimeframeControls() {
    const group = $('yearButtonsGroup');
    const monthSelect = $('monthSelect');
    // Remove old dynamic buttons
    group.querySelectorAll('.seg-btn').forEach(el => el.remove());

    // Add up to 2 most recent years + All Data
    const yearsToShow = state.availableYears.slice(0, 2);
    for (const yr of yearsToShow) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.dataset.range = yr;
      btn.textContent = yr;
      btn.addEventListener('click', () => buildRange(yr, true));
      group.insertBefore(btn, monthSelect);
    }

    if (state.availableYears.length > 1) {
      const allBtn = document.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'seg-btn';
      allBtn.dataset.range = 'all';
      allBtn.textContent = 'All';
      allBtn.addEventListener('click', () => buildRange('all', true));
      group.insertBefore(allBtn, monthSelect);
    }

    // Populate month dropdown
    monthSelect.innerHTML = '<option value="">Month…</option>';
    const months = [...new Set(DATA.trips.map(t => localYM(t.t0)))].sort();
    for (const ym of months) {
      const [y, m] = ym.split('-').map(Number);
      const opt = document.createElement('option');
      opt.value = ym;
      opt.textContent = `${MONTH_NAMES[m - 1]} ${y}`;
      monthSelect.appendChild(opt);
    }
  }

  function renderLegend() {
    if (!DATA) return;
    const usedModes = [...new Set(state.activeTrips.length ? state.activeTrips.map(t => t.m) : DATA.trips.map(t => t.m))].sort((a, b) => a - b);
    $('modeLegend').innerHTML = usedModes.map(i => `
      <span class="legend-item">
        <span class="legend-swatch" style="background:${modeColor(i)}"></span>
        <span>${MODE_META[i].label}</span>
      </span>
    `).join('');
  }

  // --- Smart Pacing (strictly monotonic) ---
  function buildPaceKnots(trips, minT, maxT) {
    const knots = [];
    let cursor = minT;
    let totalWeight = 0;
    const segments = [];

    for (const tr of trips) {
      if (tr.t0 > cursor) {
        const gapSec = tr.t0 - cursor;
        const w = Math.min(28, 0.35 + Math.log10(1 + gapSec / 3600) * 3.8);
        segments.push({ t0: cursor, t1: tr.t0, w });
        totalWeight += w;
      }
      const st = Math.max(cursor, tr.t0);
      const en = Math.max(st + 1, tr.t1);
      const km = Math.max(0.2, tr.d / 1000);
      const w = 1.6 + Math.pow(km, 0.58) * 1.45;
      segments.push({ t0: st, t1: en, w });
      totalWeight += w;
      cursor = en;
    }

    if (cursor < maxT) {
      const w = Math.min(18, 0.35 + Math.log10(1 + (maxT - cursor) / 3600) * 3.0);
      segments.push({ t0: cursor, t1: maxT, w });
      totalWeight += w;
    }

    let acc = 0;
    knots.push({ p: 0, t: minT });
    for (const seg of segments) {
      acc += seg.w;
      knots.push({ p: totalWeight > 0 ? acc / totalWeight : 1, t: seg.t1 });
    }
    return knots;
  }

  function progressToTime(p) {
    const clamped = Math.max(0, Math.min(1, p));
    if (!state.smartPace || state.paceKnots.length < 2) {
      return state.minT + clamped * (state.maxT - state.minT);
    }
    const knots = state.paceKnots;
    let lo = 0, hi = knots.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (knots[mid].p <= clamped) lo = mid;
      else hi = mid;
    }
    const a = knots[lo], b = knots[hi];
    const span = b.p - a.p;
    return a.t + (span > 0 ? (clamped - a.p) / span : 0) * (b.t - a.t);
  }

  function timeToProgress(t) {
    const clamped = Math.max(state.minT, Math.min(state.maxT, t));
    if (!state.smartPace || state.paceKnots.length < 2) {
      return (clamped - state.minT) / Math.max(1, state.maxT - state.minT);
    }
    const knots = state.paceKnots;
    let lo = 0, hi = knots.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (knots[mid].t <= clamped) lo = mid;
      else hi = mid;
    }
    const a = knots[lo], b = knots[hi];
    const span = b.t - a.t;
    return a.p + (span > 0 ? (clamped - a.t) / span : 0) * (b.p - a.p);
  }

  // --- Range Selection ---
  function buildRange(rangeKey, autoStart = false, labelPrefix = '') {
    if (!DATA) return;
    stopCamera();
    state.rangeKey = rangeKey;
    state.ripples = [];
    state.seenPlaces.clear();
    state.lastCalloutTripIdx = -1;

    let trips, visits, memories, daily, label;
    if (rangeKey === 'all') {
      trips = DATA.trips;
      visits = DATA.visits;
      memories = DATA.memories;
      daily = DATA.daily;
      const y0 = localYear(trips[0].t0), y1 = localYear(trips[trips.length - 1].t1);
      label = y0 === y1 ? `${y0} TIMELINE` : `${y0} – ${y1} TIMELINE`;
    } else if (/^\d{4}$/.test(rangeKey)) {
      trips = DATA.trips.filter(t => localYear(t.t0) === rangeKey);
      visits = DATA.visits.filter(v => localYear(v[0]) === rangeKey);
      memories = DATA.memories.filter(m => localYear(m.t0) === rangeKey);
      daily = DATA.daily.filter(d => d[0].startsWith(rangeKey));
      label = `${rangeKey} FULL YEAR REPLAY`;
    } else {
      trips = DATA.trips.filter(t => localYM(t.t0) === rangeKey);
      visits = DATA.visits.filter(v => localYM(v[0]) === rangeKey);
      memories = DATA.memories.filter(m => localYM(m.t0) === rangeKey);
      daily = DATA.daily.filter(d => d[0].startsWith(rangeKey));
      const [y, m] = rangeKey.split('-').map(Number);
      label = `${MONTH_FULL[m - 1].toUpperCase()} ${y}`;
    }

    if (!trips.length) trips = DATA.trips;
    if (labelPrefix) label = `${labelPrefix} · ${label}`;

    state.activeTrips = trips;
    state.activeVisits = visits;
    state.activeMemories = memories;
    state.activeDaily = daily;
    state.minT = trips[0].t0;
    state.maxT = trips[trips.length - 1].t1;

    let cum = 0;
    state.tripCumDist = trips.map(tr => (cum += tr.d));
    state.totalKm = cum / 1000;

    const placeCounts = new Map();
    for (const v of visits) {
      const idx = v[2];
      const rec = placeCounts.get(idx) || { idx, count: 0, mins: 0 };
      rec.count++;
      rec.mins += Math.max(0, Math.round((v[1] - v[0]) / 60));
      placeCounts.set(idx, rec);
    }
    state.activePlaces = [...placeCounts.values()]
      .sort((a, b) => b.count - a.count)
      .map(rec => {
        const p = DATA.places[rec.idx];
        return { idx: rec.idx, lat: p[0], lng: p[1], type: p[2], city: p[5], count: rec.count, mins: rec.mins };
      });

    state.paceKnots = buildPaceKnots(trips, state.minT, state.maxT);

    $('hudScopeLabel').textContent = label;
    $('drawerEyebrow').textContent = label;
    $('hudTotalGoal').textContent = `of ${formatNum(state.totalKm)} km`;

    document.querySelectorAll('#yearButtonsGroup .seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.range === rangeKey);
    });
    const isMonth = /^\d{4}-\d{2}$/.test(rangeKey);
    $('monthSelect').classList.toggle('active', isMonth);
    $('monthSelect').value = isMonth ? rangeKey : '';

    renderLegend();
    fitActiveBounds(false);
    buildTicks();
    drawSparkline();
    renderInsights();

    state.progress = 0;
    state.currentT = state.minT;
    updateHUD(state.currentT, true);
    renderFrame();
    if (autoStart && !state.onWelcome) playWhenMapReady();
    else updatePlayUI(autoStart);
  }

  // Space covered by the panels, so routes are framed in the part you can actually see
  function viewPadding() {
    // In a video only the stats box (top left) and the credit line cover the map
    if (exportLayout) {
      return exportLayout.height > exportLayout.width
        ? { left: 40, top: 180, right: 40, bottom: 60 }
        : { left: 320, top: 50, right: 50, bottom: 60 };
    }
    const w = window.innerWidth, h = window.innerHeight;
    if (w <= 700 || h <= 500) {
      const hud = $('hudPanel').getBoundingClientRect();
      const dock = $('playbackDock').getBoundingClientRect();
      return h > w
        ? { left: 24, top: hud.bottom + 16, right: 24, bottom: h - dock.top + 16 }
        : { left: hud.right + 16, top: 60, right: 24, bottom: h - dock.top + 12 };
    }
    return { left: w > 900 ? 330 : 30, top: 75, right: state.drawerOpen && w > 900 ? 380 : 40, bottom: 110 };
  }

  function fitActiveBounds(animate = false) {
    const trips = state.activeTrips;
    if (!trips.length) return;
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    for (const tr of trips) {
      for (let i = 0; i < tr.p.length; i += 3) {
        const la = tr.p[i + 1], ln = tr.p[i + 2];
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        if (ln < minLng) minLng = ln;
        if (ln > maxLng) maxLng = ln;
      }
    }
    const pad = viewPadding();
    const opts = state.onWelcome
      ? { paddingTopLeft: [40, 40], paddingBottomRight: [40, 40] }
      : { paddingTopLeft: [pad.left, pad.top], paddingBottomRight: [pad.right, pad.bottom] };
    if (animate) map.flyToBounds([[minLat, minLng], [maxLat, maxLng]], { ...opts, duration: 0.7 });
    else map.fitBounds([[minLat, minLng], [maxLat, maxLng]], { ...opts, animate: false });
  }

  // --- Scrubber Ticks & Sparkline ---
  function buildTicks() {
    const el = $('scrubberTicks');
    if (/^\d{4}$/.test(state.rangeKey)) {
      el.innerHTML = MONTH_NAMES.map(m => `<span>${m}</span>`).join('');
    } else if (/^\d{4}-\d{2}$/.test(state.rangeKey)) {
      const days = new Date(Number(state.rangeKey.slice(0, 4)), Number(state.rangeKey.slice(5, 7)), 0).getDate();
      el.innerHTML = [1, 7, 14, 21, days].map(d => `<span>Day ${d}</span>`).join('');
    } else {
      const labels = [0, 0.25, 0.5, 0.75, 1].map(f => {
        const d = toLocalDate(state.minT + f * (state.maxT - state.minT));
        return `${MONTH_NAMES[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(2)}`;
      });
      el.innerHTML = labels.map(l => `<span>${l}</span>`).join('');
    }
  }

  function resizeSparkline() {
    const rect = $('scrubberWrap').getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    sparkCanvas.width = Math.max(1, Math.round(rect.width * dpr));
    sparkCanvas.height = Math.max(1, Math.round(26 * dpr));
    sparkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawSparkline() {
    if (state.onWelcome || !state.activeTrips.length) return;
    resizeSparkline();
    const rect = $('scrubberWrap').getBoundingClientRect();
    const w = rect.width;
    const h = 26;
    if (w <= 0) return;
    sparkCtx.clearRect(0, 0, w, h);

    const bins = Math.max(60, Math.min(180, Math.round(w / 4)));
    const vals = new Float32Array(bins);
    for (const tr of state.activeTrips) {
      const p = timeToProgress(tr.t0);
      const bi = Math.max(0, Math.min(bins - 1, Math.floor(p * bins)));
      vals[bi] += tr.d / 1000;
    }

    let maxV = 1;
    for (let i = 0; i < bins; i++) {
      vals[i] = Math.sqrt(vals[i]);
      if (vals[i] > maxV) maxV = vals[i];
    }

    const barW = Math.max(1.5, w / bins - 1);
    for (let i = 0; i < bins; i++) {
      if (vals[i] <= 0) continue;
      const bh = Math.max(2, (vals[i] / maxV) * (h - 2));
      const x = (i / bins) * w;
      sparkCtx.fillStyle = i / bins <= state.progress
        ? 'rgba(56, 189, 248, 0.78)'
        : 'rgba(148, 163, 184, 0.28)';
      sparkCtx.fillRect(x, h - bh, barW, bh);
    }
  }

  // --- Insights Drawer ---
  function renderInsights() {
    const trips = state.activeTrips;
    const totalMeters = trips.reduce((s, t) => s + t.d, 0);
    const totalKm = totalMeters / 1000;
    const totalHours = trips.reduce((s, t) => s + (t.t1 - t.t0), 0) / 3600;
    const avgTripKm = trips.length ? totalKm / trips.length : 0;
    const longest = trips.reduce((best, t) => (t.d > (best?.d || 0) ? t : best), null);
    const activeDaysCount = new Set(trips.map(t => localDay(t.t0))).size;

    $('kpiGrid').innerHTML = `
      <div class="kpi-card"><div class="kpi-val">${formatNum(totalKm, 0)} km</div><div class="kpi-lbl">Total Distance</div></div>
      <div class="kpi-card"><div class="kpi-val">${formatInt(trips.length)}</div><div class="kpi-lbl">Trips Logged</div></div>
      <div class="kpi-card"><div class="kpi-val">${formatNum(totalHours, 0)} hrs</div><div class="kpi-lbl">Time Moving</div></div>
      <div class="kpi-card"><div class="kpi-val">${formatNum(avgTripKm, 1)} km</div><div class="kpi-lbl">Avg Trip</div></div>
      <div class="kpi-card"><div class="kpi-val">${formatInt(state.activePlaces.length)}</div><div class="kpi-lbl">Unique Places</div></div>
      <div class="kpi-card"><div class="kpi-val">${formatInt(activeDaysCount)}</div><div class="kpi-lbl">Active Days</div></div>
    `;

    // Monthly distance chart
    const chartYear = /^\d{4}/.test(state.rangeKey) ? state.rangeKey.slice(0, 4) : null;
    const chartSource = chartYear ? DATA.trips.filter(t => localYear(t.t0) === chartYear) : DATA.trips;
    const monthTotals = new Map();
    for (const tr of chartSource) {
      const ym = localYM(tr.t0);
      monthTotals.set(ym, (monthTotals.get(ym) || 0) + tr.d / 1000);
    }
    const entries = [...monthTotals.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-12);
    const maxM = Math.max(1, ...entries.map(e => e[1]));
    $('monthlyChart').innerHTML = entries.map(([ym, km]) => {
      const mIdx = Number(ym.slice(5, 7)) - 1;
      const pct = Math.max(4, (km / maxM) * 100);
      return `
        <button class="month-col ${state.rangeKey === ym ? 'active' : ''}" data-month="${ym}" type="button" title="${MONTH_FULL[mIdx]} ${ym.slice(0, 4)}: ${formatNum(km, 0)} km">
          <div class="month-bar-wrap"><div class="month-bar" style="height:${pct}%"></div></div>
          <span class="month-lbl">${MONTH_NAMES[mIdx]}</span>
        </button>
      `;
    }).join('');
    $('monthlyChart').querySelectorAll('.month-col').forEach(btn => {
      btn.addEventListener('click', () => {
        const ym = btn.dataset.month;
        buildRange(state.rangeKey === ym ? (chartYear || 'all') : ym, true);
      });
    });

    // Mode breakdown
    const modeSums = MODE_META.map(() => ({ d: 0, c: 0 }));
    for (const tr of trips) { modeSums[tr.m].d += tr.d; modeSums[tr.m].c += 1; }
    const rankedModes = modeSums.map((s, i) => ({ ...s, i, meta: MODE_META[i] })).filter(x => x.c > 0).sort((a, b) => b.d - a.d);
    $('modeBars').innerHTML = rankedModes.map(x => {
      const km = x.d / 1000;
      const pct = totalMeters > 0 ? (x.d / totalMeters) * 100 : 0;
      return `
        <div class="mode-row">
          <div class="mode-row-top">
            <span class="mode-row-name"><span class="mode-dot" style="background:${modeColor(x.i)}"></span>${x.meta.label}<span style="color:var(--text-dim);font-size:11px">(${x.c})</span></span>
            <span class="mode-row-val">${formatNum(km, 0)} km · ${pct.toFixed(1)}%</span>
          </div>
          <div class="mode-track"><div class="mode-fill" style="width:${Math.max(1.2, pct)}%;background:${modeColor(x.i)}"></div></div>
        </div>
      `;
    }).join('');

    // Dynamic perspective comparison tailored to user's region
    const inSouthAsia = homePlace.lat > 20 && homePlace.lat < 38 && homePlace.lng > 60 && homePlace.lng < 78;
    const compLabel = inSouthAsia ? 'Lahore ↔ Karachi drives' : 'London ↔ Rome drives';
    const compKm = inSouthAsia ? 1210 : 1435;
    const earthPct = (totalKm / EARTH_CIRC_KM) * 100;
    const busiestDay = state.activeDaily.reduce((b, d) => (d[1] > (b?.[1] || 0) ? d : b), null);
    const busiestMonth = entries.reduce((b, e) => (e[1] > (b?.[1] || 0) ? e : b), null);
    const bmLabel = busiestMonth ? `${MONTH_NAMES[Number(busiestMonth[0].slice(5, 7)) - 1]} (${formatNum(busiestMonth[1], 0)} km)` : '—';

    $('factsList').innerHTML = `
      <div class="fact-item"><span>Around the Earth</span><span class="fact-val">${earthPct.toFixed(1)}%</span></div>
      <div class="fact-item"><span>${compLabel}</span><span class="fact-val">${(totalKm / compKm).toFixed(1)}×</span></div>
      <div class="fact-item"><span>Longest single leg</span><span class="fact-val">${longest ? formatNum(longest.d / 1000, 1) + ' km' : '—'}</span></div>
      <div class="fact-item"><span>Busiest day</span><span class="fact-val">${busiestDay ? busiestDay[0].slice(5) + ' · ' + formatNum(busiestDay[1] / 1000, 0) + ' km' : '—'}</span></div>
      <div class="fact-item"><span>Peak month</span><span class="fact-val">${bmLabel}</span></div>
    `;

    // Memories / major road trips
    const memSorted = [...state.activeMemories].sort((a, b) => b.totalKm - a.totalKm).slice(0, 10);
    $('memoryList').innerHTML = memSorted.length
      ? memSorted.map(m => `
          <button class="list-card" data-t0="${m.t0}" data-t1="${m.t1}" type="button">
            <div class="list-card-main">
              <span class="list-card-title">${escapeHtml(memoryHeadline(m))}</span>
              <span class="list-card-sub">${formatDateShort(m.t0)} · ${m.kmFromOrigin} km from origin</span>
            </div>
            <span class="list-card-badge">${formatNum(m.totalKm, 0)} km</span>
          </button>
        `).join('')
      : '<div style="font-size:12px;color:var(--text-dim)">No multi-city highlight trips in this window.</div>';

    $('memoryList').querySelectorAll('.list-card').forEach(btn => {
      btn.addEventListener('click', () => jumpToMemory(Number(btn.dataset.t0), Number(btn.dataset.t1)));
    });

    // Top visited places
    const cityAgg = new Map();
    for (const p of state.activePlaces) {
      const name = p.type === 1 ? 'Home' : p.type === 2 ? 'Work' : (p.city || 'Frequent Stop');
      const key = p.type === 1 ? '__home' : p.type === 2 ? '__work' : name;
      const cur = cityAgg.get(key) || { name, count: 0, mins: 0, lat: p.lat, lng: p.lng };
      cur.count += p.count;
      cur.mins += p.mins;
      cityAgg.set(key, cur);
    }
    const topPlaces = [...cityAgg.values()].sort((a, b) => b.count - a.count).slice(0, 8);
    $('placesList').innerHTML = topPlaces.map(p => {
      const hrs = Math.round(p.mins / 60);
      return `
        <button class="list-card" data-lat="${p.lat}" data-lng="${p.lng}" type="button">
          <div class="list-card-main">
            <span class="list-card-title">${escapeHtml(p.name)}</span>
            <span class="list-card-sub">${hrs > 0 ? formatInt(hrs) + ' hrs total' : p.mins + ' min total'}</span>
          </div>
          <span class="list-card-badge">${p.count} visits</span>
        </button>
      `;
    }).join('');
    $('placesList').querySelectorAll('.list-card').forEach(btn => {
      btn.addEventListener('click', () => map.flyTo([Number(btn.dataset.lat), Number(btn.dataset.lng)], 12, { duration: 1.0 }));
    });
  }

  function memoryHeadline(mem) {
    const windowTrips = state.activeTrips.filter(tr => tr.t0 >= mem.t0 - 3600 && tr.t1 <= mem.t1 + 3600);
    let bestCity = '', bestDist = -1;
    for (const tr of windowTrips) {
      if (tr.p.length >= 3 && tr.tc) {
        const dist = Parser.haversineKm(homePlace.lat, homePlace.lng, tr.p[tr.p.length - 2], tr.p[tr.p.length - 1]);
        if (dist > bestDist) { bestDist = dist; bestCity = tr.tc; }
      }
    }
    return bestCity ? `${bestCity} Trip` : mem.label;
  }

  function jumpToMemory(t0, t1) {
    const windowTrips = state.activeTrips.filter(tr => tr.t0 >= t0 - 3600 && tr.t1 <= t1 + 3600);
    if (windowTrips.length) {
      let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
      for (const tr of windowTrips) {
        for (let i = 0; i < tr.p.length; i += 3) {
          const la = tr.p[i + 1], ln = tr.p[i + 2];
          if (la < minLat) minLat = la;
          if (la > maxLat) maxLat = la;
          if (ln < minLng) minLng = ln;
          if (ln > maxLng) maxLng = ln;
        }
      }
      map.flyToBounds([[minLat, minLng], [maxLat, maxLng]], {
        paddingTopLeft: [window.innerWidth > 900 ? 330 : 30, 80],
        paddingBottomRight: [state.drawerOpen && window.innerWidth > 900 ? 375 : 40, 110],
        duration: 1.0
      });
    }
    state.progress = timeToProgress(t0);
    state.currentT = t0;
    state.lastCalloutTripIdx = -1;
    updatePlayUI(true);
    updateHUD(t0, true);
    renderFrame();
  }

  // --- Interpolation ---
  function interpolateTrip(tr, t) {
    const p = tr.p;
    const rel = Math.max(0, Math.min(tr.t1 - tr.t0, t - tr.t0));
    const n = p.length / 3;
    if (n === 1 || rel <= p[0]) return { lat: p[1], lng: p[2], idx: 0 };
    if (rel >= p[(n - 1) * 3]) return { lat: p[(n - 1) * 3 + 1], lng: p[(n - 1) * 3 + 2], idx: n - 1 };

    let lo = 0, hi = n - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid * 3] <= rel) lo = mid;
      else hi = mid;
    }
    const tA = p[lo * 3], tB = p[hi * 3];
    const f = tB > tA ? (rel - tA) / (tB - tA) : 0;
    return {
      lat: p[lo * 3 + 1] + (p[hi * 3 + 1] - p[lo * 3 + 1]) * f,
      lng: p[lo * 3 + 2] + (p[hi * 3 + 2] - p[lo * 3 + 2]) * f,
      idx: lo
    };
  }

  function triggerTripCallout(tripIdx, tr) {
    if (state.onWelcome || !state.showCallouts || tripIdx === state.lastCalloutTripIdx) return;
    const km = tr.d / 1000;
    if (km < 35) return;
    state.lastCalloutTripIdx = tripIdx;

    const c = modeColor(tr.m);
    const fromTxt = tr.fc || 'Origin';
    const toTxt = tr.tc || 'Destination';
    const label = fromTxt === toTxt ? `Around ${fromTxt}` : `${fromTxt} → ${toTxt}`;

    $('calloutDot').style.background = c;
    $('calloutDot').style.color = c;
    $('calloutText').textContent = `${MODE_META[tr.m].label} · ${label}`;
    $('calloutDist').textContent = `${formatNum(km, 1)} km`;

    const el = $('tripCallout');
    el.classList.add('visible');
    clearTimeout(state.calloutHideTimer);
    state.calloutHideTimer = setTimeout(() => el.classList.remove('visible'), 3600);
  }

  // --- HUD Update ---
  function updateHUD(t, forceAll = false) {
    $('hudDate').textContent = formatDateShort(t);
    $('hudSubdate').textContent = formatSubDate(t);

    let distMeters = 0, tripCount = 0, activeTrip = null, activeTripIdx = -1, lastPos = null, lastCity = '';
    const trips = state.activeTrips;
    const activeDaySet = new Set();

    for (let i = 0; i < trips.length; i++) {
      const tr = trips[i];
      if (tr.t0 > t) break;
      activeDaySet.add(localDay(tr.t0));
      if (tr.t1 <= t) {
        distMeters = state.tripCumDist[i];
        tripCount = i + 1;
        lastCity = tr.tc || lastCity;
        const n = tr.p.length;
        lastPos = { lat: tr.p[n - 2], lng: tr.p[n - 1], mode: tr.m, tripIdx: i, moving: false };
      } else {
        const frac = Math.max(0, Math.min(1, (t - tr.t0) / Math.max(1, tr.t1 - tr.t0)));
        distMeters += tr.d * frac;
        tripCount = i + 1;
        activeTrip = tr;
        activeTripIdx = i;
        const pos = interpolateTrip(tr, t);
        lastPos = { lat: pos.lat, lng: pos.lng, mode: tr.m, tripIdx: i, moving: true };
        lastCity = frac < 0.5 ? (tr.fc || lastCity) : (tr.tc || lastCity);
        break;
      }
    }
    state.currentHead = lastPos;

    const visitedNow = new Set();
    for (const v of state.activeVisits) {
      if (v[0] > t) break;
      visitedNow.add(v[2]);
      if (!forceAll && !state.seenPlaces.has(v[2]) && state.playing) {
        const p = DATA.places[v[2]];
        state.ripples.push({
          lat: p[0], lng: p[1], born: animNow(),
          color: p[2] === 1 ? '#38bdf8' : p[2] === 2 ? '#fbbf24' : '#c084fc',
          big: p[2] !== 0 || visitedNow.size < 40
        });
        if (state.ripples.length > 35) state.ripples.shift();
      }
      state.seenPlaces.add(v[2]);
    }

    const km = distMeters / 1000;
    $('hudDistance').textContent = formatNum(km, 1);
    const pct = state.totalKm > 0 ? Math.min(100, (km / state.totalKm) * 100) : 0;
    $('hudProgressFill').style.width = `${pct.toFixed(2)}%`;
    $('hudEarthPct').textContent = `${((km / EARTH_CIRC_KM) * 100).toFixed(1)}% of Earth`;
    $('hudTrips').textContent = formatInt(tripCount);
    $('hudPlaces').textContent = formatInt(visitedNow.size);
    $('hudDays').textContent = formatInt(activeDaySet.size);

    if (activeTrip) {
      const c = modeColor(activeTrip.m);
      $('hudModeDot').style.background = c;
      $('hudModeDot').style.boxShadow = `0 0 8px ${c}`;
      $('hudModeName').textContent = MODE_META[activeTrip.m].label;
      $('hudCurrentCity').textContent = activeTrip.tc ? `→ ${activeTrip.tc}` : lastCity;
      $('liveDot').style.background = c;
      $('liveDot').style.boxShadow = `0 0 10px ${c}`;
      if (state.playing) triggerTripCallout(activeTripIdx, activeTrip);
    } else if (tripCount > 0) {
      $('hudModeDot').style.background = '#64748b';
      $('hudModeDot').style.boxShadow = 'none';
      $('hudModeName').textContent = state.progress >= 0.999 ? 'Replay complete' : 'Stationary';
      $('hudCurrentCity').textContent = lastCity;
      $('liveDot').style.background = '#38bdf8';
    } else {
      $('hudModeDot').style.background = '#64748b';
      $('hudModeDot').style.boxShadow = 'none';
      $('hudModeName').textContent = 'Ready to play';
      $('hudCurrentCity').textContent = '';
    }

    const pctStr = `${(state.progress * 100).toFixed(3)}%`;
    $('scrubberProgress').style.width = pctStr;
    $('scrubberHandle').style.left = pctStr;
    $('scrubberInput').value = Math.round(state.progress * 10000);
  }

  // --- Canvas Scene ---
  let canvasW = 0, canvasH = 0, canvasDpr = 1;
  let exportLayout = null; // fixed video size while exporting, independent of the window
  function resizeCanvas() {
    const rect = map.getContainer().getBoundingClientRect();
    canvasDpr = exportLayout ? exportLayout.scale : Math.min(window.devicePixelRatio || 1, 2);
    canvasW = exportLayout ? exportLayout.width : Math.round(rect.width);
    canvasH = exportLayout ? exportLayout.height : Math.round(rect.height);
    canvas.width = Math.round(canvasW * canvasDpr);
    canvas.height = Math.round(canvasH * canvasDpr);
    ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
  }

  function animNow() { return state.exporting ? state.exportClock : performance.now(); }
  function project(lat, lng) { return map.latLngToContainerPoint([lat, lng]); }

  // Finished trips are painted once into their own image, then copied each frame
  const layerCanvas = document.createElement('canvas');
  const layerCtx = layerCanvas.getContext('2d');
  let layer = { trips: null, paths: null, count: 0, painted: -1, view: '', style: '', at: 0, anchor: null, zoom: 0 };
  let finished = { trips: null, count: 0 };

  function finishedCount(trips, t) {
    let n = finished.trips === trips ? finished.count : 0;
    while (n > 0 && trips[n - 1].t1 > t) n--;
    while (n < trips.length && trips[n].t1 <= t) n++;
    finished = { trips, count: n };
    return n;
  }

  function drawFinished(targetCtx, count, trips, width, height, nowMs, isLight, projectFn) {
    const c = map.getCenter();
    const view = `${map.getZoom()}|${c.lat}|${c.lng}|${width}x${height}`;
    const style = `${state.palette}|${state.showGlow}|${isLight}`;
    const stale = layer.trips !== trips || layer.style !== style || count < layer.count;
    const moved = layer.view !== view;
    // Live playback may stretch the old image for a moment during a camera move; exports never do
    const stretch = !stale && moved && state.cam && !state.exporting && nowMs - layer.at < 180;

    if (!stretch) {
      if (stale || moved) {
        layer = { trips, paths: MODE_META.map(() => new Path2D()), count: 0, painted: -1, view, style, at: 0,
          anchor: map.containerPointToLatLng([0, 0]), zoom: map.getZoom() };
      }
      // New finished trips can wait a moment: the recent-trip highlight already shows them
      if (layer.painted < 0 || (layer.painted !== count && (state.exporting || !state.playing || nowMs - layer.at > 700))) {
        while (layer.count < count) {
          const tr = trips[layer.count++];
          if (tr.p.length >= 6) addTrip(layer.paths[tr.m], tr.p, tr.p.length / 3 - 1, null, projectFn);
        }
        layerCanvas.width = Math.max(1, Math.round(width * canvasDpr));
        layerCanvas.height = Math.max(1, Math.round(height * canvasDpr));
        layerCtx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
        layerCtx.lineCap = 'round';
        layerCtx.lineJoin = 'round';
        layerCtx.globalCompositeOperation = isLight ? 'source-over' : 'lighter';
        strokeTrails(layerCtx, layer.paths, isLight);
        layer.painted = count;
        layer.at = nowMs;
      }
      targetCtx.drawImage(layerCanvas, 0, 0, width, height);
    } else {
      const origin = projectFn(layer.anchor.lat, layer.anchor.lng);
      const scale = Math.pow(2, map.getZoom() - layer.zoom);
      targetCtx.drawImage(layerCanvas, origin.x, origin.y, width * scale, height * scale);
    }
  }

  function addTrip(path, p, maxIdx, headPt, projectFn) {
    let last = projectFn(p[1], p[2]);
    path.moveTo(last.x, last.y);
    for (let k = 1; k <= maxIdx; k++) {
      const pt = projectFn(p[k * 3 + 1], p[k * 3 + 2]);
      if (k < maxIdx && Math.abs(pt.x - last.x) + Math.abs(pt.y - last.y) < 2) continue;
      path.lineTo(pt.x, pt.y);
      last = pt;
    }
    if (headPt) path.lineTo(headPt.x, headPt.y);
  }

  function strokeTrails(c, paths, isLight) {
    if (state.showGlow && !isLight) {
      for (let m = 0; m < MODE_META.length; m++) {
        c.strokeStyle = modeColor(m);
        c.globalAlpha = m === 1 ? 0.14 : 0.2;
        c.lineWidth = (m === 2 || m === 3 || m === 6) ? 6.5 : 5;
        c.stroke(paths[m]);
      }
    }
    for (let m = 0; m < MODE_META.length; m++) {
      c.strokeStyle = modeColor(m);
      c.globalAlpha = isLight ? 0.58 : (m === 1 ? 0.44 : 0.58);
      c.lineWidth = isLight ? 2.1 : 1.8;
      c.stroke(paths[m]);
    }
  }

  function renderFrame() {
    if (!DATA) { ctx.clearRect(0, 0, canvasW, canvasH); return; }
    drawScene(ctx, canvasW, canvasH, animNow(), project);
  }

  function drawScene(targetCtx, width, height, nowMs, projectFn) {
    targetCtx.clearRect(0, 0, width, height);
    const t = state.currentT;
    const isLight = state.basemap === 'light';
    const trips = state.activeTrips;

    if (state.showHeatmap) {
      targetCtx.save();
      targetCtx.globalCompositeOperation = isLight ? 'source-over' : 'lighter';
      for (const p of state.activePlaces) {
        if (!state.seenPlaces.has(p.idx) && state.progress < 0.999) continue;
        const pt = projectFn(p.lat, p.lng);
        if (pt.x < -60 || pt.x > width + 60 || pt.y < -60 || pt.y > height + 60) continue;
        const radius = Math.min(34, 7 + Math.sqrt(p.count) * 1.4);
        const grad = targetCtx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, radius);
        const col = p.type === 1 ? '56, 189, 248' : p.type === 2 ? '251, 191, 36' : '192, 132, 252';
        grad.addColorStop(0, `rgba(${col}, ${isLight ? 0.22 : 0.18})`);
        grad.addColorStop(1, `rgba(${col}, 0)`);
        targetCtx.fillStyle = grad;
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        targetCtx.fill();
      }
      targetCtx.restore();
    }

    if (state.showCumTrail) {
      targetCtx.save();
      targetCtx.lineCap = 'round';
      targetCtx.lineJoin = 'round';
      targetCtx.globalCompositeOperation = isLight ? 'source-over' : 'lighter';

      const done = finishedCount(trips, t);
      const pathsByMode = MODE_META.map(() => new Path2D()); // in-progress trips only
      const activeTailSegments = [];
      drawFinished(targetCtx, done, trips, width, height, nowMs, isLight, projectFn);

      // Trips from the last 18 hours get a highlight
      for (let i = done - 1; i >= 0 && t - trips[i].t0 < 72 * 3600; i--) {
        const tr = trips[i];
        const ageSec = Math.max(0, t - tr.t1);
        if (tr.p.length >= 6 && ageSec < 18 * 3600) {
          activeTailSegments.unshift({ tr, maxIdx: tr.p.length / 3 - 1, headPt: null, isActive: false, fade: 1 - ageSec / (18 * 3600) });
        }
      }

      // Trips still in progress are drawn fresh every frame
      for (let i = done; i < trips.length && trips[i].t0 <= t; i++) {
        const tr = trips[i];
        if (tr.p.length < 6) continue;
        const isActive = tr.t1 > t;
        let maxIdx = tr.p.length / 3 - 1, headPt = null;
        if (isActive) {
          const interp = interpolateTrip(tr, t);
          maxIdx = interp.idx;
          headPt = projectFn(interp.lat, interp.lng);
        }
        addTrip(pathsByMode[tr.m], tr.p, maxIdx, headPt, projectFn);
        activeTailSegments.push({ tr, maxIdx, headPt, isActive, fade: 1 });
      }

      strokeTrails(targetCtx, pathsByMode, isLight);

      for (const seg of activeTailSegments) {
        const p = seg.tr.p;
        const c = modeColor(seg.tr.m);
        targetCtx.beginPath();
        const startPt = projectFn(p[1], p[2]);
        targetCtx.moveTo(startPt.x, startPt.y);
        for (let k = 1; k <= seg.maxIdx; k++) {
          const pt = projectFn(p[k * 3 + 1], p[k * 3 + 2]);
          targetCtx.lineTo(pt.x, pt.y);
        }
        if (seg.headPt) targetCtx.lineTo(seg.headPt.x, seg.headPt.y);

        if (state.showGlow && !isLight) {
          targetCtx.strokeStyle = c;
          targetCtx.globalAlpha = 0.55 * seg.fade;
          targetCtx.lineWidth = seg.isActive ? 8.5 : 5.5;
          targetCtx.stroke();
        }
        targetCtx.strokeStyle = isLight ? c : '#ffffff';
        targetCtx.globalAlpha = seg.isActive ? 0.94 : 0.45 * seg.fade;
        targetCtx.lineWidth = seg.isActive ? 2.8 : 2.0;
        targetCtx.stroke();
      }
      targetCtx.restore();
    }

    if (state.ripples.length) {
      targetCtx.save();
      for (let i = state.ripples.length - 1; i >= 0; i--) {
        const r = state.ripples[i];
        const age = (nowMs - r.born) / (r.big ? 1400 : 900);
        if (age >= 1) { state.ripples.splice(i, 1); continue; }
        const pt = projectFn(r.lat, r.lng);
        const rad = (r.big ? 42 : 20) * (1 - Math.pow(1 - age, 3));
        targetCtx.strokeStyle = r.color;
        targetCtx.globalAlpha = (1 - age) * 0.72;
        targetCtx.lineWidth = r.big ? 2.2 : 1.5;
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        targetCtx.stroke();
      }
      targetCtx.restore();
    }

    if (state.showPins && !state.onWelcome) {
      const drawnLabels = [];
      targetCtx.save();
      targetCtx.font = '600 10.5px "Space Grotesk", system-ui, sans-serif';
      targetCtx.textBaseline = 'middle';

      const labeled = [];
      const seenCity = new Set();
      for (const p of state.activePlaces) {
        if (!state.seenPlaces.has(p.idx) && state.progress < 0.999) continue;
        if (p.type === 1) {
          labeled.push({ ...p, label: 'HOME', priority: 3 });
          seenCity.add(p.city);
        } else if (p.type === 2) {
          labeled.push({ ...p, label: 'WORK', priority: 2 });
        } else if (p.city && !seenCity.has(p.city) && (p.count >= 2 || labeled.length < 16)) {
          labeled.push({ ...p, label: p.city, priority: 1 });
          seenCity.add(p.city);
        }
      }

      for (const p of labeled.sort((a, b) => b.priority - a.priority)) {
        const pt = projectFn(p.lat, p.lng);
        if (pt.x < 10 || pt.x > width - 10 || pt.y < 10 || pt.y > height - 10) continue;
        targetCtx.fillStyle = p.type === 1 ? '#38bdf8' : p.type === 2 ? '#fbbf24' : (isLight ? '#334155' : '#f8fafc');
        targetCtx.globalAlpha = p.priority > 1 ? 1 : 0.72;
        targetCtx.beginPath();
        targetCtx.arc(pt.x, pt.y, p.priority > 1 ? 4.2 : 2.6, 0, Math.PI * 2);
        targetCtx.fill();
        if (p.priority > 1) {
          targetCtx.strokeStyle = isLight ? '#fff' : '#070b12';
          targetCtx.lineWidth = 1.5;
          targetCtx.stroke();
        }
        const tw = targetCtx.measureText(p.label).width;
        const bx = pt.x + 8, by = pt.y - 7, bw = tw + 8, bh = 14;
        const overlaps = drawnLabels.some(r => !(bx + bw < r.x || bx > r.x + r.w || by + bh < r.y || by > r.y + r.h));
        if (!overlaps && (p.priority > 1 || map.getZoom() >= 4)) {
          drawnLabels.push({ x: bx, y: by, w: bw, h: bh });
          targetCtx.fillStyle = isLight ? 'rgba(255,255,255,0.84)' : 'rgba(7,11,18,0.74)';
          targetCtx.globalAlpha = 1;
          roundRect(targetCtx, bx - 2, by, bw, bh, 4);
          targetCtx.fill();
          targetCtx.fillStyle = p.type === 1 ? (isLight ? '#0284c7' : '#7dd3fc') : p.type === 2 ? (isLight ? '#b45309' : '#fcd34d') : (isLight ? '#1e293b' : '#cbd5e1');
          targetCtx.fillText(p.label, bx + 2, pt.y + 0.5);
        }
      }
      targetCtx.restore();
    }

    if (state.currentHead) {
      const h = state.currentHead;
      const pt = projectFn(h.lat, h.lng);
      const c = modeColor(h.mode);
      const pulse = 0.8 + Math.sin(nowMs / 180) * 0.2;
      targetCtx.save();
      const haloR = (h.moving ? 26 : 16) * pulse;
      const grad = targetCtx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, haloR);
      grad.addColorStop(0, c);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      targetCtx.globalAlpha = h.moving ? 0.65 : 0.4;
      targetCtx.fillStyle = grad;
      targetCtx.beginPath();
      targetCtx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
      targetCtx.fill();

      targetCtx.globalAlpha = 1;
      targetCtx.fillStyle = '#ffffff';
      targetCtx.beginPath();
      targetCtx.arc(pt.x, pt.y, h.moving ? 5.2 : 4, 0, Math.PI * 2);
      targetCtx.fill();
      targetCtx.strokeStyle = c;
      targetCtx.lineWidth = 2.5;
      targetCtx.stroke();
      targetCtx.restore();
    }
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.lineTo(x + w - r, y);
    c.quadraticCurveTo(x + w, y, x + w, y + r);
    c.lineTo(x + w, y + h - r);
    c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    c.lineTo(x + r, y + h);
    c.quadraticCurveTo(x, y + h, x, y + h - r);
    c.lineTo(x, y + r);
    c.quadraticCurveTo(x, y, x + r, y);
    c.closePath();
  }

  function moveCamera(nowMs, center, zoom) {
    const fromZoom = map.getZoom();
    const zoomChanged = Math.abs(zoom - fromZoom) > 0.001;
    if (zoomChanged) state.lastZoomMs = nowMs;
    state.cam = {
      from: map.project(map.getCenter(), 0), to: map.project(center, 0),
      fromZoom, toZoom: zoom, zoomChanged, elapsed: 0, duration: zoomChanged ? 1100 : 700
    };
    map._moveStart(zoomChanged, false);
  }

  // Move the map and repaint it in the same frame as the routes
  function stepCamera(dtMs) {
    const cam = state.cam;
    if (!cam) return;
    cam.elapsed += dtMs;
    const k = Math.min(1, cam.elapsed / cam.duration);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    const zoom = cam.fromZoom + (cam.toZoom - cam.fromZoom) * e;
    // While zooming, shift the centre in step with the scale so the target never swings off screen
    const w = cam.zoomChanged
      ? (1 - Math.pow(2, cam.fromZoom - zoom)) / (1 - Math.pow(2, cam.fromZoom - cam.toZoom))
      : e;
    const point = cam.from.add(cam.to.subtract(cam.from).multiplyBy(w));
    map._move(map.unproject(point, 0), zoom, { pinch: true });
    const gl = glMap();
    if (gl && gl.redraw) gl.redraw();
    if (k >= 1) stopCamera();
  }

  function stopCamera() {
    const cam = state.cam;
    if (!cam) return;
    state.cam = null;
    map._moveEnd(cam.zoomChanged);
  }

  // Auto-Follow frames the whole current trip once, instead of chasing the moving dot
  function followTrip(nowMs, head) {
    const tr = state.activeTrips[head.tripIdx];
    let bounds = L.latLngBounds([head.lat, head.lng], [head.lat, head.lng]);
    if (head.moving && tr) {
      for (let i = 0; i < tr.p.length; i += 3) bounds.extend([tr.p[i + 1], tr.p[i + 2]]);
    }

    const pad = viewPadding();
    const size = map.getSize();
    const zoom = map.getZoom();
    const fit = Math.min(10, Math.floor(map.getBoundsZoom(bounds, false, L.point(pad.left + pad.right, pad.top + pad.bottom))));
    const nw = map.latLngToContainerPoint(bounds.getNorthWest());
    const se = map.latLngToContainerPoint(bounds.getSouthEast());
    const inside = nw.x >= pad.left && nw.y >= pad.top && se.x <= size.x - pad.right && se.y <= size.y - pad.bottom;
    // Zoom back in only when it is worth it (2+ levels) and the view has been still for a while
    const zoomIn = fit - zoom >= 1.5 && nowMs - state.lastZoomMs > 4000;
    if (inside && !zoomIn) return;

    const nextZoom = zoomIn ? fit : Math.min(zoom, fit);
    const offset = L.point((pad.right - pad.left) / 2, (pad.bottom - pad.top) / 2);
    const center = map.unproject(map.project(bounds.getCenter(), nextZoom).add(offset), nextZoom);
    moveCamera(nowMs, center, nextZoom);
  }

  function updateCamera(nowMs) {
    if (state.onWelcome || state.camera === 'overview' || !state.currentHead) return;
    if (state.cam) return; // let the current move finish

    const h = state.currentHead;
    if (state.camera === 'follow') { followTrip(nowMs, h); return; }

    const zoom = map.getZoom();
    const outside = !map.getBounds().pad(-0.35).contains([h.lat, h.lng]);
    if (outside || zoom < 10) moveCamera(nowMs, [h.lat, h.lng], Math.max(10, zoom));
  }

  // --- Animation Loop ---
  function tick(nowMs) {
    if (state.exporting) { requestAnimationFrame(tick); return; } // the exporter draws its own frames
    const frameMs = Math.min(100, nowMs - (state.lastTickMs || nowMs));
    state.lastTickMs = nowMs;
    if (state.cam) {
      stepCamera(frameMs);
      if (!state.playing) renderFrame();
    }
    if (DATA && state.playing) {
      const dt = Math.min(0.1, (nowMs - state.lastFrameMs) / 1000);
      state.lastFrameMs = nowMs;
      state.progress += dt / (state.onWelcome ? 32 : state.durationSec);

      if (state.progress >= 1) {
        if (state.onWelcome) {
          // Loop ambient preview smoothly behind the welcome card
          state.progress = 0;
          state.currentT = state.minT;
          state.seenPlaces.clear();
          state.ripples = [];
        } else {
          state.progress = 1;
          state.currentT = state.maxT;
          updateHUD(state.currentT);
          drawSparkline();
          renderFrame();
          updatePlayUI(false);
          if (isRecordingActive()) stopRecording();
        }
      } else {
        state.currentT = progressToTime(state.progress);
        if (!state.onWelcome) updateHUD(state.currentT);
        updateCamera(nowMs);
        drawSparkline();
        renderFrame();
      }
    } else if (DATA && (state.ripples.length > 0 || state.currentHead)) {
      renderFrame();
    }

    if (isRecordingActive()) compositeExportFrame();
    requestAnimationFrame(tick);
  }

  function updatePlayUI(playing) {
    state.holdToken++;
    state.playing = playing;
    state.lastFrameMs = performance.now();
    $('playIcon').style.display = playing ? 'none' : 'block';
    $('pauseIcon').style.display = playing ? 'block' : 'none';
    $('liveDot').classList.toggle('playing', playing);
  }

  // --- Video Export (MP4 via WebCodecs + mp4-muxer, native MediaRecorder MP4, or WebM fallback) ---
  let recorder = null, recMode = null, recExt = 'mp4', recordedChunks = [], recStartMs = 0, recInterval = null;
  let mp4Error = null;
  const exportCanvas = document.createElement('canvas');
  const exportCtx = exportCanvas.getContext('2d');

  function isRecordingActive() {
    return recMode === 'mediarecorder' && recorder && recorder.state === 'recording';
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function finishRecordingUI() {
    $('recIndicator').hidden = true;
    $('recordBtn').classList.remove('recording');
    clearInterval(recInterval);
    recMode = null;
  }

  function startRecordingUI(extLabel) {
    if (state.progress >= 0.98) {
      state.progress = 0;
      state.currentT = state.minT;
      state.seenPlaces.clear();
      state.lastCalloutTripIdx = -1;
    }
    recStartMs = Date.now();
    $('recIndicator').hidden = false;
    $('recordBtn').classList.add('recording');
    $('recTimer').textContent = `REC ${extLabel} 00:00`;
    recInterval = setInterval(() => {
      const sec = Math.floor((Date.now() - recStartMs) / 1000);
      $('recTimer').textContent = `REC ${extLabel} ${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    }, 500);
    updatePlayUI(true);
  }

  function compositeExportFrame() {
    const scale = exportLayout ? exportLayout.scale : 1;
    const w = exportCanvas.width / scale, h = exportCanvas.height / scale;
    exportCtx.setTransform(scale, 0, 0, scale, 0, 0);
    exportCtx.fillStyle = state.basemap === 'light' ? '#eef2f6' : '#070b12';
    exportCtx.fillRect(0, 0, w, h);

    const mapRect = map.getContainer().getBoundingClientRect();
    const tiles = map.getContainer().querySelectorAll('.leaflet-tile-loaded');
    try {
      exportCtx.save();
      if (state.usingOsmFallback && state.basemap === 'dark') {
        exportCtx.filter = 'invert(100%) hue-rotate(180deg) brightness(86%) contrast(94%) saturate(70%)';
      }
      const glCanvas = map.getContainer().querySelector('canvas.maplibregl-canvas');
      if (glCanvas) {
        const r = glCanvas.getBoundingClientRect();
        exportCtx.drawImage(glCanvas, r.left - mapRect.left, r.top - mapRect.top, r.width, r.height);
      }
      for (const img of tiles) {
        const r = img.getBoundingClientRect();
        exportCtx.drawImage(img, r.left - mapRect.left, r.top - mapRect.top, r.width, r.height);
      }
      exportCtx.restore();
    } catch {
      // Ignore cross-origin tile taint if a tile lacks CORS headers
    }

    exportCtx.drawImage(canvas, 0, 0, w, h);

    exportCtx.save();
    exportCtx.fillStyle = 'rgba(7, 11, 18, 0.78)';
    roundRect(exportCtx, 22, 22, 270, 128, 14);
    exportCtx.fill();
    exportCtx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
    exportCtx.lineWidth = 1;
    exportCtx.stroke();

    exportCtx.fillStyle = '#38bdf8';
    exportCtx.font = '600 10px "JetBrains Mono", monospace';
    exportCtx.fillText($('hudScopeLabel').textContent, 38, 44);
    exportCtx.fillStyle = '#f1f5f9';
    exportCtx.font = '700 24px "Space Grotesk", sans-serif';
    exportCtx.fillText($('hudDate').textContent, 38, 72);
    exportCtx.font = '700 26px "JetBrains Mono", monospace';
    exportCtx.fillStyle = '#38bdf8';
    exportCtx.fillText(`${$('hudDistance').textContent} km`, 38, 106);
    exportCtx.font = '500 11px "JetBrains Mono", monospace';
    exportCtx.fillStyle = '#94a3b8';
    exportCtx.fillText(`${$('hudTrips').textContent} trips · ${$('hudPlaces').textContent} places · ${$('hudModeName').textContent}`, 38, 128);

    const credit = state.usingOsmFallback ? '\u00a9 OpenStreetMap contributors'
      : state.cartoKey ? '\u00a9 OpenStreetMap contributors \u00a9 CARTO'
      : 'OpenFreeMap \u00a9 OpenMapTiles \u00b7 Data from OpenStreetMap';
    exportCtx.font = '500 10px "Space Grotesk", sans-serif';
    const creditW = exportCtx.measureText(credit).width;
    exportCtx.fillStyle = 'rgba(7, 11, 18, 0.72)';
    exportCtx.fillRect(w - creditW - 14, h - 23, creditW + 14, 18);
    exportCtx.fillStyle = '#cbd5e1';
    exportCtx.fillText(credit, w - creditW - 7, h - 10);

    exportCtx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    exportCtx.fillRect(0, h - 5, w, 5);
    const barGrad = exportCtx.createLinearGradient(0, 0, w, 0);
    barGrad.addColorStop(0, '#38bdf8');
    barGrad.addColorStop(1, '#c084fc');
    exportCtx.fillStyle = barGrad;
    exportCtx.fillRect(0, h - 5, w * state.progress, 5);
    exportCtx.restore();
  }

  // Yield to the browser without the one-second throttling that timers get in hidden tabs
  function nextTask() {
    return new Promise(resolve => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
      channel.port2.postMessage(0);
    });
  }

  const nextFrames = () => new Promise(resolve => {
    setTimeout(resolve, 300); // hidden tabs pause animation frames
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });

  // Lay the map out at the video's own size, so exports look the same on any screen
  async function setExportLayout(layout) {
    exportLayout = layout;
    const el = map.getContainer();
    Object.assign(el.style, layout
      ? { right: 'auto', bottom: 'auto', width: `${layout.width}px`, height: `${layout.height}px` }
      : { right: '', bottom: '', width: '', height: '' });
    map.invalidateSize({ animate: false, pan: false });
    resizeCanvas();
    await nextFrames();
    const gl = glMap();
    if (gl && gl.setPixelRatio) {
      gl.setPixelRatio(layout ? layout.scale : window.devicePixelRatio || 1);
      gl.resize();
      map.fire('move');
    }
    await nextFrames();
  }

  async function tryStartMuxerMP4() {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' || typeof Mp4Muxer === 'undefined') return false;
    // 1080p first; 720p for devices whose encoder can't manage it
    const portrait = window.innerHeight > window.innerWidth;
    const candidates = ['avc1.640028', 'avc1.4d0028', 'avc1.420028', 'avc1.42001f'];
    let chosenConfig = null, layout = null;
    for (const scale of [1.5, 1]) {
      const width = portrait ? 720 : 1280, height = portrait ? 1280 : 720;
      for (const codec of candidates) {
        const cfg = { codec, width: width * scale, height: height * scale, bitrate: scale > 1 ? 12_000_000 : 6_000_000, framerate: 30 };
        try {
          const res = await VideoEncoder.isConfigSupported(cfg);
          if (res && res.supported) { chosenConfig = res.config || cfg; layout = { width, height, scale }; break; }
        } catch { /* next */ }
      }
      if (chosenConfig) break;
    }
    if (!chosenConfig) return false;
    const ew = layout.width * layout.scale, eh = layout.height * layout.scale;
    exportCanvas.width = ew; exportCanvas.height = eh;

    const target = new Mp4Muxer.ArrayBufferTarget();
    const muxer = new Mp4Muxer.Muxer({
      target,
      video: { codec: 'avc', width: ew, height: eh },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset'
    });
    mp4Error = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: err => { mp4Error = err; }
    });
    encoder.configure(chosenConfig);

    recMode = 'muxer';
    renderMP4(encoder, muxer, target, layout);
    return true;
  }

  // Draw every frame of the replay one by one. A slow device takes longer, but no frame is skipped.
  async function renderMP4(encoder, muxer, target, layout) {
    const fps = 30;
    const frameMs = 1000 / fps;
    const total = Math.max(1, Math.round(state.durationSec * fps));

    updatePlayUI(false);
    stopCamera();
    state.exporting = true;
    state.exportStop = false;
    state.exportClock = 0;
    state.lastZoomMs = 0;
    state.progress = 0;
    state.currentT = state.minT;
    state.seenPlaces.clear();
    state.ripples = [];
    const view = { center: map.getCenter(), zoom: map.getZoom() };
    document.body.classList.add('exporting');
    $('exportScreen').hidden = false;
    $('exportBar').style.width = '0%';
    $('recIndicator').hidden = false;
    $('recordBtn').classList.add('recording');
    $('recTimer').textContent = 'Preparing map\u2026';

    let frames = 0;
    try {
      await setExportLayout(layout);
      // Every video starts from the whole range; Auto-Follow and Focus then move in from there
      fitActiveBounds(false);
      await waitForMap();
      for (let i = 0; i <= total && !state.exportStop; i++) {
        state.exportClock = i * frameMs;
        state.progress = i / total;
        state.currentT = i === total ? state.maxT : progressToTime(state.progress);
        updateHUD(state.currentT);
        updateCamera(state.exportClock);
        stepCamera(frameMs);

        const gl = glMap();
        const loading = gl ? !gl.areTilesLoaded() : currentTileLayer?.isLoading?.();
        if (loading) await waitForMap(1500);
        if (gl && gl.redraw) gl.redraw();
        renderFrame();
        compositeExportFrame();

        if (mp4Error) throw mp4Error;
        const frame = new VideoFrame(exportCanvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
        encoder.encode(frame, { keyFrame: i % 60 === 0 });
        frame.close();
        frames++;
        $('recTimer').textContent = `Exporting ${Math.round((i / total) * 100)}%`;
        $('exportBar').style.width = `${(i / total) * 100}%`;
        $('exportStatus').textContent = `${Math.round((i / total) * 100)}% \u00b7 ${layout.width * layout.scale} \u00d7 ${layout.height * layout.scale}`;
        do { await nextTask(); } while (encoder.encodeQueueSize > 8 && !mp4Error);
      }

      await encoder.flush();
      if (mp4Error) throw mp4Error;
      muxer.finalize();
      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      const filename = `timeline-${state.rangeKey}.mp4`;
      downloadBlob(blob, filename);
      showToast(`Saved ${filename}! (${(blob.size / 1024 / 1024).toFixed(1)} MB)`);
    } catch (err) {
      console.error('MP4 export failed after', frames, 'frames:', err);
      showToast('Failed to export MP4.');
    }

    if (encoder.state !== 'closed') encoder.close();
    stopCamera();
    await setExportLayout(null);
    map.setView(view.center, view.zoom, { animate: false });
    state.exporting = false;
    document.body.classList.remove('exporting');
    $('exportScreen').hidden = true;
    finishRecordingUI();
    drawSparkline();
    renderFrame();
  }

  async function startRecording() {
    if (state.exporting || recMode) return;
    try {
      if (await tryStartMuxerMP4()) return;
    } catch (err) {
      console.warn('WebCodecs MP4 unavailable:', err);
      recMode = null;
    }

    // Live recording fallback: same size as the window
    exportCanvas.width = Math.max(2, canvasW & ~1);
    exportCanvas.height = Math.max(2, canvasH & ~1);

    if (typeof MediaRecorder === 'undefined') {
      showToast('Video recording is not supported in this browser.');
      return;
    }
    const chosenMp4 = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m));
    const chosenWebm = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
    const mime = chosenMp4 || chosenWebm || '';
    recExt = chosenMp4 ? 'mp4' : 'webm';

    try {
      recorder = mime
        ? new MediaRecorder(exportCanvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 6_000_000 })
        : new MediaRecorder(exportCanvas.captureStream(30));
    } catch {
      showToast('Could not start video recorder — try Chrome or Edge.');
      return;
    }

    recordedChunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size > 0) recordedChunks.push(e.data); };
    recorder.onstop = () => {
      try {
        const blob = new Blob(recordedChunks, { type: chosenMp4 ? 'video/mp4' : (recordedChunks[0]?.type || 'video/webm') });
        const filename = `timeline-${state.rangeKey}.${recExt}`;
        downloadBlob(blob, filename);
        showToast(`Saved ${filename}!`);
      } catch {
        showToast('Export blocked by cross-origin tile permissions.');
      }
      recorder = null; finishRecordingUI();
    };

    try {
      recMode = 'mediarecorder';
      recorder.start(250);
      startRecordingUI(recExt.toUpperCase());
      showToast(recExt === 'mp4' ? 'Recording MP4 — auto-saves at end.' : 'Browser lacks MP4 — recording WebM fallback.');
    } catch {
      showToast('Recording blocked by browser permissions.');
      recorder = null; recMode = null;
    }
  }

  function stopRecording() {
    if (state.exporting) {
      state.exportStop = true; // the export loop saves what it has
    } else if (recMode === 'mediarecorder' && recorder && recorder.state === 'recording') {
      recorder.stop();
    }
  }

  // --- File Upload Handling ---
  function handleFile(file) {
    if (!file) return;
    const errEl = $('uploadError');
    const statusEl = $('uploadStatus');
    const statusTxt = $('uploadStatusText');
    errEl.hidden = true;
    statusEl.hidden = false;
    statusTxt.textContent = `Reading ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)…`;

    // Let browser paint spinner before parsing large JSON
    setTimeout(async () => {
      try {
        const text = await file.text();
        statusTxt.textContent = 'Parsing trips, routes & places…';
        await new Promise(r => setTimeout(r, 20));
        const raw = JSON.parse(text);
        const parsed = Parser.parseTimelineJSON(raw);
        statusEl.hidden = true;
        loadDataset(parsed, { isWelcomePreview: false });
        showToast(`Loaded ${formatInt(parsed.meta.totalTrips)} trips · ${formatNum(parsed.meta.totalKm, 0)} km!`);
      } catch (err) {
        statusEl.hidden = true;
        errEl.textContent = `Could not parse file: ${err.message || 'Invalid JSON.'}`;
        errEl.hidden = false;
      }
    }, 30);
  }

  // Dropzone wiring
  const dropzone = $('dropzone');
  const fileInput = $('fileInput');
  $('browseBtn').addEventListener('click', e => { e.stopPropagation(); fileInput.click(); });
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  fileInput.addEventListener('change', () => { if (fileInput.files?.[0]) handleFile(fileInput.files[0]); fileInput.value = ''; });

  ['dragenter', 'dragover'].forEach(ev => {
    dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.add('dragover'); });
  });
  ['dragleave', 'drop'].forEach(ev => {
    dropzone.addEventListener(ev, e => { e.preventDefault(); dropzone.classList.remove('dragover'); });
  });
  dropzone.addEventListener('drop', e => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFile(file);
  });

  // Demo button
  $('demoBtn').addEventListener('click', () => {
    const demo = Parser.generateDemoTimeline();
    loadDataset(demo, { isWelcomePreview: false, labelPrefix: 'DEMO' });
    showToast('Playing synthetic European demo timeline.');
  });

  // Local saved Timeline button (only shown when local timeline-data.js exists on disk)
  if (window.TIMELINE_DATA && window.TIMELINE_DATA.trips?.length) {
    $('loadLocalBtn').hidden = false;
    $('loadLocalBtn').addEventListener('click', () => {
      loadDataset(window.TIMELINE_DATA, { isWelcomePreview: false });
      showToast(`Loaded local timeline (${formatNum(window.TIMELINE_DATA.meta.totalKm, 0)} km).`);
    });
  }

  // Back to Welcome / Upload another file
  $('uploadNewBtn').addEventListener('click', () => {
    if (isRecordingActive()) stopRecording();
    toggleDrawer(false);
    $('settingsPopover').hidden = true;
    state.onWelcome = true;
    document.body.classList.add('mode-welcome');
    $('tripCallout').classList.remove('visible');
    fitActiveBounds(true);
  });

  // --- Map & Control Events ---
  let redrawQueued = false;
  function queueRedraw() {
    if (redrawQueued) return;
    redrawQueued = true;
    requestAnimationFrame(() => { redrawQueued = false; renderFrame(); });
  }
  map.on('move zoom moveend zoomend', () => { if (!state.cam && !state.exporting) queueRedraw(); });
  // A touch, drag or scroll by the user takes over from the automatic camera
  ['pointerdown', 'wheel'].forEach(ev => map.getContainer().addEventListener(ev, stopCamera, { passive: true }));
  map.on('resize', () => { resizeCanvas(); queueRedraw(); });
  window.addEventListener('resize', () => { resizeCanvas(); drawSparkline(); renderFrame(); });

  map.on('mousemove', e => {
    if (state.onWelcome || !state.showPins || !DATA) { $('mapPinTooltip').hidden = true; return; }
    const pt = map.latLngToContainerPoint(e.latlng);
    let hit = null, bestD = 13;
    for (const p of state.activePlaces) {
      if (!state.seenPlaces.has(p.idx) && state.progress < 0.999) continue;
      const pp = project(p.lat, p.lng);
      const d = Math.hypot(pp.x - pt.x, pp.y - pt.y);
      if (d < bestD) { bestD = d; hit = p; }
    }
    const tip = $('mapPinTooltip');
    if (hit) {
      const name = hit.type === 1 ? 'Home' : hit.type === 2 ? 'Work' : (hit.city || 'Visited Place');
      const hrs = Math.round(hit.mins / 60);
      tip.innerHTML = `<strong>${escapeHtml(name)}</strong><span>${hit.count} visits · ${hrs > 0 ? formatInt(hrs) + ' hrs' : hit.mins + ' min'}</span>`;
      tip.style.left = `${pt.x + 14}px`;
      tip.style.top = `${pt.y - 12}px`;
      tip.hidden = false;
    } else {
      tip.hidden = true;
    }
  });
  map.on('mouseout', () => { $('mapPinTooltip').hidden = true; });

  $('playBtn').addEventListener('click', () => {
    if (!state.playing && state.progress >= 0.999) {
      state.progress = 0; state.currentT = state.minT; state.seenPlaces.clear(); state.lastCalloutTripIdx = -1;
    }
    updatePlayUI(!state.playing);
  });

  $('restartBtn').addEventListener('click', () => {
    state.progress = 0; state.currentT = state.minT; state.seenPlaces.clear(); state.ripples = []; state.lastCalloutTripIdx = -1;
    updateHUD(state.currentT, true); drawSparkline(); renderFrame(); updatePlayUI(true);
  });

  $('fullPathBtn').addEventListener('click', () => {
    updatePlayUI(false); state.progress = 1; state.currentT = state.maxT;
    updateHUD(state.currentT, true); drawSparkline(); renderFrame();
  });

  const scrubInput = $('scrubberInput');
  scrubInput.addEventListener('input', () => {
    state.progress = Number(scrubInput.value) / 10000;
    state.currentT = progressToTime(state.progress);
    state.seenPlaces.clear();
    updateHUD(state.currentT, true); drawSparkline(); renderFrame();
  });
  scrubInput.addEventListener('mousemove', e => {
    const rect = $('scrubberWrap').getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const tip = $('scrubberTooltip');
    tip.textContent = formatDateShort(progressToTime(frac));
    tip.style.left = `${frac * 100}%`;
    tip.hidden = false;
  });
  scrubInput.addEventListener('mouseleave', () => { $('scrubberTooltip').hidden = true; });

  $('durationSelect').addEventListener('change', e => { state.durationSec = Number(e.target.value); });
  $('pacingBtn').addEventListener('click', () => {
    const curT = state.currentT;
    state.smartPace = !state.smartPace;
    $('pacingBtn').classList.toggle('active', state.smartPace);
    $('pacingBtn').textContent = state.smartPace ? 'Smart Pace' : 'Calendar';
    state.progress = timeToProgress(curT);
    drawSparkline(); updateHUD(curT, true);
  });

  $('monthSelect').addEventListener('change', () => {
    if ($('monthSelect').value) buildRange($('monthSelect').value, true);
  });

  const settingsPop = $('settingsPopover');
  $('settingsToggleBtn').addEventListener('click', () => { settingsPop.hidden = !settingsPop.hidden; });
  $('settingsCloseBtn').addEventListener('click', () => { settingsPop.hidden = true; });

  document.querySelectorAll('[data-basemap]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-basemap]').forEach(b => b.classList.toggle('active', b === btn));
      applyBasemap(btn.dataset.basemap, $('cartoKeyInput').value);
    });
  });

  document.querySelectorAll('[data-camera]').forEach(btn => {
    btn.addEventListener('click', () => {
      stopCamera();
      state.camera = btn.dataset.camera;
      document.querySelectorAll('[data-camera]').forEach(b => b.classList.toggle('active', b === btn));
      if (state.camera === 'overview') fitActiveBounds(true);
    });
  });

  document.querySelectorAll('[data-palette]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.palette = btn.dataset.palette;
      document.querySelectorAll('[data-palette]').forEach(b => b.classList.toggle('active', b === btn));
      renderLegend(); renderInsights(); renderFrame();
    });
  });

  $('chkCumTrail').addEventListener('change', e => { state.showCumTrail = e.target.checked; renderFrame(); });
  $('chkGlow').addEventListener('change', e => { state.showGlow = e.target.checked; renderFrame(); });
  $('chkHeatmap').addEventListener('change', e => { state.showHeatmap = e.target.checked; renderFrame(); });
  $('chkPins').addEventListener('change', e => { state.showPins = e.target.checked; renderFrame(); });
  $('chkCallouts').addEventListener('change', e => { state.showCallouts = e.target.checked; });

  $('cartoKeyInput').value = initialCartoKey;
  $('applyKeyBtn').addEventListener('click', () => {
    const k = $('cartoKeyInput').value.trim();
    try {
      if (k) localStorage.setItem(STORAGE_KEY_CARTO, k);
      else localStorage.removeItem(STORAGE_KEY_CARTO);
    } catch { /* ignore */ }
    applyBasemap(state.basemap, k);
    showToast(k ? 'Applied Carto API key.' : 'Switched back to the free English map.');
  });

  const drawer = $('insightsDrawer');
  function toggleDrawer(force) {
    state.drawerOpen = force !== undefined ? force : !state.drawerOpen;
    drawer.classList.toggle('open', state.drawerOpen);
    if (state.drawerOpen) settingsPop.hidden = true;
  }
  $('statsToggleBtn').addEventListener('click', () => toggleDrawer());
  $('drawerCloseBtn').addEventListener('click', () => toggleDrawer(false));

  $('recordBtn').addEventListener('click', () => {
    if (state.exporting || isRecordingActive()) stopRecording();
    else startRecording();
  });
  $('recStopBtn').addEventListener('click', stopRecording);

  window.addEventListener('keydown', e => {
    if (state.exporting || state.onWelcome || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); $('playBtn').click(); }
    else if (e.key === 'r' || e.key === 'R') $('restartBtn').click();
    else if (e.key === 'e' || e.key === 'E') $('fullPathBtn').click();
    else if (e.key === 'i' || e.key === 'I') toggleDrawer();
    else if (e.key === 'ArrowRight') {
      state.progress = Math.min(1, state.progress + 0.025);
      state.currentT = progressToTime(state.progress);
      updateHUD(state.currentT, true); drawSparkline(); renderFrame();
    } else if (e.key === 'ArrowLeft') {
      state.progress = Math.max(0, state.progress - 0.025);
      state.currentT = progressToTime(state.progress);
      state.seenPlaces.clear();
      updateHUD(state.currentT, true); drawSparkline(); renderFrame();
    }
  });

  // --- Boot: show Welcome screen over live synthetic European animation ---
  resizeCanvas();
  applyBasemap('dark', initialCartoKey);
  loadDataset(Parser.generateDemoTimeline(), { isWelcomePreview: true });
  requestAnimationFrame(tick);
})();
