/* Shared helpers. Everything hangs off window.SKY (no build step, no modules). */
window.SKY = window.SKY || {};
(function (S) {
  const KM_PER_DEG_LAT = 110.574, KM_PER_DEG_LON_EQ = 111.320;
  S.rad = d => d * Math.PI / 180;
  S.deg = r => r * 180 / Math.PI;
  S.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  S.$ = id => document.getElementById(id);

  // Local flat-earth offset in km (east, north) of (lat,lon) from the observer. Fine within a few hundred km.
  S.offsetKm = (obs, lat, lon) => {
    let dLon = lon - obs.lon;
    if (dLon > 180) dLon -= 360; if (dLon < -180) dLon += 360;
    return { e: dLon * KM_PER_DEG_LON_EQ * Math.cos(S.rad(obs.lat)), n: (lat - obs.lat) * KM_PER_DEG_LAT };
  };

  S.fmtTime = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  S.fmtTimeS = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  S.fmtDay = d => {
    const t = new Date(), same = d.toDateString() === t.toDateString();
    const tm = new Date(t.getTime() + 864e5), tom = d.toDateString() === tm.toDateString();
    return same ? 'today' : tom ? 'tomorrow' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  };
  S.compass = az => ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(((az % 360) + 360) % 360 / 22.5) % 16];

  S.setStatus = (id, text, cls) => { const el = S.$(id); el.textContent = text; el.className = 'status' + (cls ? ' ' + cls : ''); };

  S.fetchWithTimeout = async (url, ms = 15000) => {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
    try { return await fetch(url, { signal: c.signal }); } finally { clearTimeout(t); }
  };
})(window.SKY);
