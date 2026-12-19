// Солнечные часы Harness 3D: одно время UTC для глобуса и всех страниц городов.
// Источник времени: сообщение от родительской страницы {type:'harness-sun-time', t, live}
// или localStorage 'harness-sun-time' (последнее, что выбрали на глобусе), иначе — сейчас.
// live = true: часы идут в реальном времени; false: время зафиксировано пользователем.
//
// Страница города подключает так:
// <script src="sun-clock.js" data-lat="-22.91" data-lon="-43.17" data-tz="-3"
//         data-input="time" data-kind="hour"></script>
// kind="hour": ползунок местного времени (часы, UTC+tz); kind="elev": ползунок высоты Солнца, градусы.
(function () {
  const D2R = Math.PI / 180, KEY = 'harness-sun-time';
  const me = document.currentScript;

  // Подсолнечная точка, упрощённый алгоритм Астрономического альманаха (~0,01°)
  function subsolar(t) {
    const n = t / 864e5 - 10957.5;
    const L = 280.460 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * D2R;
    const lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R, eps = (23.439 - 4e-7 * n) * D2R;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / D2R;
    const lon = ((((ra - (280.46061837 + 360.98564736629 * n)) + 180) % 360) + 360) % 360 - 180;
    return {lon, lat: dec / D2R};
  }
  // Высота и азимут Солнца (азимут от севера по часовой), градусы
  function sunAt(lat, lon, t) {
    const s = subsolar(t), H = (lon - s.lon) * D2R, la = lat * D2R, d = s.lat * D2R;
    const sinE = Math.sin(la) * Math.sin(d) + Math.cos(la) * Math.cos(d) * Math.cos(H);
    const elev = Math.asin(Math.max(-1, Math.min(1, sinE)));
    const az = Math.atan2(-Math.sin(H), Math.tan(d) * Math.cos(la) - Math.sin(la) * Math.cos(H));
    return {elev: elev / D2R, az: ((az / D2R) + 360) % 360};
  }
  // Местное истинное солнечное время, часы: полдень — Солнце на меридиане
  const solarTime = (lon, t) => (((12 + (lon - subsolar(t).lon) / 15) % 24) + 24) % 24;

  let state = {t: Date.now(), live: true, at: Date.now()};
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && isFinite(s.t)) state = s; } catch {}
  const now = () => state.live ? Date.now() + (state.t - state.at) : state.t;
  const subs = new Set();
  function set(t, live) {
    state = {t, live: !!live, at: Date.now()};
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
    subs.forEach(f => f(now()));
  }
  addEventListener('message', e => {
    const d = e.data;
    if (d && d.type === 'harness-sun-time' && isFinite(d.t)) { state = {t: d.t, live: !!d.live, at: Date.now()}; subs.forEach(f => f(now())); }
  });
  addEventListener('storage', e => { if (e.key === KEY) try { state = JSON.parse(e.newValue); subs.forEach(f => f(now())); } catch {} });

  const api = {subsolar, sunAt, solarTime, now, set, get live() { return state.live; }, on: f => { subs.add(f); return () => subs.delete(f); }};
  window.HarnessSunClock = api;

  // ---------- привязка к странице города ----------
  if (!me || !me.dataset.input) return;
  const lat = +me.dataset.lat, lon = +me.dataset.lon, tz = +(me.dataset.tz || 0), kind = me.dataset.kind || 'hour';
  const run = () => {
    const input = document.getElementById(me.dataset.input);
    if (!input) return;
    let synced = true;
    const badge = document.createElement('div');
    badge.style.cssText = 'position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:50;display:flex;gap:8px;align-items:center;' +
      'padding:6px 10px;border-radius:9px;background:rgba(16,18,26,.82);color:#e8edf5;font:12px/1.3 ui-monospace,monospace;border:1px solid #2c3446;backdrop-filter:blur(6px)';
    const txt = document.createElement('span'), btn = document.createElement('button');
    btn.textContent = 'Синхронно'; btn.style.cssText = 'font:12px system-ui,sans-serif;padding:4px 8px;border-radius:6px;border:1px solid #4a5a78;background:#1d2a40;color:#9fd0ff;cursor:pointer';
    btn.title = 'Солнечные часы: то же время UTC, что на глобусе «Планета Земля»';
    badge.append(txt, btn); document.body.appendChild(badge);
    const fmt = h => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor(h % 1 * 60)).padStart(2, '0')}`;
    function apply(t, force) {
      const s = sunAt(lat, lon, t), d = new Date(t);
      const civil = ((d.getUTCHours() + d.getUTCMinutes() / 60 + tz) % 24 + 24) % 24;
      txt.textContent = `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC · местное ${fmt(civil)} · солнечное ${fmt(solarTime(lon, t))} · Солнце ${s.elev.toFixed(1)}°`;
      btn.style.opacity = synced ? '1' : '.6'; btn.textContent = synced ? 'Синхронно' : 'Синхронизировать';
      if (!synced) return;
      const v = kind === 'elev' ? s.elev : civil;
      const lo = +input.min, hi = +input.max, cv = Math.min(hi, Math.max(lo, v));
      if (!force && Math.abs(+input.value - cv) < 1e-3) return;
      input.value = cv; input.dataset.sunClock = '1';
      input.dispatchEvent(new Event('input', {bubbles: true})); input.dispatchEvent(new Event('change', {bubbles: true}));
      delete input.dataset.sunClock;
    }
    input.addEventListener('input', e => { if (e.isTrusted) { synced = false; apply(now()); } });
    btn.addEventListener('click', () => { synced = true; apply(now()); });
    api.on(apply);
    apply(now(), true);
    setTimeout(() => synced && apply(now(), true), 2500); // страница могла подключить обработчики позже, после загрузки данных
    setInterval(() => { if (state.live) apply(now()); }, 20000);
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', run); else setTimeout(run, 0);
})();
