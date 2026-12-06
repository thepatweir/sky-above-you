/* NOAA SWPC OVATION aurora nowcast/30-min forecast: [longitude 0..359, latitude -90..90, probability %]. */
(function (S) {
  const URL = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json';
  const REFRESH_MS = 5 * 60000;
  const state = { grid: null, obsTime: null, fcTime: null, ok: false, timer: null, onUpdate: null, getObs: null };
  S.aurora = state;

  const key = (lon, lat) => ((Math.round(lon) % 360 + 360) % 360) * 1000 + (Math.round(lat) + 90);
  state.at = (lat, lon) => {
    if (!state.grid) return null;
    const v = state.grid.get(key(lon, S.clamp(lat, -90, 90)));
    return v == null ? null : v;
  };
  // Probability on the northern horizon: max of the 5 degrees of latitude north of the observer.
  state.northMax = (lat, lon) => {
    let m = 0; for (let d = 0; d <= 5; d++) m = Math.max(m, state.at(lat + d, lon) || 0); return m;
  };
  state.status = p => p == null ? 'unknown' : p < 5 ? 'Quiet' : p < 15 ? 'Slight chance' : p < 40 ? 'Possible' : p < 70 ? 'Likely' : 'Very likely';

  async function load() {
    try {
      const r = await S.fetchWithTimeout(URL, 30000);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const g = new Map();
      for (const [lon, lat, a] of j.coordinates) g.set(key(lon, lat), a);
      state.grid = g; state.obsTime = new Date(j['Observation Time']); state.fcTime = new Date(j['Forecast Time']); state.ok = true;
      S.setStatus('aur-status', 'NOAA SWPC live · fetched ' + S.fmtTimeS(new Date()), 'ok');
    } catch (e) {
      state.ok = false;
      S.setStatus('aur-status', 'NOAA SWPC unavailable (' + e.message + '). Retrying shortly.', 'err');
    }
    state.onUpdate && state.onUpdate();
    clearTimeout(state.timer); state.timer = setTimeout(load, state.ok ? REFRESH_MS : 60000);
  }
  state.start = onUpdate => { state.onUpdate = onUpdate; load(); };
})(window.SKY);
