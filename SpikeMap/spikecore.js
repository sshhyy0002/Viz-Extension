'use strict';

/*
 * SpikeCore — draws a spike map: one vertical spike per place, height = value.
 * Shared by the extension (spikeMap.js) and the Format dialog preview (config.js).
 * Has no dependency on Tableau.
 *
 *   const m = SpikeCore.create(container, { onHover, onClick });
 *   m.setConfig(cfg);
 *   m.setData(points, meta);   // points: [{ lat, lon, value, group, label }]
 *                              // meta:   { valueName, groupName }
 *   m.setSelected(setOfIndexes);
 */
(function () {
  const DEFAULTS = {
    preset: 'neon',

    // Base map
    boundary: 'seoul',        // seoul | custom | none
    boundaryUrl: '',          // GeoJSON file for "custom", e.g. ./busan.geojson
    showRiver: true,
    bgColor: '#0a0d13',
    areaFill: '#10151e',
    areaStroke: '#263042',
    areaLineWidth: 1.1,       // 자치구 경계선 두께 (px)
    riverColor: '#12223a',
    showAreaLabels: false,
    areaLabelColor: '#5d6b80',

    // Spikes
    tilt: 0.62,               // 1 = flat map, smaller = more tilted
    heightScale: 1,           // multiplier for the tallest spike
    heightCurve: 0.8,         // < 1 lifts small values, 1 = linear
    spikeWidth: 2.2,          // half width of the spike base, px
    colorMode: 'single',      // single | group | value
    spikeColor: '#3dffa0',
    lowColor: '#1f6feb',
    highColor: '#ffe066',
    palette: '#3dffa0, #4ad8ff, #ff5ad1, #ffd84a, #ff8a3d, #b18cff, #ffffff',
    baseOpacity: 0.05,
    tipOpacity: 0.85,
    glow: true,               // additive blending + glowing tips
    glowTop: 40,              // tips that get a glow dot

    // Labels and panel
    callouts: 3,              // number of top spikes with a label box (0–5)
    showPanel: true,          // ranking by Group on the right
    panelTop: 10,
    textColor: '#f2f5fa',
    mutedColor: '#8b95a7',
    title: '',
    subtitle: '',

    // Focus on a selected group (e.g. one 자치구)
    focusMode: 'hide',        // hide = only that group's spikes stay lit | dim = others faded | off
    zoomToFocus: true,        // zoom the map to the focused group
    stationPanel: true,       // station list + detail card instead of the group ranking
    stationTop: 8,            // stations listed in the panel
    focusColor: '#4ad8ff'     // outline of the focused area, ring on the active station
  };

  const PRESETS = {
    neon: { label: '네온 그린', bgColor: '#0a0d13', areaFill: '#10151e', areaStroke: '#263042', riverColor: '#12223a',
      spikeColor: '#3dffa0', colorMode: 'single', glow: true, baseOpacity: 0.05, tipOpacity: 0.85, textColor: '#f2f5fa', mutedColor: '#8b95a7', areaLabelColor: '#5d6b80' },
    gold: { label: '골드', bgColor: '#0c0a07', areaFill: '#16120c', areaStroke: '#352b1c', riverColor: '#1a2230',
      spikeColor: '#ffc94a', colorMode: 'single', glow: true, baseOpacity: 0.05, tipOpacity: 0.85, textColor: '#fff6e5', mutedColor: '#a08f74', areaLabelColor: '#6f6250' },
    ice: { label: '아이스', bgColor: '#070b14', areaFill: '#0d1424', areaStroke: '#1f2d4a', riverColor: '#0f2040',
      spikeColor: '#7fd8ff', colorMode: 'single', glow: true, baseOpacity: 0.05, tipOpacity: 0.85, textColor: '#eef7ff', mutedColor: '#7f93b2', areaLabelColor: '#4f6488' },
    heat: { label: '히트 (값 색)', bgColor: '#0b0b10', areaFill: '#13131c', areaStroke: '#2a2a3a', riverColor: '#14203a',
      colorMode: 'value', lowColor: '#5b5bd6', highColor: '#ffd23d', glow: true, baseOpacity: 0.06, tipOpacity: 0.9, textColor: '#f4f4fa', mutedColor: '#8f8fa6', areaLabelColor: '#5f5f78' },
    light: { label: '밝은 테마', bgColor: '#f5f6f8', areaFill: '#ffffff', areaStroke: '#d3d8e0', riverColor: '#cfe2f3',
      spikeColor: '#d6336c', colorMode: 'single', glow: false, baseOpacity: 0.15, tipOpacity: 0.95, textColor: '#1d2433', mutedColor: '#6b7385', areaLabelColor: '#9aa3b2' }
  };

  function mergeConfig (saved) {
    const cfg = Object.assign({}, DEFAULTS);
    if (saved && typeof saved === 'object') {
      for (const k in DEFAULTS) if (saved[k] !== undefined && saved[k] !== null) cfg[k] = saved[k];
    }
    for (const k of ['tilt', 'heightScale', 'heightCurve', 'spikeWidth', 'baseOpacity', 'tipOpacity', 'glowTop', 'callouts', 'panelTop', 'stationTop', 'areaLineWidth']) cfg[k] = Number(cfg[k]);
    for (const k of ['showRiver', 'showAreaLabels', 'glow', 'showPanel', 'zoomToFocus', 'stationPanel']) cfg[k] = cfg[k] === true || cfg[k] === 'true';
    return cfg;
  }

  // ---------------------------------------------------------------------------
  const mercY = (lat) => (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));

  // GeoJSON -> { features: [{ name, rings }] }
  function fromGeoJSON (gj) {
    const out = { features: [], river: [] };
    const feats = gj.type === 'FeatureCollection' ? gj.features : [gj];
    for (const f of feats) {
      const g = f.geometry || f;
      const props = f.properties || {};
      const name = props.name || props.NAME || props.SIG_KOR_NM || props.adm_nm || Object.values(props).find((v) => typeof v === 'string') || '';
      const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      const rings = [];
      for (const p of polys) for (const r of p) rings.push(r);
      if (rings.length) out.features.push({ name, rings });
    }
    return out;
  }

  function create (container, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.style.overflow = 'hidden';

    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;left:0;top:0;touch-action:none;cursor:grab;';
    container.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;';
    container.appendChild(overlay);

    let cfg = mergeConfig(null);
    let points = [];
    let meta = {};
    let selected = new Set();
    let boundary = null;
    let boundaryKey = '';
    let view = { k: 1, tx: 0, ty: 0 };
    let W = 0;
    let H = 0;
    let proj = null;
    let hits = [];
    let groupColors = new Map();
    let maxV = 1;
    let minV = 0;
    let activeStation = -1;   // station shown in the detail card (hovered in the list or on the map)
    let focus = null;         // { groups:Set, idx:Set, filtered:bool } while one group is in focus

    // ---------------- public ----------------
    function setConfig (c) {
      cfg = mergeConfig(c);
      loadBoundary();
      buildColors();
      draw();
    }
    function setData (pts, m) {
      points = (pts || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Number.isFinite(p.value));
      meta = m || {};
      const vals = points.map((p) => p.value);
      maxV = vals.length ? Math.max(...vals) : 1;
      minV = vals.length ? Math.min(0, ...vals) : 0;
      buildColors();
      draw();
    }
    function setSelected (s) { selected = s || new Set(); activeStation = -1; view = { k: 1, tx: 0, ty: 0 }; draw(); }

    // which group(s) are in focus: the groups of the selected stations, or the only group left after a filter
    function computeFocus () {
      if (cfg.focusMode === 'off') return null;
      const all = new Set(points.map((p) => p.group).filter(Boolean));
      if (!all.size) return null;
      let groups = new Set();
      let filtered = false;
      if (selected.size) for (const i of selected) { const g = points[i] && points[i].group; if (g) groups.add(g); }
      else if (all.size === 1 && boundary && boundary.features.length > 1) { groups = all; filtered = true; }
      if (!groups.size) return null;
      const idx = new Set();
      points.forEach((p, i) => { if (groups.has(p.group)) idx.add(i); });
      return { groups, idx, filtered };
    }
    function resetView () { view = { k: 1, tx: 0, ty: 0 }; draw(); }

    // ---------------- boundary ----------------
    function loadBoundary () {
      const key = cfg.boundary + '|' + cfg.boundaryUrl;
      if (key === boundaryKey) return;
      boundaryKey = key;
      boundary = null;
      if (cfg.boundary === 'seoul') {
        boundary = (window.SPIKE_BOUNDARIES && window.SPIKE_BOUNDARIES.seoul) || null;
      } else if (cfg.boundary === 'custom' && cfg.boundaryUrl) {
        fetch(cfg.boundaryUrl)
          .then((r) => r.json())
          .then((gj) => { if (boundaryKey === key) { boundary = fromGeoJSON(gj); draw(); } })
          .catch((e) => console.warn('Could not load boundary file', cfg.boundaryUrl, e));
      }
    }

    function buildColors () {
      const pal = String(cfg.palette).split(',').map((s) => s.trim()).filter(Boolean);
      const groups = [...new Set(points.map((p) => p.group).filter((g) => g !== null && g !== undefined && g !== ''))];
      groups.sort((a, b) => String(a).localeCompare(String(b), 'ko'));
      groupColors = new Map(groups.map((g, i) => [g, pal[i % Math.max(1, pal.length)] || cfg.spikeColor]));
    }

    // ---------------- layout ----------------
    function layout () {
      const r = container.getBoundingClientRect();
      W = Math.max(100, r.width);
      H = Math.max(80, r.height);
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const hasGroups = groupColors.size > 0;
      focus = computeFocus();
      const stationMode = !!(focus && cfg.stationPanel && W > 560);
      const panelW = stationMode ? Math.min(330, Math.max(250, W * 0.28)) : (cfg.showPanel && hasGroups && W > 700 ? Math.min(280, W * 0.22) : 0);
      const titleH = cfg.title ? 70 + (cfg.subtitle ? 22 : 0) : (cfg.subtitle ? 30 : 0);
      const calloutH = cfg.callouts > 0 ? 64 : 0;
      // scale spikes with the size of the map area so small sheets don't turn into a solid block
      const sizeF = Math.max(0.45, Math.min(1.3, Math.min(W - panelW, H * 1.6) / 1100));
      const maxSpike = 200 * sizeF * cfg.heightScale;
      const box = { x: 16, y: 10 + titleH + calloutH + maxSpike * 0.75, w: W - panelW - 32, h: 0 };
      box.h = H - box.y - 14;

      // extent: boundary if any, else data
      let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
      const add = (lon, lat) => { const m = mercY(lat); x0 = Math.min(x0, lon); x1 = Math.max(x1, lon); y0 = Math.min(y0, m); y1 = Math.max(y1, m); };
      if (focus && cfg.zoomToFocus) {
        const fb = boundary ? boundary.features.filter((f) => focus.groups.has(f.name)) : [];
        if (fb.length) for (const f of fb) for (const ring of f.rings) for (const p of ring) add(p[0], p[1]);
        else for (const i of focus.idx) add(points[i].lon, points[i].lat);
        const px = (x1 - x0 || 0.01) * 0.12; const py = (y1 - y0 || 0.01) * 0.12;
        x0 -= px; x1 += px; y0 -= py; y1 += py;
      } else if (boundary && boundary.features.length) {
        for (const f of boundary.features) for (const ring of f.rings) for (const p of ring) add(p[0], p[1]);
      } else {
        for (const p of points) add(p.lon, p.lat);
        const px = (x1 - x0 || 0.01) * 0.05; const py = (y1 - y0 || 0.01) * 0.05;
        x0 -= px; x1 += px; y0 -= py; y1 += py;
      }
      if (!Number.isFinite(x0)) { proj = null; return { panelW, titleH, calloutH, maxSpike, sizeF }; }
      const tilt = Math.max(0.3, Math.min(1, cfg.tilt));
      const s = Math.max(0.0001, Math.min(box.w / (x1 - x0), box.h / ((y1 - y0) * tilt)));
      const ox = box.x + (box.w - (x1 - x0) * s) / 2;
      const oy = box.y + (box.h - (y1 - y0) * s * tilt) / 2;
      proj = (lon, lat) => {
        const X = ox + (lon - x0) * s;
        const Y = oy + (y1 - mercY(lat)) * s * tilt;
        return [X * view.k + view.tx, Y * view.k + view.ty];
      };
      return { panelW, titleH, calloutH, maxSpike, sizeF, stationMode };
    }

    function colorOf (p) {
      if (cfg.colorMode === 'group' && groupColors.has(p.group)) return groupColors.get(p.group);
      if (cfg.colorMode === 'value') return mix(cfg.lowColor, cfg.highColor, (p.value - minV) / ((maxV - minV) || 1));
      return cfg.spikeColor;
    }

    function heightOf (p, maxSpike) {
      const t = Math.max(0, (p.value - minV) / ((maxV - minV) || 1));
      return Math.pow(t, cfg.heightCurve) * maxSpike * Math.pow(view.k, 0.25);
    }

    // ---------------- drawing ----------------
    function draw () {
      const L = layout();
      overlay.innerHTML = '';
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.fillStyle = cfg.bgColor;
      ctx.fillRect(0, 0, W, H);
      hits = [];
      if (!proj) return;

      // areas
      if (boundary) {
        for (const f of boundary.features) {
          for (const ring of f.rings) {
            ctx.beginPath();
            ring.forEach((p, i) => { const [x, y] = proj(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
            ctx.closePath();
            const inFocus = focus && focus.groups.has(f.name);
            ctx.fillStyle = cfg.areaFill;
            ctx.globalAlpha = focus && !inFocus ? 0.45 : 1;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = cfg.areaStroke;
            ctx.lineWidth = Number.isFinite(cfg.areaLineWidth) ? cfg.areaLineWidth : 1.1;
            ctx.stroke();
          }
        }
        if (focus) {
          ctx.save();
          ctx.strokeStyle = cfg.focusColor; ctx.lineWidth = 2.2; ctx.setLineDash([6, 4]);
          for (const f of boundary.features) {
            if (!focus.groups.has(f.name)) continue;
            for (const ring of f.rings) { ctx.beginPath(); ring.forEach((p, i) => { const [x, y] = proj(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.stroke(); }
          }
          ctx.restore();
        }
        if (cfg.showRiver && boundary.river && boundary.river.length) {
          ctx.save();
          ctx.strokeStyle = cfg.riverColor;
          ctx.lineWidth = Math.max(4, 11 * Math.min(1.6, view.k) * Math.min(1, W / 1300));
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          for (const line of boundary.river) {
            ctx.beginPath();
            line.forEach((p, i) => { const [x, y] = proj(p[0], p[1]); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
            ctx.stroke();
          }
          ctx.restore();
        }
      }

      // spikes, back (north) to front (south)
      const order = points.map((p, i) => i).sort((a, b) => points[b].lat - points[a].lat);
      const anySel = selected.size > 0;
      const w = cfg.spikeWidth * L.sizeF * Math.min(1.8, Math.pow(view.k, 0.4));
      ctx.globalCompositeOperation = cfg.glow ? 'lighter' : 'source-over';
      for (const i of order) {
        const p = points[i];
        const out = focus && !focus.idx.has(i);
        if (out && cfg.focusMode === 'hide') { hits[i] = null; continue; }
        const [x, y] = proj(p.lon, p.lat);
        const h = heightOf(p, L.maxSpike);
        hits[i] = { x, y, h, w };
        if (x < -20 || x > W + 20 || y - h > H || y < -20) continue;
        const col = colorOf(p);
        const rgb = hexToRgb(col);
        const dim = focus ? (out ? 0.12 : (selected.size && !selected.has(i) && !focus.filtered && selectedIsStations() ? 0.55 : 1)) : (anySel && !selected.has(i) ? 0.18 : 1);
        const g = ctx.createLinearGradient(x, y, x, y - h);
        g.addColorStop(0, `rgba(${rgb},${cfg.baseOpacity * dim})`);
        g.addColorStop(1, `rgba(${rgb},${cfg.tipOpacity * dim})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(x - w, y);
        ctx.lineTo(x, y - h);
        ctx.lineTo(x + w, y);
        ctx.closePath();
        ctx.fill();
      }

      // glowing tips on the tallest spikes (and on selected ones)
      const ranked = points.map((p, i) => i).sort((a, b) => points[b].value - points[a].value);
      if (cfg.glow) {
        const pool = focus ? ranked.filter((i) => focus.idx.has(i)) : ranked;
        const tips = new Set(pool.slice(0, Math.max(0, cfg.glowTop)));
        for (const i of tips) {
          const hit = hits[i];
          if (!hit) continue;
          if (!focus && anySel && !selected.has(i)) continue;
          const rgb = hexToRgb(colorOf(points[i]));
          const r = 9 + w;
          const gr = ctx.createRadialGradient(hit.x, hit.y - hit.h, 0, hit.x, hit.y - hit.h, r);
          gr.addColorStop(0, 'rgba(255,255,255,0.9)');
          gr.addColorStop(0.3, `rgba(${rgb},0.6)`);
          gr.addColorStop(1, `rgba(${rgb},0)`);
          ctx.fillStyle = gr;
          ctx.fillRect(hit.x - r, hit.y - hit.h - r, r * 2, r * 2);
        }
      }
      ctx.globalCompositeOperation = 'source-over';

      // area labels
      if (boundary && cfg.showAreaLabels) {
        ctx.font = `600 ${Math.max(10, Math.min(13, W / 110))}px ${fontFamily()}`;
        ctx.fillStyle = cfg.areaLabelColor;
        ctx.textAlign = 'center';
        for (const f of boundary.features) {
          const ring = f.rings[0];
          let cx = 0; let cy = 0;
          for (const p of ring) { cx += p[0]; cy += p[1]; }
          const [x, y] = proj(cx / ring.length, cy / ring.length);
          ctx.lineWidth = 3;
          ctx.strokeStyle = hexA(cfg.bgColor, 0.85);
          ctx.strokeText(f.name, x, y + 14);
          ctx.fillText(f.name, x, y + 14);
        }
      }

      // ring on the station in the detail card
      if (activeStation >= 0 && hits[activeStation]) {
        const hit = hits[activeStation];
        ctx.save();
        ctx.strokeStyle = cfg.focusColor; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(hit.x, hit.y, 12, 12 * Math.max(0.3, Math.min(1, cfg.tilt)), 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(hit.x, hit.y - hit.h, 5, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
        ctx.restore();
      }

      drawTitle(L);
      drawCallouts(L, ranked);
      if (L.stationMode) drawStationPanel(L, ranked); else drawPanel(L);
    }

    // true when the selection is a few stations rather than a whole group
    function selectedIsStations () {
      if (!focus || !selected.size) return false;
      return selected.size < focus.idx.size;
    }

    function drawStationPanel (L, ranked) {
      const idx = [...focus.idx].sort((a, b) => points[b].value - points[a].value);
      const total = idx.reduce((a, i) => a + points[i].value, 0);
      const cityTotal = points.reduce((a, p) => a + p.value, 0);
      const avg = total / Math.max(1, idx.length);
      const groupsTxt = [...focus.groups].join(', ');
      if (activeStation < 0 || !focus.idx.has(activeStation)) {
        const pick = [...selected].filter((i) => focus.idx.has(i));
        activeStation = selectedIsStations() && pick.length ? pick.sort((a, b) => points[b].value - points[a].value)[0] : idx[0];
      }
      const panel = el('div', `position:absolute;right:0;top:0;bottom:0;width:${L.panelW}px;box-sizing:border-box;padding:18px 18px 14px 14px;pointer-events:auto;display:flex;flex-direction:column;gap:10px;` +
        `background:linear-gradient(90deg, ${hexA(cfg.bgColor, 0)} 0, ${hexA(cfg.bgColor, 0.94)} 16px);color:${cfg.textColor};font-size:13px;`);
      const head = el('div', '');
      head.appendChild(el('div', `font-size:12px;color:${cfg.mutedColor};`, `${meta.groupName || '그룹'} 집중 보기`));
      head.appendChild(el('div', 'font-size:22px;font-weight:700;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', groupsTxt));
      const sub = `대여소 ${idx.length.toLocaleString('ko-KR')}곳 · ${meta.valueName || '합계'} ${fmt(total)}` + (focus.filtered ? '' : ` · 서울의 ${(total / Math.max(1, cityTotal) * 100).toFixed(1)}%`);
      head.appendChild(el('div', `font-size:12px;color:${cfg.mutedColor};margin-top:4px;`, sub));
      panel.appendChild(head);

      // top stations
      const list = el('div', 'display:flex;flex-direction:column;gap:2px;');
      list.appendChild(el('div', `font-size:12px;font-weight:700;color:${cfg.mutedColor};margin-bottom:4px;`, `${meta.valueName || '값'} 상위 대여소`));
      const max = idx.length ? points[idx[0]].value || 1 : 1;
      idx.slice(0, Math.max(1, cfg.stationTop)).forEach((i, k) => {
        const p = points[i];
        const on = i === activeStation;
        const row = el('div', `display:grid;grid-template-columns:18px 1fr 54px;gap:6px;align-items:center;padding:4px 6px;border-radius:5px;cursor:pointer;` +
          `background:${on ? hexA(cfg.focusColor, 0.16) : 'transparent'};border:1px solid ${on ? hexA(cfg.focusColor, 0.6) : 'transparent'};`);
        row.appendChild(el('span', `font-size:11px;color:${cfg.mutedColor};`, String(k + 1)));
        const nm = el('div', 'min-width:0;');
        nm.appendChild(el('div', 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;', p.label || '(이름 없음)'));
        const tr = el('div', `height:4px;margin-top:3px;background:${hexA(cfg.mutedColor, 0.15)};border-radius:2px;overflow:hidden;`);
        tr.appendChild(el('div', `width:${(p.value / max) * 100}%;height:100%;background:${colorOf(p)};`));
        nm.appendChild(tr);
        row.appendChild(nm);
        row.appendChild(el('span', 'text-align:right;font-size:12px;font-variant-numeric:tabular-nums;', fmt(p.value)));
        row.addEventListener('mouseenter', () => { if (activeStation !== i) { activeStation = i; draw(); } });
        row.addEventListener('click', (e) => { if (opts.onClick) opts.onClick(p, i, e); });
        list.appendChild(row);
      });
      panel.appendChild(list);

      // detail card
      if (activeStation >= 0) {
        const p = points[activeStation];
        const cityRank = ranked.indexOf(activeStation) + 1;
        const guRank = idx.indexOf(activeStation) + 1;
        const diff = avg ? (p.value - avg) / avg * 100 : 0;
        const card = el('div', `margin-top:auto;padding:12px 14px;border-radius:10px;background:${hexA(cfg.textColor, 0.05)};border:1px solid ${hexA(cfg.focusColor, 0.55)};`);
        card.appendChild(el('div', `font-size:11px;color:${cfg.focusColor};font-weight:700;`, '대여소 정보'));
        card.appendChild(el('div', 'font-size:16px;font-weight:700;margin:3px 0 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', p.label || '(이름 없음)'));
        const rows = [
          [meta.valueName || '값', fmt(p.value)],
          [`${meta.groupName || '그룹'} 안 순위`, `${guRank}위 / ${idx.length}`],
          focus.filtered ? null : ['서울 전체 순위', `${cityRank.toLocaleString('ko-KR')}위 / ${points.length.toLocaleString('ko-KR')}`],
          [`${meta.groupName || '그룹'} 평균 대비`, `${diff >= 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(0)}% (평균 ${fmt(Math.round(avg))})`],
          ['위치', `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`]
        ].filter(Boolean);
        for (const [k, v] of rows) {
          const r = el('div', 'display:flex;justify-content:space-between;gap:10px;font-size:12px;margin:3px 0;');
          r.appendChild(el('span', `color:${cfg.mutedColor};white-space:nowrap;`, k));
          r.appendChild(el('span', 'text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;', v));
          card.appendChild(r);
        }
        card.appendChild(el('div', `font-size:11px;color:${cfg.mutedColor};margin-top:6px;`, '목록에 마우스를 올리면 바뀌고, 누르면 그 대여소가 선택돼요'));
        panel.appendChild(card);
      }
      overlay.appendChild(panel);
    }

    function drawTitle (L) {
      if (!cfg.title && !cfg.subtitle) return;
      const box = el('div', `position:absolute;left:22px;top:14px;color:${cfg.textColor};`);
      if (cfg.title) box.appendChild(el('div', `font-size:${Math.max(20, Math.min(40, W / 34))}px;font-weight:700;letter-spacing:-0.01em;`, cfg.title));
      if (cfg.subtitle) box.appendChild(el('div', `font-size:13px;color:${cfg.mutedColor};margin-top:6px;`, cfg.subtitle));
      overlay.appendChild(box);
    }

    function drawCallouts (L, ranked) {
      const n = Math.max(0, Math.min(5, Math.round(cfg.callouts)));
      if (!n || !points.length) return;
      const mapW = W - L.panelW;
      const pool = selected.size ? ranked.filter((i) => selected.has(i)) : ranked;
      const top = pool.filter((i) => hits[i] && hits[i].x > 0 && hits[i].x < mapW && hits[i].y - hits[i].h > 0 && hits[i].y < H).slice(0, n);
      if (!top.length) return;
      const boxW = Math.min(190, (mapW - 40) / top.length - 16);
      if (boxW < 90) return;
      const y = 14 + L.titleH;
      const sorted = [...top].sort((a, b) => hits[a].x - hits[b].x);
      sorted.forEach((i, k) => {
        const p = points[i];
        const hit = hits[i];
        const slotX = 20 + (mapW - 40) * ((k + 0.5) / sorted.length) - boxW / 2;
        // connector
        ctx.save();
        ctx.strokeStyle = hexA(colorOf(p), 0.7);
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hit.x, hit.y - hit.h - 4);
        ctx.lineTo(slotX + boxW / 2, y + 48);
        ctx.stroke();
        ctx.restore();
        const rank = ranked.indexOf(i) + 1;
        const card = el('div', `position:absolute;left:${slotX}px;top:${y}px;width:${boxW}px;box-sizing:border-box;padding:7px 12px;border-radius:8px;` +
          `background:${hexA(cfg.bgColor, 0.88)};border:1px solid ${hexA(colorOf(p), 0.55)};color:${cfg.textColor};`);
        card.appendChild(el('div', 'font-size:14px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', `${rank}위 · ${p.label || p.group || ''}`));
        const sub = [p.label && p.group ? p.group : '', `${meta.valueName ? meta.valueName + ' ' : ''}${fmt(p.value)}`].filter(Boolean).join(' · ');
        card.appendChild(el('div', `font-size:12px;color:${hexA(colorOf(p), 0.95)};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`, sub));
        overlay.appendChild(card);
      });
    }

    function drawPanel (L) {
      if (!L.panelW) return;
      const totals = new Map();
      for (const p of points) if (p.group) totals.set(p.group, (totals.get(p.group) || 0) + p.value);
      const rows = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, Math.max(1, cfg.panelTop));
      if (!rows.length) return;
      const max = rows[0][1] || 1;
      const panel = el('div', `position:absolute;right:0;top:0;bottom:0;width:${L.panelW}px;box-sizing:border-box;padding:${20 + L.titleH + L.calloutH}px 20px 0 4px;` +
        `background:linear-gradient(90deg, ${hexA(cfg.bgColor, 0)} 0, ${hexA(cfg.bgColor, 0.92)} 18px);color:${cfg.textColor};font-size:13px;`);
      panel.appendChild(el('div', `font-weight:700;color:${cfg.mutedColor};margin-bottom:12px;`, `${meta.groupName || '그룹'}별 ${meta.valueName || '합계'}`));
      for (const [g, v] of rows) {
        const row = el('div', 'display:flex;align-items:center;gap:8px;margin:9px 0;');
        row.appendChild(el('div', 'width:72px;flex:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;', g));
        const track = el('div', `flex:1;height:10px;background:${hexA(cfg.mutedColor, 0.15)};border-radius:2px;overflow:hidden;`);
        const col = cfg.colorMode === 'group' ? (groupColors.get(g) || cfg.spikeColor) : cfg.colorMode === 'value' ? cfg.highColor : cfg.spikeColor;
        track.appendChild(el('div', `width:${(v / max) * 100}%;height:100%;background:${col};`));
        row.appendChild(track);
        panel.appendChild(row);
      }
      // height legend
      const leg = el('div', `margin-top:26px;color:${cfg.mutedColor};font-size:12px;`);
      leg.appendChild(el('div', 'margin-bottom:8px;', `기둥 높이 = ${meta.valueName || '값'} (최대 ${fmt(maxV)})`));
      const c = document.createElement('canvas');
      c.width = 160; c.height = 70;
      const g = c.getContext('2d');
      const rgb = hexToRgb(cfg.colorMode === 'value' ? cfg.highColor : cfg.spikeColor);
      [0.25, 0.5, 0.75, 1].forEach((t, k) => {
        const h = Math.pow(t, cfg.heightCurve) * 62;
        const x = 12 + k * 36;
        const gr = g.createLinearGradient(x, 68, x, 68 - h);
        gr.addColorStop(0, `rgba(${rgb},0.15)`); gr.addColorStop(1, `rgba(${rgb},0.95)`);
        g.fillStyle = gr;
        g.beginPath(); g.moveTo(x - 2.5, 68); g.lineTo(x, 68 - h); g.lineTo(x + 2.5, 68); g.fill();
      });
      leg.appendChild(c);
      panel.appendChild(leg);
      overlay.appendChild(panel);
    }

    // ---------------- interaction ----------------
    function hitTest (mx, my) {
      let best = -1;
      let bestD = Infinity;
      hits.forEach((h, i) => {
        if (!h) return;
        // distance to the spike's centre line, from base to tip
        if (my > h.y + 4 || my < h.y - h.h - 6) return;
        const dx = Math.abs(mx - h.x);
        const allowed = Math.max(4, h.w + 2);
        if (dx <= allowed && dx < bestD) { bestD = dx; best = i; }
      });
      return best;
    }

    let drag = null;
    let moved = false;
    let hoverIdx = -1;
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const k = Math.max(0.6, Math.min(25, view.k * Math.exp(-e.deltaY * 0.0015)));
      const f = k / view.k;
      view.tx = mx - (mx - view.tx) * f;
      view.ty = my - (my - view.ty) * f;
      view.k = k;
      draw();
    }, { passive: false });
    canvas.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, tx: view.tx, ty: view.ty };
      moved = false;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        if (moved) { view.tx = drag.tx + dx; view.ty = drag.ty + dy; canvas.style.cursor = 'grabbing'; draw(); return; }
      }
      const i = hitTest(e.clientX - r.left, e.clientY - r.top);
      canvas.style.cursor = i >= 0 ? 'pointer' : 'grab';
      if (i !== hoverIdx) {
        hoverIdx = i;
        if (opts.onHover) opts.onHover(i >= 0 ? points[i] : null, e);
        if (i >= 0 && focus && focus.idx.has(i) && cfg.stationPanel && activeStation !== i) { activeStation = i; draw(); }
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      canvas.style.cursor = 'grab';
      const wasDrag = moved;
      drag = null;
      if (wasDrag) return;
      const r = canvas.getBoundingClientRect();
      const i = hitTest(e.clientX - r.left, e.clientY - r.top);
      if (opts.onClick) opts.onClick(i >= 0 ? points[i] : null, i, e);
    });
    canvas.addEventListener('pointerleave', (e) => { if (hoverIdx >= 0 && opts.onHover) opts.onHover(null, e); hoverIdx = -1; });
    canvas.addEventListener('dblclick', resetView);

    const ro = new ResizeObserver(() => draw());
    ro.observe(container);

    return { setConfig, setData, setSelected, resetView };
  }

  // ---------------------------------------------------------------------------
  function el (tag, css, text) {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function fontFamily () { return getComputedStyle(document.body).fontFamily || 'sans-serif'; }
  function fmt (v) { return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 1 }); }
  function hexToRgb (hex) {
    let h = String(hex).trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    if (!Number.isFinite(n)) return '61,255,160';
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  function hexA (hex, a) { return `rgba(${hexToRgb(hex)},${a})`; }
  function mix (a, b, t) {
    t = Math.max(0, Math.min(1, t));
    const A = hexToRgb(a).split(',').map(Number);
    const B = hexToRgb(b).split(',').map(Number);
    return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  // Synthetic stations inside Seoul for the dialog preview (not real data)
  function samplePoints () {
    const b = window.SPIKE_BOUNDARIES && window.SPIKE_BOUNDARIES.seoul;
    let seed = 5;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const hubs = [[37.5663, 126.9779], [37.4979, 127.0276], [37.5219, 126.9245], [37.5563, 126.9236], [37.5133, 127.1001], [37.5446, 127.0557], [37.5602, 126.8251], [37.6542, 127.0568]];
    const inside = (lon, lat) => {
      if (!b) return null;
      for (const f of b.features) {
        const r = f.rings[0];
        let c = false;
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < ((r[j][0] - r[i][0]) * (lat - r[i][1])) / (r[j][1] - r[i][1] + 1e-15) + r[i][0]) c = !c;
        }
        if (c) return f.name;
      }
      return null;
    };
    const pts = [];
    let guard = 0;
    while (pts.length < 1200 && guard++ < 20000) {
      let lat; let lon;
      if (rnd() < 0.75) { lat = 37.43 + rnd() * 0.27; lon = 126.77 + rnd() * 0.41; } else {
        const h = hubs[Math.floor(rnd() * hubs.length)];
        lat = h[0] + (rnd() + rnd() - 1) * 0.03; lon = h[1] + (rnd() + rnd() - 1) * 0.04;
      }
      const g = inside(lon, lat);
      if (b && !g) continue;
      const pull = hubs.reduce((s, h) => s + Math.exp(-((lat - h[0]) ** 2 + ((lon - h[1]) * 0.8) ** 2) / (2 * 0.012 ** 2)), 0);
      pts.push({ lat, lon, value: Math.round(Math.pow(rnd(), 2) * 300 * (0.5 + Math.min(pull, 1.5))), group: g || '', label: `샘플 ${pts.length + 1}` });
    }
    return pts;
  }

  window.SpikeCore = { DEFAULTS, PRESETS, mergeConfig, create, samplePoints };
})();
