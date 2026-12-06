/* Sky Above You: location handling, canvas rendering and the data panel. */
(function (S) {
  const $ = S.$;
  const VANCOUVER = { lat: 49.28, lon: -123.12 };
  const RANGE_KM = 150;          // aircraft plot radius
  const obs = { ...VANCOUVER, source: 'default' };
  const params = new URLSearchParams(location.search);
  const getObs = () => obs;

  // ---------- location ----------
  function labelFor(o) {
    const name = Math.abs(o.lat - VANCOUVER.lat) < 0.02 && Math.abs(o.lon - VANCOUVER.lon) < 0.02 ? 'Vancouver, BC · ' : '';
    return `${name}${Math.abs(o.lat).toFixed(3)}°${o.lat >= 0 ? 'N' : 'S'}, ${Math.abs(o.lon).toFixed(3)}°${o.lon >= 0 ? 'E' : 'W'}`;
  }
  function setLocation(lat, lon, source, push) {
    obs.lat = S.clamp(lat, -90, 90); obs.lon = ((lon + 540) % 360) - 180; obs.source = source;
    $('lat').value = obs.lat.toFixed(4); $('lon').value = obs.lon.toFixed(4);
    $('loc-label').textContent = labelFor(obs);
    $('loc-note').textContent = { url: 'From URL parameters.', geo: 'Detected from your device.', manual: 'Set manually.', default: 'Default (Vancouver). Use "Use my location" for yours.' }[source] || '';
    if (push) { const u = new URL(location.href); u.searchParams.set('lat', obs.lat.toFixed(4)); u.searchParams.set('lon', obs.lon.toFixed(4)); history.replaceState(null, '', u); }
    rebuildAurora(); S.aircraft.refresh(); S.satellites.recompute && S.satellites.recompute();
  }
  function useGeolocation(auto) {
    if (!navigator.geolocation) { $('loc-note').textContent = 'Geolocation not available; using ' + labelFor(obs) + '.'; return; }
    $('loc-note').textContent = 'Asking your device for its location…';
    navigator.geolocation.getCurrentPosition(
      p => setLocation(p.coords.latitude, p.coords.longitude, 'geo', true),
      e => { $('loc-note').textContent = (auto ? 'Location not shared' : 'Could not get location') + ' (' + e.message + '). Using ' + labelFor(obs) + '.'; },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  }
  $('loc-form').addEventListener('submit', e => {
    e.preventDefault(); const la = parseFloat($('lat').value), lo = parseFloat($('lon').value);
    if (isFinite(la) && isFinite(lo)) setLocation(la, lo, 'manual', true);
  });
  $('geo').addEventListener('click', () => useGeolocation(false));
  $('van').addEventListener('click', () => setLocation(VANCOUVER.lat, VANCOUVER.lon, 'manual', true));

  // ---------- canvas ----------
  const cv = $('sky'), ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, cx = 0, cy = 0, R = 0;
  const stars = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.1 + .2, p: Math.random() * 6.28, s: .4 + Math.random() * 1.5 }));
  const hits = []; // screen positions for hover
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1); W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const panelW = W > 700 ? 330 + 28 : 0;
    cx = (W - panelW) / 2; cy = H / 2 + 14; R = Math.max(80, Math.min(cx - 24, H / 2 - 44));
    if (W <= 700) { cx = W / 2; cy = (H * .52) / 2 + 60; R = Math.max(80, Math.min(W / 2 - 16, H * .26 - 20)); }
  }
  addEventListener('resize', resize);

  // aurora band: tiny offscreen canvas, scaled up with smoothing for a soft glow
  const AUR_COLS = 64, AUR_ROWS = 48, aurCv = document.createElement('canvas'); aurCv.width = AUR_COLS; aurCv.height = AUR_ROWS;
  let aurLevel = 0.04, aurLocal = null;
  function rebuildAurora() {
    const A = S.aurora; aurLocal = A.ok ? A.at(obs.lat, obs.lon) : null;
    const g = aurCv.getContext('2d'); g.clearRect(0, 0, AUR_COLS, AUR_ROWS);
    for (let i = 0; i < AUR_COLS; i++) {
      const lonOff = (i / (AUR_COLS - 1) - .5) * 80;           // x axis spans +/-40 deg of longitude around you
      const p = A.ok ? A.northMax(obs.lat, obs.lon + lonOff) : 0;
      const a = S.clamp(0.04 + Math.sqrt(p / 60), 0.03, 1);
      const hue = 150 + S.clamp(p / 80, 0, 1) * 150;            // green -> magenta as intensity rises
      const gr = g.createLinearGradient(0, 0, 0, AUR_ROWS);
      gr.addColorStop(0, `hsla(${hue},95%,62%,${a})`); gr.addColorStop(.35, `hsla(${hue - 25},90%,55%,${a * .45})`); gr.addColorStop(1, `hsla(${hue - 40},90%,50%,0)`);
      g.fillStyle = gr; g.fillRect(i, 0, 1, AUR_ROWS);
    }
    aurLevel = aurLocal == null ? 0.04 : S.clamp(0.04 + Math.sqrt(aurLocal / 60), 0.03, 1);
  }

  const proj = {
    air: (e, n) => ({ x: cx + e / RANGE_KM * R, y: cy - n / RANGE_KM * R }),
    sky: (az, el) => { const r = (90 - el) / 90 * R, a = S.rad(az); return { x: cx + r * Math.sin(a), y: cy - r * Math.cos(a) }; },
  };

  function drawDome(t) {
    ctx.save();
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    bg.addColorStop(0, 'rgba(18,30,58,.55)'); bg.addColorStop(1, 'rgba(6,10,22,.25)');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
    ctx.lineWidth = 1;
    // aircraft distance rings (warm), satellite elevation rings (cool)
    ctx.font = '10px system-ui'; ctx.textAlign = 'left';
    for (const km of [50, 100, 150]) {
      ctx.strokeStyle = 'rgba(255,209,102,.14)'; ctx.setLineDash([2, 5]);
      ctx.beginPath(); ctx.arc(cx, cy, km / RANGE_KM * R, 0, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(255,209,102,.4)'; ctx.fillText(km + ' km', cx + 4, cy - km / RANGE_KM * R + 11);
    }
    ctx.setLineDash([]);
    for (const el of [0, 30, 60]) {
      const r = (90 - el) / 90 * R;
      ctx.strokeStyle = el === 0 ? 'rgba(110,231,255,.35)' : 'rgba(110,231,255,.14)';
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
      ctx.fillStyle = 'rgba(110,231,255,.4)'; ctx.textAlign = 'right'; ctx.fillText(el + '°', cx - 4, cy - r + 11);
    }
    ctx.strokeStyle = 'rgba(160,190,230,.1)';
    ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
    ctx.fillStyle = 'rgba(200,215,240,.7)'; ctx.font = '12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('N', cx, cy - R - 8); ctx.fillText('S', cx, cy + R + 16); ctx.fillText('E', cx + R + 12, cy + 4); ctx.fillText('W', cx - R - 12, cy + 4);
    // you
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(cx, cy, 3 + 4 + 2 * Math.sin(t / 700), 0, 7); ctx.stroke();
    ctx.restore();
  }

  function drawAurora(t) {
    const bandH = Math.min(220, H * .28), shimmer = .85 + .15 * Math.sin(t / 1800);
    ctx.save(); ctx.globalAlpha = shimmer; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(aurCv, 0, 0, W, bandH);
    // thin bright edge so low values still read as a deliberate band
    const edge = ctx.createLinearGradient(0, 0, W, 0);
    for (let i = 0; i <= 8; i++) { const p = S.aurora.ok ? S.aurora.northMax(obs.lat, obs.lon + (i / 8 - .5) * 80) : 0; edge.addColorStop(i / 8, `hsla(${150 + S.clamp(p / 80, 0, 1) * 150},95%,65%,${S.clamp(.1 + Math.sqrt(p / 60), .1, 1)})`); }
    ctx.fillStyle = edge; ctx.fillRect(0, 0, W, 3);
    ctx.restore();
  }

  function drawSatellites(now) {
    const Sx = S.satellites; if (!Sx.passes.length) return;
    const all = Sx.passes.filter(p => p.set > now), nextVis = all.find(p => p.visible) || all[0];
    const up = all.slice(0, 3); if (nextVis && !up.includes(nextVis)) up.push(nextVis);
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.font = '11px system-ui';
    for (const p of up) {
      const hi = p === nextVis;
      ctx.beginPath(); p.pts.forEach((q, i) => { const s = proj.sky(q.az, q.el); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
      ctx.strokeStyle = p.sat.color; ctx.globalAlpha = hi ? .95 : .3; ctx.lineWidth = hi ? 2 : 1;
      ctx.setLineDash(p.visible ? [] : [3, 5]); ctx.stroke();
      if (hi) {
        const a = proj.sky(p.pts[0].az, p.pts[0].el), b = proj.sky(p.pts[p.pts.length - 1].az, p.pts[p.pts.length - 1].el);
        ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.fillStyle = p.sat.color;
        ctx.textAlign = 'center'; ctx.fillText('↑ ' + S.fmtTime(p.rise).replace(/ [A-Z]{2,5}$/, ''), a.x, a.y - 6);
        ctx.fillText('↓ ' + S.fmtTime(p.set).replace(/ [A-Z]{2,5}$/, ''), b.x, b.y + 14);
        const pk = p.pts.reduce((m, q) => q.el > m.el ? q : m, p.pts[0]), ps = proj.sky(pk.az, pk.el);
        ctx.beginPath(); ctx.arc(ps.x, ps.y, 3, 0, 7); ctx.fill(); ctx.fillText(p.sat.name + ' ' + Math.round(p.maxEl) + '°', ps.x, ps.y - 8);
      }
    }
    ctx.restore();
    // satellites currently above the horizon
    for (const s of Sx.sats) {
      if (!s.satrec) continue;
      const L = Sx.lookNow(s, now, obs); if (!L || L.el <= 0) continue;
      const q = proj.sky(L.az, L.el);
      ctx.fillStyle = s.color; ctx.shadowColor = s.color; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      ctx.font = '11px system-ui'; ctx.textAlign = 'left'; ctx.fillText(s.name + ' (now)', q.x + 8, q.y + 4);
      hits.push({ x: q.x, y: q.y, text: `${s.name}\nel ${L.el.toFixed(0)}° az ${L.az.toFixed(0)}° ${S.compass(L.az)}` });
    }
  }

  function drawAircraft(now) {
    const A = S.aircraft; hits.length = 0;
    for (const a of A.list) {
      const p = A.positionAt(a, now), o = S.offsetKm(obs, p.lat, p.lon);
      const d = Math.hypot(o.e, o.n); if (d > RANGE_KM * 1.04) continue;
      const q = proj.air(o.e, o.n), brg = S.rad(a.track);
      const dx = Math.sin(brg), dy = -Math.cos(brg), tl = 14 + a.vel / 25;
      const tr = ctx.createLinearGradient(q.x, q.y, q.x - dx * tl, q.y - dy * tl);
      tr.addColorStop(0, 'rgba(255,209,102,.7)'); tr.addColorStop(1, 'rgba(255,209,102,0)');
      ctx.strokeStyle = tr; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - dx * tl, q.y - dy * tl); ctx.stroke();
      ctx.fillStyle = '#ffd166'; ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.arc(q.x, q.y, 2.6, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      a._d = d; a._az = (S.deg(Math.atan2(o.e, o.n)) + 360) % 360;
      hits.push({ x: q.x, y: q.y, text: `${a.callsign}\n${Math.round(a.alt * 3.28084).toLocaleString()} ft · ${Math.round(a.vel * 1.94384)} kt\n${d.toFixed(0)} km ${S.compass(a._az)} · hdg ${Math.round(a.track)}°` });
      if (d < 60) { ctx.fillStyle = 'rgba(255,209,102,.8)'; ctx.font = '10px system-ui'; ctx.textAlign = 'left'; ctx.fillText(a.callsign, q.x + 6, q.y - 5); }
    }
  }

  function frame(t) {
    const now = new Date();
    ctx.clearRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#050914'); g.addColorStop(1, '#02030a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    for (const s of stars) { ctx.globalAlpha = .25 + .5 * (.5 + .5 * Math.sin(t / 1000 * s.s + s.p)); ctx.fillStyle = '#cfe0ff'; ctx.fillRect(s.x * W, s.y * H, s.r, s.r); }
    ctx.globalAlpha = 1;
    drawAurora(t); drawDome(t); drawSatellites(now); drawAircraft(now);
    requestAnimationFrame(frame);
  }

  // ---------- hover ----------
  const tip = $('tip');
  cv.addEventListener('mousemove', e => {
    let best = null, bd = 16;
    for (const h of hits) { const d = Math.hypot(h.x - e.clientX, h.y - e.clientY); if (d < bd) { bd = d; best = h; } }
    if (best) { tip.hidden = false; tip.textContent = best.text; tip.style.left = (e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; } else tip.hidden = true;
  });
  cv.addEventListener('mouseleave', () => tip.hidden = true);

  // ---------- panel ----------
  const passLine = p => `<b>${p.sat.name}</b> ${S.fmtDay(p.rise)} ${S.fmtTime(p.rise)} · max ${Math.round(p.maxEl)}° · ${S.compass(p.riseAz)}→${S.compass(p.setAz)}${p.visible ? '' : ' · not visible'}`;
  function countdown(ms) {
    const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
    return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
  }
  function renderPanel() {
    const now = new Date(); $('clock').textContent = S.fmtTimeS(now);
    // aircraft
    const A = S.aircraft, inRange = A.list.filter(a => a._d != null && a._d <= RANGE_KM * 1.04);
    if (A.ok || A.list.length) {
      $('ac-main').textContent = `${inRange.length || A.list.length} aircraft in the air nearby`;
      const near = A.list.filter(a => a._d != null).sort((a, b) => a._d - b._d)[0];
      $('ac-near').textContent = near ? `Nearest: ${near.callsign} · ${near._d.toFixed(0)} km ${S.compass(near._az)} · ${Math.round(near.alt * 3.28084).toLocaleString()} ft` : '';
    } else { $('ac-main').textContent = A.fetchedAt ? '0 aircraft' : 'No live aircraft data (OpenSky not reachable)'; $('ac-near').textContent = ''; }
    // satellites
    const Sx = S.satellites, up = Sx.passes.filter(p => p.set > now);
    const nowPass = up.find(p => p.rise <= now);
    const nextVis = up.find(p => p.visible && p.rise > now) || up.find(p => p.visible);
    if (Sx.ok && Sx.passes.length) {
      if (nowPass) $('sat-main').textContent = `${nowPass.sat.name} overhead now · max ${Math.round(nowPass.maxEl)}°`;
      else if (nextVis) $('sat-main').innerHTML = `Next visible: <b>${nextVis.sat.name}</b> ${S.fmtDay(nextVis.rise)} ${S.fmtTime(nextVis.rise)} <span class="muted">(in ${countdown(nextVis.rise - now)})</span>`;
      else $('sat-main').textContent = 'No visible passes in the next 7 days';
      const vis = up.filter(p => p.visible), shown = (vis.length ? vis : up).slice(0, 4);
      $('sat-list').innerHTML = (vis.length ? '<li class="dim">Visible passes (dark sky, sunlit satellite, 10°+):</li>' : '<li class="dim">Upcoming passes (none visible this week):</li>') + shown.map(p => `<li class="${p.visible ? '' : 'dim'}">${passLine(p)}</li>`).join('');
    } else if (!Sx.ok) { $('sat-main').textContent = Sx.sats.length ? 'No pass predictions' : 'Loading elements…'; $('sat-list').innerHTML = ''; }
    // aurora
    const Au = S.aurora;
    if (Au.ok) {
      const p = Au.at(obs.lat, obs.lon), n = Au.northMax(obs.lat, obs.lon);
      $('aur-main').innerHTML = `<b>${p == null ? '—' : p + '%'}</b> · ${Au.status(p)}`;
      $('aur-marker').style.left = `calc(${S.clamp(p || 0, 0, 100)}% - 1px)`;
      $('aur-sub').textContent = `Northern horizon (to +5° lat): ${n}% · observed ${S.fmtTime(Au.obsTime)} · forecast for ${S.fmtTime(Au.fcTime)}`;
    } else { $('aur-main').textContent = 'No aurora data'; $('aur-sub').textContent = ''; }
  }

  // ---------- boot ----------
  resize();
  const pl = parseFloat(params.get('lat')), pn = parseFloat(params.get('lon'));
  S.aircraft.onUpdate = renderPanel;
  S.aurora.start(() => { rebuildAurora(); renderPanel(); });
  if (isFinite(pl) && isFinite(pn)) setLocation(pl, pn, 'url', false);
  else { setLocation(VANCOUVER.lat, VANCOUVER.lon, 'default', false); if (!params.has('nogeo')) useGeolocation(true); }
  S.aircraft.start(getObs, renderPanel, params.get('demo') === '1');
  S.satellites.start(getObs, renderPanel);
  setInterval(renderPanel, 1000);
  requestAnimationFrame(frame);
})(window.SKY);
