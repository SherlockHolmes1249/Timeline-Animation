(() => {
  'use strict';

  // Supported transport modes (colors chosen for crisp contrast on dark maps)
  const MODES = [
    { key: 'IN_PASSENGER_VEHICLE', label: 'Car', color: '#38bdf8' },
    { key: 'MOTORCYCLING', label: 'Motorcycle', color: '#fb923c' },
    { key: 'IN_BUS', label: 'Bus', color: '#c084fc' },
    { key: 'IN_TRAIN', label: 'Train', color: '#34d399' },
    { key: 'WALKING', label: 'Walking', color: '#a3e635' },
    { key: 'CYCLING', label: 'Cycling', color: '#f472b6' },
    { key: 'FLYING', label: 'Flight', color: '#fbbf24' },
    { key: 'IN_SUBWAY', label: 'Transit', color: '#2dd4bf' }
  ];

  const MODE_ALIASES = {
    IN_PASSENGER_VEHICLE: 0,
    IN_VEHICLE: 0,
    IN_TAXI: 0,
    MOTORCYCLING: 1,
    IN_BUS: 2,
    IN_TRAIN: 3,
    IN_FERRY: 3,
    WALKING: 4,
    ON_FOOT: 4,
    RUNNING: 4,
    CYCLING: 5,
    ON_BICYCLE: 5,
    FLYING: 6,
    IN_SUBWAY: 7,
    IN_TRAM: 7,
    IN_STREETCAR: 7
  };

  // Compact offline gazetteer for instant zero-network labels (Punjab + major world cities)
  const CITIES = [
    // Major Pakistan / South Asia
    ['Burewala', 30.1667, 72.6833, 14], ['Vehari', 30.0442, 72.3441, 14], ['Mailsi', 29.8003, 72.1758, 14],
    ['Arifwala', 30.2906, 73.0657, 14], ['Chichawatni', 30.5301, 72.6915, 15], ['Pakpattan', 30.3410, 73.3866, 15],
    ['Sahiwal', 30.6682, 73.1114, 18], ['Okara', 30.8138, 73.4534, 18], ['Pattoki', 31.0216, 73.8528, 15],
    ['Kasur', 31.1179, 74.4408, 18], ['Lahore', 31.5204, 74.3587, 30], ['Sheikhupura', 31.7131, 73.9783, 18],
    ['Gujranwala', 32.1877, 74.1945, 22], ['Kamoke', 31.9765, 74.2220, 12], ['Sialkot', 32.4945, 74.5229, 18],
    ['Faisalabad', 31.4504, 73.1350, 26], ['Toba Tek Singh', 30.9709, 72.4826, 15], ['Mian Channu', 30.4407, 72.3568, 15],
    ['Khanewal', 30.3017, 71.9321, 18], ['Multan', 30.1575, 71.5249, 26], ['Lodhran', 29.5383, 71.6333, 14],
    ['Bahawalpur', 29.3956, 71.6836, 22], ['Hasilpur', 29.6967, 72.5553, 14], ['Chishtian', 29.7958, 72.8577, 15],
    ['Bahawalnagar', 29.9987, 73.2536, 16], ['Rahim Yar Khan', 28.4202, 70.2952, 24], ['Khanpur', 28.6453, 70.6567, 15],
    ['Islamabad', 33.6844, 73.0479, 28], ['Rawalpindi', 33.5651, 73.0169, 24], ['Peshawar', 34.0151, 71.5249, 24],
    ['Quetta', 30.1798, 66.9750, 24], ['Karachi', 24.8607, 67.0011, 40], ['Hyderabad', 25.3960, 68.3578, 22],
    ['Sukkur', 27.7052, 68.8574, 20], ['Sargodha', 32.0740, 72.6861, 20], ['Abbottabad', 34.1688, 73.2215, 18],
    ['Murree', 33.9070, 73.3943, 14], ['Skardu', 35.2971, 75.6333, 22], ['Gilgit', 35.9208, 74.3089, 20],
    ['Manga Mandi', 31.3125, 74.0628, 10], ['Raiwind', 31.2485, 74.2151, 12], ['Depalpur', 30.6708, 73.6533, 14],
    // Major world cities
    ['London', 51.5072, -0.1276, 40], ['Manchester', 53.4808, -2.2426, 25], ['Edinburgh', 55.9533, -3.1883, 25],
    ['Dublin', 53.3498, -6.2603, 25], ['Paris', 48.8566, 2.3522, 35], ['Lyon', 45.7640, 4.8357, 25],
    ['Marseille', 43.2965, 5.3698, 25], ['Nice', 43.7102, 7.2620, 20], ['Brussels', 50.8503, 4.3517, 25],
    ['Amsterdam', 52.3676, 4.9041, 25], ['Berlin', 52.5200, 13.4050, 35], ['Munich', 48.1351, 11.5820, 28],
    ['Frankfurt', 50.1109, 8.6821, 25], ['Hamburg', 53.5511, 9.9937, 25], ['Zurich', 47.3769, 8.5417, 22],
    ['Geneva', 46.2044, 6.1432, 20], ['Vienna', 48.2082, 16.3738, 25], ['Prague', 50.0755, 14.4378, 25],
    ['Warsaw', 52.2297, 21.0122, 28], ['Budapest', 47.4979, 19.0402, 25], ['Rome', 41.9028, 12.4964, 30],
    ['Milan', 45.4642, 9.1900, 28], ['Venice', 45.4408, 12.3155, 22], ['Florence', 43.7696, 11.2558, 22],
    ['Madrid', 40.4168, -3.7038, 32], ['Barcelona', 41.3874, 2.1686, 28], ['Seville', 37.3891, -5.9845, 24],
    ['Lisbon', 38.7223, -9.1393, 25], ['Porto', 41.1579, -8.6291, 22], ['Athens', 37.9838, 23.7275, 26],
    ['Istanbul', 41.0082, 28.9784, 38], ['Stockholm', 59.3293, 18.0686, 26], ['Oslo', 59.9139, 10.7522, 25],
    ['Copenhagen', 55.6761, 12.5683, 25], ['Dubai', 25.2048, 55.2708, 35], ['Abu Dhabi', 24.4539, 54.3773, 30],
    ['Doha', 25.2854, 51.5310, 28], ['Riyadh', 24.7136, 46.6753, 38], ['Jeddah', 21.4858, 39.1925, 32],
    ['Makkah', 21.3891, 39.8579, 24], ['Madinah', 24.5247, 39.5692, 24], ['Cairo', 30.0444, 31.2357, 38],
    ['Mumbai', 19.0760, 72.8777, 35], ['Delhi', 28.7041, 77.1025, 38], ['Bengaluru', 12.9716, 77.5946, 32],
    ['Kuala Lumpur', 3.1390, 101.6869, 30], ['Singapore', 1.3521, 103.8198, 26], ['Bangkok', 13.7563, 100.5018, 35],
    ['Jakarta', -6.2088, 106.8456, 36], ['Tokyo', 35.6762, 139.6503, 42], ['Osaka', 34.6937, 135.5023, 32],
    ['Seoul', 37.5665, 126.9780, 35], ['Beijing', 39.9042, 116.4074, 42], ['Shanghai', 31.2304, 121.4737, 42],
    ['Hong Kong', 22.3193, 114.1694, 24], ['Sydney', -33.8688, 151.2093, 36], ['Melbourne', -37.8136, 144.9631, 34],
    ['Auckland', -36.8485, 174.7633, 28], ['New York', 40.7128, -74.0060, 40], ['Boston', 42.3601, -71.0589, 28],
    ['Washington DC', 38.9072, -77.0369, 28], ['Miami', 25.7617, -80.1918, 32], ['Chicago', 41.8781, -87.6298, 35],
    ['Houston', 29.7604, -95.3698, 38], ['Austin', 30.2672, -97.7431, 28], ['Denver', 39.7392, -104.9903, 30],
    ['Seattle', 47.6062, -122.3321, 30], ['San Francisco', 37.7749, -122.4194, 28], ['Los Angeles', 34.0522, -118.2437, 42],
    ['Toronto', 43.6532, -79.3832, 34], ['Vancouver', 49.2827, -123.1207, 28], ['Mexico City', 19.4326, -99.1332, 38],
    ['Sao Paulo', -23.5505, -46.6333, 40], ['Rio de Janeiro', -22.9068, -43.1729, 34], ['Buenos Aires', -34.6037, -58.3816, 36],
    ['Cape Town', -33.9249, 18.4241, 30], ['Johannesburg', -26.2041, 28.0473, 34], ['Nairobi', -1.2921, 36.8219, 28]
  ];

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const toR = x => x * Math.PI / 180;
    const dLat = toR(lat2 - lat1);
    const dLng = toR(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  function nearestCity(lat, lng) {
    let best = '';
    let bestDist = Infinity;
    for (let i = 0; i < CITIES.length; i++) {
      const c = CITIES[i];
      // Fast bbox reject
      if (Math.abs(lat - c[1]) > 0.6 || Math.abs(lng - c[2]) > 0.8) continue;
      const d = haversineKm(lat, lng, c[1], c[2]);
      if (d <= c[3] && d < bestDist) {
        bestDist = d;
        best = c[0];
      }
    }
    return best;
  }

  function round5(n) {
    return Math.round(n * 1e5) / 1e5;
  }

  function parseLatLngStr(s) {
    if (!s || typeof s !== 'string') return null;
    const p = s.replace(/°/g, '').split(',').map(x => parseFloat(x.trim()));
    if (p.length !== 2 || isNaN(p[0]) || isNaN(p[1])) return null;
    if (Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) return null;
    return p;
  }

  function parseTzMinutes(isoStr, fallback) {
    if (!isoStr || typeof isoStr !== 'string') return fallback;
    if (isoStr.endsWith('Z')) return 0;
    const m = isoStr.match(/([+-])(\d{2}):(\d{2})$/);
    if (!m) return fallback;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
  }

  // Legacy Takeout stores either an ISO string or epoch milliseconds (as a string)
  function legacyEpochSec(duration, edge) {
    const iso = duration?.[`${edge}Timestamp`];
    const ms = iso ? Date.parse(iso) : Number(duration?.[`${edge}TimestampMs`] || NaN);
    return Math.round(ms / 1000);
  }

  function mapMode(modeStr) {
    if (!modeStr) return 0;
    const upper = String(modeStr).toUpperCase();
    return MODE_ALIASES[upper] !== undefined ? MODE_ALIASES[upper] : 0;
  }

  // Detect dominant timezone offset from dataset
  function detectTimezone(samples) {
    const counts = new Map();
    for (const s of samples) {
      if (typeof s === 'number' && isFinite(s)) {
        counts.set(s, (counts.get(s) || 0) + 1);
      }
    }
    let best = -new Date().getTimezoneOffset();
    let bestC = 0;
    for (const [tz, c] of counts.entries()) {
      if (c > bestC) { bestC = c; best = tz; }
    }
    return best;
  }

  function finalizePayload({ trips, places, visits, memories, tzOffsetMinutes }) {
    if (!trips.length) {
      throw new Error('No travel activities with distance were found in this file.');
    }
    trips.sort((a, b) => a.t0 - b.t0);
    visits.sort((a, b) => a[0] - b[0]);
    memories.sort((a, b) => a.t0 - b.t0);

    const tzSec = tzOffsetMinutes * 60;
    const dayKey = sec => new Date((sec + tzSec) * 1000).toISOString().slice(0, 10);

    const dailyMap = new Map();
    let minLat = 90, maxLat = -90, minLng = 180, maxLng = -180;
    let totalPts = 0, totalMeters = 0;

    for (const tr of trips) {
      totalMeters += tr.d;
      totalPts += tr.p.length / 3;
      for (let i = 0; i < tr.p.length; i += 3) {
        const la = tr.p[i + 1], ln = tr.p[i + 2];
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        if (ln < minLng) minLng = ln;
        if (ln > maxLng) maxLng = ln;
      }
      const dk = dayKey(tr.t0);
      const cur = dailyMap.get(dk) || [0, 0];
      cur[0] += tr.d;
      cur[1] += 1;
      dailyMap.set(dk, cur);
    }

    const daily = [...dailyMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, r]) => [date, Math.round(r[0]), r[1]]);

    const homeRaw = places.find(p => p.type === 'home') || null;
    return {
      meta: {
        modes: MODES.map(m => m.key),
        tzOffsetMinutes,
        minT: trips[0].t0,
        maxT: trips[trips.length - 1].t1,
        bounds: [[round5(minLat), round5(minLng)], [round5(maxLat), round5(maxLng)]],
        totalTrips: trips.length,
        totalPlaces: places.length,
        totalPts,
        totalKm: Math.round(totalMeters / 100) / 10,
        home: homeRaw ? { lat: homeRaw.lat, lng: homeRaw.lng, city: homeRaw.city } : null
      },
      trips,
      places: places.map(p => [p.lat, p.lng, p.type === 'home' ? 1 : p.type === 'work' ? 2 : 0, p.count, p.mins, p.city]),
      visits,
      memories,
      daily
    };
  }

  // Parse modern Android/iOS Google Maps Timeline.json (semanticSegments)
  function parseSemanticSegments(segs) {
    const tzSamples = [];
    const allPts = [];

    for (const s of segs) {
      if (typeof s.startTimeTimezoneUtcOffsetMinutes === 'number') {
        tzSamples.push(s.startTimeTimezoneUtcOffsetMinutes);
      } else if (s.startTime) {
        tzSamples.push(parseTzMinutes(s.startTime, null));
      }
      if (!s.timelinePath) continue;
      for (const pt of s.timelinePath) {
        const ll = parseLatLngStr(pt.point);
        const tMs = Date.parse(pt.time);
        if (ll && !isNaN(tMs)) {
          allPts.push([Math.round(tMs / 1000), ll[0], ll[1]]);
        }
      }
    }
    allPts.sort((a, b) => a[0] - b[0]);

    // Remove isolated impossible teleport spikes (>300 km/h & >15km from both neighbors)
    const cleanPts = [];
    for (let i = 0; i < allPts.length; i++) {
      const cur = allPts[i];
      if (cleanPts.length > 0 && i < allPts.length - 1) {
        const prev = cleanPts[cleanPts.length - 1];
        const next = allPts[i + 1];
        const dPrev = haversineKm(prev[1], prev[2], cur[1], cur[2]);
        const dtPrev = Math.max(1, cur[0] - prev[0]);
        const dNext = haversineKm(cur[1], cur[2], next[1], next[2]);
        const dSkip = haversineKm(prev[1], prev[2], next[1], next[2]);
        if (dPrev / (dtPrev / 3600) > 300 && dPrev > 15 && dNext > 15 && dSkip < Math.max(dPrev, dNext) * 0.5) {
          continue;
        }
      }
      cleanPts.push(cur);
    }

    const actSegs = segs
      .filter(s => s.activity && (s.activity.distanceMeters || 0) > 0)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));

    let ptr = 0;
    const trips = [];
    for (const s of actSegs) {
      const a = s.activity;
      const t0 = Math.round(Date.parse(s.startTime) / 1000);
      const t1 = Math.round(Date.parse(s.endTime) / 1000);
      if (isNaN(t0) || isNaN(t1) || t1 <= t0) continue;

      const startLL = parseLatLngStr(a.start?.latLng);
      const endLL = parseLatLngStr(a.end?.latLng);
      if (!startLL || !endLL) continue;

      const m = mapMode(a.topCandidate?.type);
      const d = Math.round(a.distanceMeters || 0);

      while (ptr < cleanPts.length && cleanPts[ptr][0] < t0 - 30) ptr++;
      const rawTrack = [[t0, startLL[0], startLL[1]]];
      let j = ptr;
      while (j < cleanPts.length && cleanPts[j][0] <= t1 + 30) {
        const p = cleanPts[j];
        rawTrack.push([Math.max(t0, Math.min(t1, p[0])), p[1], p[2]]);
        j++;
      }
      rawTrack.push([t1, endLL[0], endLL[1]]);

      const track = [rawTrack[0]];
      for (let i = 1; i < rawTrack.length - 1; i++) {
        const prev = track[track.length - 1];
        const cur = rawTrack[i];
        if (cur[0] <= prev[0]) continue;
        const distM = haversineKm(prev[1], prev[2], cur[1], cur[2]) * 1000;
        if (distM >= 15 || (cur[0] - prev[0] >= 180 && distM >= 4)) track.push(cur);
      }
      const last = rawTrack[rawTrack.length - 1];
      if (last[0] > track[track.length - 1][0]) track.push(last);
      else track[track.length - 1] = last;

      const ptsFlat = [];
      for (let i = 0; i < track.length; i++) {
        ptsFlat.push(track[i][0] - t0, round5(track[i][1]), round5(track[i][2]));
      }

      trips.push({
        t0, t1, m, d,
        fc: nearestCity(startLL[0], startLL[1]),
        tc: nearestCity(endLL[0], endLL[1]),
        p: ptsFlat
      });
    }

    const placeMap = new Map();
    const pidSuffixMap = new Map();
    const places = [];
    const visits = [];

    const visitSegs = segs
      .filter(s => s.visit && s.visit.topCandidate?.placeLocation?.latLng)
      .sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));

    for (const s of visitSegs) {
      const tc = s.visit.topCandidate;
      const ll = parseLatLngStr(tc.placeLocation.latLng);
      if (!ll) continue;
      const t0 = Math.round(Date.parse(s.startTime) / 1000);
      const t1 = Math.round(Date.parse(s.endTime) / 1000);
      if (isNaN(t0) || isNaN(t1)) continue;

      const pid = tc.placeId || `${round5(ll[0])},${round5(ll[1])}`;
      const semType = tc.semanticType === 'INFERRED_HOME' ? 'home'
        : tc.semanticType === 'INFERRED_WORK' ? 'work' : 'other';

      let idx = placeMap.get(pid);
      if (idx === undefined) {
        idx = places.length;
        placeMap.set(pid, idx);
        if (pid.length >= 11) pidSuffixMap.set(pid.slice(-11), idx);
        places.push({
          lat: round5(ll[0]),
          lng: round5(ll[1]),
          type: semType,
          city: nearestCity(ll[0], ll[1]),
          count: 0,
          mins: 0
        });
      } else if (places[idx].type === 'other' && semType !== 'other') {
        places[idx].type = semType;
      }
      places[idx].count++;
      places[idx].mins += Math.max(0, Math.round((t1 - t0) / 60));
      visits.push([t0, t1, idx]);
    }

    const memories = [];
    for (const s of segs) {
      if (!s.timelineMemory?.trip) continue;
      const tm = s.timelineMemory.trip;
      const t0 = Math.round(Date.parse(s.startTime) / 1000);
      const t1 = Math.round(Date.parse(s.endTime) / 1000);
      const dests = (tm.destinations || []).map(d => {
        const pid = d.identifier?.placeId || '';
        const idx = placeMap.get(pid) ?? (pid.length >= 11 ? pidSuffixMap.get(pid.slice(-11)) : undefined);
        return idx !== undefined ? places[idx] : null;
      }).filter(Boolean);

      const windowTrips = trips.filter(tr => tr.t0 >= t0 - 3600 && tr.t1 <= t1 + 3600);
      const totalKm = Math.round(windowTrips.reduce((acc, tr) => acc + tr.d, 0) / 100) / 10;
      const cities = [...new Set(dests.map(d => d.city).filter(Boolean))];
      memories.push({
        t0, t1,
        kmFromOrigin: Math.round(tm.distanceFromOriginKms || 0),
        totalKm,
        label: cities.length ? cities.join(' → ') : `${Math.round(tm.distanceFromOriginKms || 0)} km Trip`,
        lat: dests[0]?.lat || windowTrips[0]?.p?.[1] || 0,
        lng: dests[0]?.lng || windowTrips[0]?.p?.[2] || 0
      });
    }

    return finalizePayload({ trips, places, visits, memories, tzOffsetMinutes: detectTimezone(tzSamples) });
  }

  // Parse legacy Google Takeout Semantic Location History (timelineObjects)
  function parseTimelineObjects(objs) {
    const trips = [];
    const placeMap = new Map();
    const places = [];
    const visits = [];
    const tzSamples = [];

    for (const obj of objs) {
      if (obj.activitySegment) {
        const a = obj.activitySegment;
        const t0 = legacyEpochSec(a.duration, 'start');
        const t1 = legacyEpochSec(a.duration, 'end');
        if (isNaN(t0) || isNaN(t1) || t1 <= t0) continue;
        if (a.duration?.startTimestamp) tzSamples.push(parseTzMinutes(a.duration.startTimestamp, null));

        const sLat = (a.startLocation?.latitudeE7 ?? NaN) / 1e7;
        const sLng = (a.startLocation?.longitudeE7 ?? NaN) / 1e7;
        const eLat = (a.endLocation?.latitudeE7 ?? NaN) / 1e7;
        const eLng = (a.endLocation?.longitudeE7 ?? NaN) / 1e7;
        if (!isFinite(sLat) || !isFinite(eLat)) continue;

        const m = mapMode(a.activityType || a.activities?.[0]?.activityType);
        const d = Math.round(a.distance || haversineKm(sLat, sLng, eLat, eLng) * 1000);
        if (d <= 0) continue;

        const track = [[t0, sLat, sLng]];
        const rawWaypoints = a.waypointPath?.waypoints || [];
        for (let i = 0; i < rawWaypoints.length; i++) {
          const wp = rawWaypoints[i];
          const frac = (i + 1) / (rawWaypoints.length + 1);
          track.push([Math.round(t0 + frac * (t1 - t0)), wp.latE7 / 1e7, wp.lngE7 / 1e7]);
        }
        track.push([t1, eLat, eLng]);

        const ptsFlat = [];
        for (const pt of track) ptsFlat.push(pt[0] - t0, round5(pt[1]), round5(pt[2]));
        trips.push({ t0, t1, m, d, fc: nearestCity(sLat, sLng), tc: nearestCity(eLat, eLng), p: ptsFlat });
      } else if (obj.placeVisit) {
        const v = obj.placeVisit;
        const loc = v.location;
        if (!loc || !isFinite(loc.latitudeE7) || !isFinite(loc.longitudeE7)) continue;
        const lat = round5(loc.latitudeE7 / 1e7);
        const lng = round5(loc.longitudeE7 / 1e7);
        const t0 = legacyEpochSec(v.duration, 'start');
        const t1 = legacyEpochSec(v.duration, 'end');
        if (isNaN(t0) || isNaN(t1)) continue;

        const pid = loc.placeId || `${lat},${lng}`;
        const semType = loc.semanticType === 'TYPE_HOME' ? 'home'
          : loc.semanticType === 'TYPE_WORK' ? 'work' : 'other';
        let idx = placeMap.get(pid);
        if (idx === undefined) {
          idx = places.length;
          placeMap.set(pid, idx);
          places.push({
            lat, lng, type: semType,
            city: loc.name || nearestCity(lat, lng),
            count: 0, mins: 0
          });
        }
        places[idx].count++;
        places[idx].mins += Math.max(0, Math.round((t1 - t0) / 60));
        visits.push([t0, t1, idx]);
      }
    }
    return finalizePayload({ trips, places, visits, memories: [], tzOffsetMinutes: detectTimezone(tzSamples) });
  }

  function parseTimelineJSON(raw) {
    if (!raw || typeof raw !== 'object') {
      throw new Error('This file does not look like a valid JSON object.');
    }
    if (Array.isArray(raw.semanticSegments)) {
      return parseSemanticSegments(raw.semanticSegments);
    }
    if (Array.isArray(raw.timelineObjects)) {
      return parseTimelineObjects(raw.timelineObjects);
    }
    throw new Error('Unrecognized format. Please upload Google Maps Timeline.json (semanticSegments) or Semantic Location History (timelineObjects).');
  }

  // Generate a 100% synthetic European demo year (zero personal data exposed!)
  function generateDemoTimeline() {
    const hubs = {
      lisbon: [38.7223, -9.1393, 'Lisbon'],
      porto: [41.1579, -8.6291, 'Porto'],
      madrid: [40.4168, -3.7038, 'Madrid'],
      seville: [37.3891, -5.9845, 'Seville'],
      barcelona: [41.3874, 2.1686, 'Barcelona'],
      nice: [43.7102, 7.2620, 'Nice'],
      lyon: [45.7640, 4.8357, 'Lyon'],
      paris: [48.8566, 2.3522, 'Paris'],
      brussels: [50.8503, 4.3517, 'Brussels'],
      amsterdam: [52.3676, 4.9041, 'Amsterdam'],
      zurich: [47.3769, 8.5417, 'Zurich'],
      milan: [45.4642, 9.1900, 'Milan'],
      venice: [45.4408, 12.3155, 'Venice'],
      florence: [43.7696, 11.2558, 'Florence'],
      rome: [41.9028, 12.4964, 'Rome'],
      munich: [48.1351, 11.5820, 'Munich'],
      vienna: [48.2082, 16.3738, 'Vienna'],
      prague: [50.0755, 14.4378, 'Prague'],
      berlin: [52.5200, 13.4050, 'Berlin'],
      london: [51.5072, -0.1276, 'London']
    };

    const legs = [
      ['2026-01-10T08:00:00Z', 'lisbon', 'porto', 3, 315],
      ['2026-01-12T10:00:00Z', 'porto', 'lisbon', 0, 312],
      ['2026-02-06T09:00:00Z', 'lisbon', 'seville', 0, 460],
      ['2026-02-08T11:00:00Z', 'seville', 'madrid', 3, 530],
      ['2026-02-11T15:00:00Z', 'madrid', 'lisbon', 6, 505],
      ['2026-03-18T08:30:00Z', 'lisbon', 'barcelona', 6, 1005],
      ['2026-03-21T09:00:00Z', 'barcelona', 'nice', 0, 665],
      ['2026-03-23T10:00:00Z', 'nice', 'milan', 0, 320],
      ['2026-03-26T16:00:00Z', 'milan', 'lisbon', 6, 1680],
      ['2026-04-14T07:30:00Z', 'lisbon', 'london', 6, 1585],
      ['2026-04-18T11:00:00Z', 'london', 'paris', 3, 460],
      ['2026-04-20T14:00:00Z', 'paris', 'brussels', 3, 315],
      ['2026-04-22T09:00:00Z', 'brussels', 'amsterdam', 3, 210],
      ['2026-04-25T17:00:00Z', 'amsterdam', 'lisbon', 6, 1865],
      ['2026-05-16T08:00:00Z', 'lisbon', 'madrid', 0, 625],
      ['2026-05-18T09:00:00Z', 'madrid', 'barcelona', 3, 620],
      ['2026-05-20T10:00:00Z', 'barcelona', 'lyon', 0, 640],
      ['2026-05-22T09:00:00Z', 'lyon', 'paris', 3, 465],
      ['2026-05-25T18:00:00Z', 'paris', 'lisbon', 6, 1455],
      ['2026-06-21T08:30:00Z', 'lisbon', 'zurich', 6, 1720],
      ['2026-06-23T09:00:00Z', 'zurich', 'munich', 3, 315],
      ['2026-06-25T10:00:00Z', 'munich', 'prague', 2, 385],
      ['2026-06-28T09:00:00Z', 'prague', 'berlin', 3, 350],
      ['2026-07-02T17:00:00Z', 'berlin', 'lisbon', 6, 2310],
      ['2026-08-12T08:00:00Z', 'lisbon', 'rome', 6, 1860],
      ['2026-08-15T09:30:00Z', 'rome', 'florence', 3, 280],
      ['2026-08-17T10:00:00Z', 'florence', 'venice', 3, 260],
      ['2026-08-19T11:00:00Z', 'venice', 'milan', 0, 280],
      ['2026-08-22T15:00:00Z', 'milan', 'zurich', 3, 315],
      ['2026-08-25T18:00:00Z', 'zurich', 'lisbon', 6, 1720],
      ['2026-09-14T09:00:00Z', 'lisbon', 'porto', 1, 318],
      ['2026-09-16T11:00:00Z', 'porto', 'lisbon', 1, 318],
      ['2026-10-08T08:00:00Z', 'lisbon', 'vienna', 6, 2295],
      ['2026-10-11T09:00:00Z', 'vienna', 'prague', 3, 330],
      ['2026-10-13T10:00:00Z', 'prague', 'munich', 0, 380],
      ['2026-10-16T17:00:00Z', 'munich', 'lisbon', 6, 1960],
      ['2026-11-12T09:00:00Z', 'lisbon', 'madrid', 0, 625],
      ['2026-11-14T15:00:00Z', 'madrid', 'lisbon', 0, 625],
      ['2026-12-05T08:30:00Z', 'lisbon', 'paris', 6, 1455],
      ['2026-12-09T18:00:00Z', 'paris', 'lisbon', 6, 1455]
    ];

    const places = [];
    const placeIdx = {};
    for (const [k, v] of Object.entries(hubs)) {
      placeIdx[k] = places.length;
      places.push({ lat: v[0], lng: v[1], type: k === 'lisbon' ? 'home' : k === 'porto' ? 'work' : 'other', city: v[2], count: 0, mins: 0 });
    }

    const trips = [];
    const visits = [];
    const memories = [];
    const jitter = (n) => Math.sin(n * 12.9898) * 0.015;

    // Sprinkle realistic local Lisbon commutes/walks between big trips
    for (let day = 3; day < 355; day += 4) {
      const baseT = Math.round(Date.UTC(2026, 0, day, 8, 30) / 1000);
      const mode = day % 12 === 0 ? 4 : day % 8 === 0 ? 5 : 1;
      const d = mode === 4 ? 2800 : mode === 5 ? 8400 : 12500;
      const la0 = hubs.lisbon[0] + jitter(day) * 0.5;
      const ln0 = hubs.lisbon[1] + jitter(day + 7) * 0.5;
      const la1 = la0 + jitter(day + 19) * 1.4;
      const ln1 = ln0 + jitter(day + 23) * 1.8;
      trips.push({
        t0: baseT, t1: baseT + 1800, m: mode, d, fc: 'Lisbon', tc: 'Lisbon',
        p: [0, round5(la0), round5(ln0), 900, round5((la0 + la1) / 2 + 0.008), round5((ln0 + ln1) / 2 - 0.008), 1800, round5(la1), round5(ln1)]
      });
    }

    legs.forEach(([iso, fromK, toK, mode, km], idx) => {
      const f = hubs[fromK], t = hubs[toK];
      const t0 = Math.round(Date.parse(iso) / 1000);
      const dur = mode === 6 ? Math.round((km / 760) * 3600 + 1800) : Math.round((km / 88) * 3600);
      const t1 = t0 + dur;
      const steps = mode === 6 ? 18 : 10;
      const ptsFlat = [];
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const arc = mode === 6 ? Math.sin(u * Math.PI) * Math.min(2.2, km / 900) : Math.sin(u * Math.PI) * 0.14 * (idx % 2 === 0 ? 1 : -1);
        ptsFlat.push(
          Math.round(u * dur),
          round5(f[0] + (t[0] - f[0]) * u + arc),
          round5(f[1] + (t[1] - f[1]) * u - arc * 0.35)
        );
      }
      trips.push({ t0, t1, m: mode, d: km * 1000, fc: f[2], tc: t[2], p: ptsFlat });

      const pI = placeIdx[toK];
      places[pI].count++;
      places[pI].mins += 1200;
      visits.push([t1, t1 + 72000, pI]);

      if (km >= 450 && toK !== 'lisbon') {
        memories.push({
          t0, t1: t1 + 86400,
          kmFromOrigin: km,
          totalKm: km,
          label: `${t[2]} Escape`,
          lat: t[0], lng: t[1]
        });
      }
    });

    // Give home baseline visit
    places[placeIdx.lisbon].count += 28;
    places[placeIdx.lisbon].mins += 90000;
    visits.push([Math.round(Date.UTC(2026, 0, 1, 0, 0) / 1000), Math.round(Date.UTC(2026, 0, 2, 0, 0) / 1000), placeIdx.lisbon]);

    return finalizePayload({ trips, places, visits, memories, tzOffsetMinutes: 0 });
  }

  window.TimelineParser = {
    MODES,
    parseTimelineJSON,
    generateDemoTimeline,
    haversineKm,
    nearestCity
  };
})();
