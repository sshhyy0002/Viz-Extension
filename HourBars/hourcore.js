'use strict';

/*
 * Hour Bars — vertical bars per time bucket (e.g. 0–23시), shown as share of the total
 * (no table calculation needed) or as values, with two highlighted bands such as
 * 출근 6–9시 and 퇴근 17–20시.
 *   Bucket : time bucket, e.g. 시간대 (0–23)
 *   Value  : measure, e.g. 대여건수
 *   Group  : optional, e.g. 자치구. When a filter leaves one value, it goes into the title.
 */
(function () {
  const U = window.ExtUtil;

  const THEMES = {
    dark: { label: '다크', bg: '#11151d', text: '#e9eef6', muted: '#8b95a7', track: '#1c2430', barColor: '#3a4558', band1Color: '#ffa94d', band2Color: '#b197fc' },
    light: { label: '라이트', bg: '#ffffff', text: '#1d2433', muted: '#6b7385', track: '#eef0f3', barColor: '#c5ccd6', band1Color: '#f08c00', band2Color: '#7048e8' },
    navy: { label: '네이비', bg: '#0f1b2d', text: '#eaf2ff', muted: '#8ea3c2', track: '#1a2a42', barColor: '#2c4160', band1Color: '#ffd43b', band2Color: '#4dabf7' }
  };

  const DEFAULTS = Object.assign({
    theme: 'dark',
    title: '',                // empty = "<bucket>별 <measure> 비중"
    groupInTitle: true,
    mode: 'share',            // share | value
    bucketSuffix: '시',
    labelEvery: 6,
    showGrid: true,
    showPeak: true,
    band1On: true, band1Start: 6, band1End: 9, band1Label: '출근',
    band2On: true, band2Start: 17, band2End: 20, band2Label: '퇴근',
    unit: '',
    decimals: 0,
    fontScale: 1
  }, THEMES.dark);

  const SECTIONS = [
    { title: '막대', open: true, fields: [
      { key: 'title', label: '제목', type: 'text', placeholder: '비우면 "시간대별 대여건수 비중"처럼 자동' },
      { key: 'groupInTitle', label: '그룹 이름 제목에', type: 'check', hint: 'Group 값이 하나만 남으면 "성동구 시간대별…"' },
      { key: 'mode', label: '표시 값', type: 'select', options: [['share', '비중 (전체 대비 %)'], ['value', '값 그대로']] },
      { key: 'barColor', label: '기본 막대 색', type: 'color' },
      { key: 'bucketSuffix', label: '축 글자 뒤', type: 'text', placeholder: '예: 시' },
      { key: 'labelEvery', label: '축 글자 간격', type: 'range', min: 1, max: 12, step: 1 },
      { key: 'showGrid', label: '눈금선', type: 'check' },
      { key: 'showPeak', label: '피크 표시', type: 'check' },
      { key: 'unit', label: '단위 (값 모드)', type: 'text', show: (c) => c.mode === 'value' },
      { key: 'decimals', label: '소수 자리', type: 'range', min: 0, max: 2, step: 1 }
    ] },
    { title: '강조 구간', open: true, fields: [
      { key: 'band1On', label: '구간 1', type: 'check' },
      { key: 'band1Label', label: '이름', type: 'text', show: (c) => c.band1On },
      { key: 'band1Start', label: '시작', type: 'range', min: 0, max: 23, step: 1, show: (c) => c.band1On },
      { key: 'band1End', label: '끝', type: 'range', min: 0, max: 23, step: 1, show: (c) => c.band1On },
      { key: 'band1Color', label: '색', type: 'color', show: (c) => c.band1On },
      { key: 'band2On', label: '구간 2', type: 'check' },
      { key: 'band2Label', label: '이름', type: 'text', show: (c) => c.band2On },
      { key: 'band2Start', label: '시작', type: 'range', min: 0, max: 23, step: 1, show: (c) => c.band2On },
      { key: 'band2End', label: '끝', type: 'range', min: 0, max: 23, step: 1, show: (c) => c.band2On },
      { key: 'band2Color', label: '색', type: 'color', show: (c) => c.band2On }
    ] },
    { title: '글자 · 배경', fields: [
      { key: 'bg', label: '배경', type: 'color' },
      { key: 'text', label: '글자', type: 'color' },
      { key: 'muted', label: '보조 글자', type: 'color' },
      { key: 'track', label: '눈금선', type: 'color' },
      { key: 'fontScale', label: '글자 크기', type: 'range', min: 0.7, max: 1.6, step: 0.05 }
    ] }
  ];

  function buildModel (state, cfg) {
    const bucket = U.first(state.enc.bucket);
    const value = U.first(state.enc.value);
    const group = U.first(state.enc.group);
    if (!bucket || !value) {
      return { error: '<b>Bucket</b>에 시간대(예: 0~23), <b>Value</b>에 값(예: 대여건수)을 놓아 주세요.<br>' +
        '<span style="opacity:.75">Group에 자치구를 놓으면 한 곳만 걸러졌을 때 제목에 이름이 붙습니다.</span>' };
    }
    const groups = U.groupRows(state.rows, bucket, [value]);
    const bars = groups.map((g) => ({ key: g.key, value: Number.isFinite(g.values[0]) ? g.values[0] : 0, tupleIds: g.tupleIds }))
      .sort((a, b) => U.naturalCompare(a.key, b.key));
    const total = bars.reduce((s, b) => s + b.value, 0);
    bars.forEach((b) => { b.share = total ? b.value / total : 0; });
    const groupNames = group ? [...new Set(state.rows.map((r) => U.text(r[group.name])).filter(Boolean))] : [];
    // Every bucket equal usually means Value came from a table without the time bucket
    const same = bars.length > 2 && total > 0 && bars.every((b) => Math.abs(b.value - bars[0].value) < 1e-9 * Math.max(1, Math.abs(bars[0].value)));
    const warning = same ? `모든 ${U.cleanName(bucket.name)}의 값이 같습니다. Value의 ${U.cleanName(value.name)}가 ${U.cleanName(bucket.name)} 데이터에서 온 필드인지 확인하세요.` : '';
    return { bucketName: U.cleanName(bucket.name), measureName: U.cleanName(value.name), bars, total, groupNames, warning };
  }

  function bandOf (key, cfg) {
    const n = Number(key);
    if (!Number.isFinite(n)) return 0;
    const inBand = (s, e) => (s <= e ? n >= s && n <= e : n >= s || n <= e);
    if (cfg.band1On && inBand(cfg.band1Start, cfg.band1End)) return 1;
    if (cfg.band2On && inBand(cfg.band2Start, cfg.band2End)) return 2;
    return 0;
  }

  function render (root, model, cfg, opts) {
    root.innerHTML = '';
    const W = root.clientWidth || 470;
    const H = root.clientHeight || 300;
    const fs = cfg.fontScale * Math.max(0.8, Math.min(1.25, W / 440));
    const anySel = opts.selected && opts.selected.size > 0;
    const val = (b) => (cfg.mode === 'share' ? b.share : b.value);
    const label = (v) => (cfg.mode === 'share' ? (v * 100).toFixed(cfg.decimals) + '%' : U.fmt(v, cfg.decimals, cfg.unit));

    const wrap = U.el('div', `position:absolute;inset:0;background:${cfg.bg};color:${cfg.text};`);
    root.appendChild(wrap);
    const s = U.svg('svg', { width: W, height: H, 'font-family': getComputedStyle(document.body).fontFamily });
    wrap.appendChild(s);

    const prefix = cfg.groupInTitle && model.groupNames.length === 1 ? model.groupNames[0] + ' ' : '';
    const title = prefix + (cfg.title || `${model.bucketName}별 ${model.measureName} ${cfg.mode === 'share' ? '비중' : ''}`.trim());
    s.appendChild(U.svg('text', { x: 14 * fs, y: 22 * fs, 'font-size': 12.5 * fs, 'font-weight': 700, fill: cfg.muted }, title));

    const bars = model.bars;
    if (!bars.length) return;
    const maxV = Math.max(1e-9, ...bars.map(val));
    const peak = bars.reduce((a, b) => (val(b) > val(a) ? b : a), bars[0]);
    if (cfg.showPeak) {
      s.appendChild(U.svg('text', { x: W - 14 * fs, y: 22 * fs, 'text-anchor': 'end', 'font-size': 11 * fs, fill: cfg.muted },
        `피크 ${peak.key}${cfg.bucketSuffix} · ${label(val(peak))}`));
    }

    if (model.warning) {
      const box = U.el('div', `position:absolute;left:${14 * fs}px;right:${14 * fs}px;top:${32 * fs}px;padding:${6 * fs}px ${10 * fs}px;border-radius:6px;` +
        `background:linear-gradient(rgba(255,169,77,0.16), rgba(255,169,77,0.16)), ${cfg.bg};border:1px solid rgba(255,169,77,0.6);color:${cfg.text};font-size:${11 * fs}px;line-height:1.5;z-index:2;`, '⚠ ' + model.warning);
      wrap.appendChild(box);
    }
    const legendH = (cfg.band1On || cfg.band2On) ? 20 * fs : 0;
    const pad = { l: (cfg.showGrid ? 38 : 14) * fs, r: 14 * fs, t: 38 * fs, b: 22 * fs + legendH };
    const pw = Math.max(20, W - pad.l - pad.r);
    const ph = Math.max(20, H - pad.t - pad.b);
    const step = pw / bars.length;
    const bw = Math.max(1, step * 0.72);

    if (cfg.showGrid) {
      [0.5, 1].forEach((f) => {
        const y = pad.t + ph - ph * f;
        s.appendChild(U.svg('line', { x1: pad.l, x2: pad.l + pw, y1: y, y2: y, stroke: cfg.track, 'stroke-width': 1 }));
        s.appendChild(U.svg('text', { x: pad.l - 6 * fs, y: y + 4 * fs, 'text-anchor': 'end', 'font-size': 9.5 * fs, fill: cfg.muted }, label(maxV * f)));
      });
    }
    s.appendChild(U.svg('line', { x1: pad.l, x2: pad.l + pw, y1: pad.t + ph, y2: pad.t + ph, stroke: cfg.track, 'stroke-width': 1 }));

    bars.forEach((b, i) => {
      const h = (val(b) / maxV) * ph;
      const x = pad.l + i * step + (step - bw) / 2;
      const band = bandOf(b.key, cfg);
      const color = band === 1 ? cfg.band1Color : band === 2 ? cfg.band2Color : cfg.barColor;
      const sel = b.tupleIds.some((id) => opts.selected.has(id));
      const g = U.svg('g', { 'data-hit': '1', style: 'cursor:pointer', opacity: anySel && !sel ? 0.3 : 1 });
      g.appendChild(U.svg('rect', { x: pad.l + i * step, y: pad.t, width: step, height: ph, fill: 'transparent' }));
      g.appendChild(U.svg('rect', { x, y: pad.t + ph - h, width: bw, height: Math.max(0, h), rx: Math.min(2, bw / 3), fill: color }));
      g.addEventListener('mousemove', (e) => opts.hover(b.tupleIds[0], e));
      g.addEventListener('mouseleave', (e) => opts.hover(null, e));
      g.addEventListener('click', (e) => { e.stopPropagation(); opts.select(b.tupleIds, e); });
      s.appendChild(g);
      if (i % Math.max(1, cfg.labelEvery) === 0) {
        s.appendChild(U.svg('text', { x: x + bw / 2, y: pad.t + ph + 15 * fs, 'text-anchor': 'middle', 'font-size': 9.5 * fs, fill: cfg.muted }, `${b.key}${cfg.bucketSuffix}`));
      }
    });

    // legend
    let lx = pad.l;
    const ly = H - 8 * fs;
    [[cfg.band1On, cfg.band1Color, `${cfg.band1Label} ${cfg.band1Start}–${cfg.band1End}${cfg.bucketSuffix}`], [cfg.band2On, cfg.band2Color, `${cfg.band2Label} ${cfg.band2Start}–${cfg.band2End}${cfg.bucketSuffix}`]]
      .forEach(([on, color, txt]) => {
        if (!on) return;
        s.appendChild(U.svg('rect', { x: lx, y: ly - 8 * fs, width: 8 * fs, height: 8 * fs, rx: 2, fill: color }));
        const t = U.svg('text', { x: lx + 12 * fs, y: ly, 'font-size': 10 * fs, fill: cfg.muted }, txt);
        s.appendChild(t);
        let tw = txt.length * 7.5 * fs;
        try { tw = t.getComputedTextLength() || tw; } catch (e) { /* not laid out yet */ }
        lx += 12 * fs + tw + 16 * fs;
      });
  }

  function sampleModel () {
    const prof = [0.4, 0.2, 0.1, 0.1, 0.1, 0.6, 2.8, 6.9, 9.6, 6.6, 3.6, 3.3, 4.0, 4.4, 4.1, 4.0, 4.5, 5.8, 9.3, 9.1, 5.2, 3.6, 3.0, 2.2];
    const total = prof.reduce((a, b) => a + b, 0);
    return { bucketName: '시간대', measureName: '대여건수', total, groupNames: [], bars: prof.map((v, i) => ({ key: String(i), value: v * 1000, share: v / total, tupleIds: [i + 1] })) };
  }

  window.ExtCore = { SETTINGS_KEY: 'hourBarsConfig', DEFAULTS, THEMES, SECTIONS, PREVIEW_SIZE: { w: 470, h: 300 }, buildModel, render, sampleModel };
})();
