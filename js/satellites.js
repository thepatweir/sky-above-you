/* "Spot the Station"-style visible passes, computed client-side with satellite.js from CelesTrak TLEs. */
(function (S) {
  const SATS = [
    { cat: 25544, name: 'ISS', color: '#6ee7ff' },
    { cat: 48274, name: 'Tiangong (CSS)', color: '#ffa8f0' },
    { cat: 20580, name: 'Hubble', color: '#b8ff9c' },
  ];
  const TLE_TTL = 2 * 3600e3;      // CelesTrak asks clients not to hammer it; elements change slowly
  const HORIZON_DAYS = 7, STEP_S = 20, MIN_VISIBLE_EL = 10;
  const state = { sats: [], passes: [], ok: false, usedCache: false, onUpdate: null, getObs: null, computedFor: null };
  S.satellites = state;

  async function loadTLE(s) {
    const k = 'sky-tle-' + s.cat;
    try {
      const c = JSON.parse(localStorage.getItem(k) || 'null');
      if (c && Date.now() - c.t < TLE_TTL) return { ...s, l1: c.l1, l2: c.l2, fetched: new Date(c.t) };
    } catch (_) {}
    try {
      const r = await S.fetchWithTimeout(`https://celestrak.org/NORAD/elements/gp.php?CATNR=${s.cat}&FORMAT=tle`, 15000);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const lines = (await r.text()).trim().split(/\r?\n/).map(x => x.trim());
      if (lines.length < 3 || !lines[1].startsWith('1 ')) throw new Error('unexpected TLE response');
      try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), l1: lines[1], l2: lines[2] })); } catch (_) {}
      return { ...s, l1: lines[1], l2: lines[2], fetched: new Date() };
    } catch (e) {
      try { // stale cache is better than nothing
        const c = JSON.parse(localStorage.getItem(k) || 'null');
        if (c) { state.usedCache = true; return { ...s, l1: c.l1, l2: c.l2, fetched: new Date(c.t), stale: true }; }
      } catch (_) {}
      return { ...s, error: e.message };
    }
  }

  // Low-precision sun direction in ECI (good to ~1 deg: plenty for twilight / shadow tests).
  function sunEci(date) {
    const n = date.getTime() / 864e5 + 2440587.5 - 2451545.0;
    const L = S.rad((280.460 + 0.9856474 * n) % 360), g = S.rad((357.528 + 0.9856003 * n) % 360);
    const lam = L + S.rad(1.915) * Math.sin(g) + S.rad(0.020) * Math.sin(2 * g);
    const eps = S.rad(23.439 - 4e-7 * n);
    const AU = 149597870.7;
    return { x: AU * Math.cos(lam), y: AU * Math.cos(eps) * Math.sin(lam), z: AU * Math.sin(eps) * Math.sin(lam) };
  }
  function sunElevation(date, gd, gmst) {
    const ecf = satellite.eciToEcf(sunEci(date), gmst);
    return S.deg(satellite.ecfToLookAngles(gd, ecf).elevation);
  }
  function sunlit(pos, sun) { // cylindrical Earth shadow
    const sm = Math.hypot(sun.x, sun.y, sun.z), ux = sun.x / sm, uy = sun.y / sm, uz = sun.z / sm;
    const dot = pos.x * ux + pos.y * uy + pos.z * uz;
    if (dot > 0) return true;
    const px = pos.x - dot * ux, py = pos.y - dot * uy, pz = pos.z - dot * uz;
    return Math.hypot(px, py, pz) > 6371;
  }

  state._sunElevationAt = (date, obs) => { const gd = { latitude: S.rad(obs.lat), longitude: S.rad(obs.lon), height: 0.05 }; return sunElevation(date, gd, satellite.gstime(date)); }; // exposed for testing

  function look(satrec, date, gd) {
    const pv = satellite.propagate(satrec, date);
    if (!pv.position) return null;
    const gmst = satellite.gstime(date);
    const la = satellite.ecfToLookAngles(gd, satellite.eciToEcf(pv.position, gmst));
    return { az: (S.deg(la.azimuth) + 360) % 360, el: S.deg(la.elevation), range: la.rangeSat, eci: pv.position, gmst };
  }
  state.lookNow = (s, date, obs) => {
    const gd = { latitude: S.rad(obs.lat), longitude: S.rad(obs.lon), height: 0.05 };
    return look(s.satrec, date, gd);
  };

  function computePasses(obs, start) {
    const gd = { latitude: S.rad(obs.lat), longitude: S.rad(obs.lon), height: 0.05 };
    const out = [], end = start.getTime() + HORIZON_DAYS * 864e5;
    for (const s of state.sats) {
      if (!s.satrec) continue;
      let cur = null;
      for (let t = start.getTime() - 5 * 60000; t <= end; t += STEP_S * 1000) {
        const d = new Date(t), L = look(s.satrec, d, gd);
        if (!L) { cur = null; continue; }
        if (L.el > 0) {
          const dark = sunElevation(d, gd, L.gmst) < -6, lit = sunlit(L.eci, sunEci(d));
          const vis = L.el >= 0 && dark && lit;
          if (!cur) cur = { sat: s, rise: d, pts: [], maxEl: 0, visEl: 0, peak: d };
          cur.pts.push({ t: d, az: L.az, el: L.el, vis });
          if (L.el > cur.maxEl) { cur.maxEl = L.el; cur.peak = d; cur.peakAz = L.az; }
          if (vis && L.el > cur.visEl) cur.visEl = L.el;
          cur.set = d; cur.setAz = L.az;
        } else if (cur) { cur.riseAz = cur.pts[0].az; out.push(cur); cur = null; }
      }
      // ignore a pass still in progress at the horizon edge of our window
    }
    for (const p of out) { p.riseAz = p.pts[0].az; p.visible = p.visEl >= MIN_VISIBLE_EL; }
    return out.filter(p => p.set.getTime() > start.getTime() && p.maxEl >= 5).sort((a, b) => a.rise - b.rise);
  }

  state.recompute = () => {
    if (!state.getObs) return;
    const obs = state.getObs();
    if (!state.sats.some(s => s.satrec)) return;
    state.passes = computePasses(obs, new Date());
    state.computedFor = { lat: obs.lat, lon: obs.lon, at: Date.now() };
    state.onUpdate && state.onUpdate();
  };

  state.start = async (getObs, onUpdate) => {
    state.getObs = getObs; state.onUpdate = onUpdate;
    if (typeof satellite === 'undefined') {
      S.setStatus('sat-status', 'satellite.js failed to load from the CDN, so passes cannot be computed.', 'err'); onUpdate(); return;
    }
    state.sats = await Promise.all(SATS.map(loadTLE));
    for (const s of state.sats) if (s.l1) s.satrec = satellite.twoline2satrec(s.l1, s.l2);
    const good = state.sats.filter(s => s.satrec);
    state.ok = good.length > 0;
    if (!state.ok) {
      S.setStatus('sat-status', 'CelesTrak unavailable (' + (state.sats[0] && state.sats[0].error) + '). No pass predictions right now.', 'err');
      onUpdate(); return;
    }
    const oldest = new Date(Math.min(...good.map(s => s.fetched.getTime())));
    S.setStatus('sat-status', (state.usedCache ? 'CelesTrak unreachable; using cached elements from ' : 'CelesTrak elements fetched ') + S.fmtTime(oldest) +
      ' · ' + good.length + '/' + SATS.length + ' objects', state.usedCache ? 'err' : 'ok');
    state.recompute();
    setInterval(state.recompute, 10 * 60000); // roll the window forward
  };
})(window.SKY);
