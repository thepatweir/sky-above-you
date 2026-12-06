/* Live aircraft from the OpenSky Network anonymous REST API, with heading-based dead reckoning between polls. */
(function (S) {
  const POLL_MS = 30000;          // anonymous OpenSky quota is small (~400 credits/day), so don't go faster
  const BACKOFF_MS = 5 * 60000;   // after a 429 / failure
  const HALF_LAT = 1.5;           // bounding box: +/-1.5 deg latitude, longitude widened by 1/cos(lat)
  const state = { list: [], fetchedAt: null, ok: false, timer: null, demo: false, getObs: null, onUpdate: null };
  S.aircraft = state;

  function bbox(o) {
    const dLon = HALF_LAT / Math.max(0.2, Math.cos(S.rad(o.lat)));
    return { lamin: o.lat - HALF_LAT, lamax: o.lat + HALF_LAT, lomin: o.lon - dLon, lomax: o.lon + dLon };
  }

  function parseState(s) {
    // https://openskynetwork.github.io/opensky-api/rest.html#all-state-vectors
    if (s[6] == null || s[5] == null || s[8]) return null; // no position or on the ground
    return {
      id: s[0], callsign: (s[1] || '').trim() || s[0], country: s[2],
      lat: s[6], lon: s[5], alt: s[13] != null ? s[13] : s[7],  // metres
      vel: s[9] || 0, track: s[10] || 0, vrate: s[11] || 0,
      t0: (s[3] || s[4] || Date.now() / 1000) * 1000,
    };
  }

  // Dead-reckoned position at time `now` (ms)
  state.positionAt = (a, now) => {
    const dt = Math.min(120, Math.max(0, (now - a.t0) / 1000)); // cap extrapolation at 2 min
    const d = a.vel * dt / 1000; // km
    const brg = S.rad(a.track);
    const dLat = d * Math.cos(brg) / 110.574;
    const dLon = d * Math.sin(brg) / (111.320 * Math.cos(S.rad(a.lat)));
    return { lat: a.lat + dLat, lon: a.lon + dLon };
  };

  function demoFleet(o) {
    // Clearly labelled synthetic traffic for UI testing (?demo=1). Never used unless asked for.
    const now = Date.now(), seeds = [
      ['DEMO101', 8, 55, 250, 10500, 95], ['DEMO202', 22, 200, 230, 11800, 310], ['DEMO303', 41, 330, 210, 9100, 150],
      ['DEMO404', 60, 120, 120, 3000, 270], ['DEMO505', 85, 20, 240, 12200, 215], ['DEMO606', 95, 260, 190, 7600, 40],
      ['DEMO707', 33, 75, 80, 1500, 0], ['DEMO808', 70, 160, 245, 11200, 335]];
    return seeds.map(([cs, km, brg, vel, alt, track], i) => {
      const lat = o.lat + km * Math.cos(S.rad(brg)) / 110.574;
      const lon = o.lon + km * Math.sin(S.rad(brg)) / (111.320 * Math.cos(S.rad(o.lat)));
      return { id: 'demo' + i, callsign: cs, country: 'demo', lat, lon, alt, vel, track, vrate: 0, t0: now };
    });
  }

  async function poll() {
    const o = state.getObs(); let next = POLL_MS;
    if (state.demo) {
      state.list = demoFleet(o); state.fetchedAt = new Date(); state.ok = true;
      S.setStatus('ac-status', 'DEMO MODE: synthetic aircraft, not real traffic (?demo=1).', 'err');
    } else if (document.hidden) {
      next = 5000; // paused while the tab is hidden; check again shortly
    } else {
      const b = bbox(o);
      const base = (new URLSearchParams(location.search).get('opensky') || 'https://opensky-network.org/api/states/all').replace(/\?.*$/, '');
      const url = `${base}?lamin=${b.lamin.toFixed(3)}&lomin=${b.lomin.toFixed(3)}&lamax=${b.lamax.toFixed(3)}&lomax=${b.lomax.toFixed(3)}`;
      try {
        const r = await S.fetchWithTimeout(url, 20000);
        if (r.status === 429) throw new Error('rate limited (HTTP 429): anonymous OpenSky quota used up');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        state.list = (j.states || []).map(parseState).filter(Boolean);
        state.fetchedAt = new Date(); state.ok = true;
        S.setStatus('ac-status', 'OpenSky live · updated ' + S.fmtTimeS(state.fetchedAt), 'ok');
      } catch (e) {
        state.ok = false; next = BACKOFF_MS;
        const hint = e.name === 'AbortError' ? 'request timed out'
          : /Failed to fetch|NetworkError|Load failed/i.test(e.message) ? 'the browser could not read the response (OpenSky only allows CORS from opensky-network.org, or the network blocked it)' : e.message;
        S.setStatus('ac-status', 'Live aircraft unavailable: ' + hint + '. Retrying in ' + Math.round(next / 60000) + ' min. Satellites and aurora still work. Add ?demo=1 to preview with synthetic traffic.', 'err');
      }
    }
    state.onUpdate && state.onUpdate();
    clearTimeout(state.timer); state.timer = setTimeout(poll, next);
  }

  state.start = (getObs, onUpdate, demo) => { state.getObs = getObs; state.onUpdate = onUpdate; state.demo = !!demo; poll(); };
  state.refresh = () => { if (!state.getObs) return; state.list = []; state.fetchedAt = null; poll(); }; // e.g. after the location changes
})(window.SKY);
