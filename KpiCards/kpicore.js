'use strict';

/*
 * KPI Cards — up to three number tiles in one sheet.
 *   Value   : up to 3 measures, one tile each (e.g. SUM(대여건수), CNTD(대여소ID), 대여소당 평균)
 *   Compare : optional, up to 3 measures in the same order (e.g. SUM(지난달대여건수))
 *             -> "▲ 1.0% 지난달 대비" under the matching tile
 * Put no dimensions on this sheet: each tile shows the total of its measure.
 */
(function () {
  const U = window.ExtUtil;

  const THEMES = {
    dark: { label: '다크', bg: 'transparent', backdrop: '#0d1016', tileBg: '#11151d', tileBorder: '#1e2531', text: '#e9eef6', muted: '#8b95a7', upColor: '#3dffa0', downColor: '#ff6b6b' },
    light: { label: '라이트', bg: 'transparent', backdrop: '#f3f4f6', tileBg: '#ffffff', tileBorder: '#e3e6eb', text: '#1d2433', muted: '#6b7385', upColor: '#2f9e44', downColor: '#e03131' },
    navy: { label: '네이비', bg: 'transparent', backdrop: '#0a1424', tileBg: '#0f1b2d', tileBorder: '#1f3150', text: '#eaf2ff', muted: '#8ea3c2', upColor: '#69db7c', downColor: '#ff8787' }
  };

  const DEFAULTS = Object.assign({
    theme: 'dark',
    layout: 'row',            // row | column
    gap: 12,
    radius: 14,
    fontScale: 1,
    showChange: true,
    compareLabel: '지난달 대비',
    changeDecimals: 1,
    label1: '', unit1: '', sub1: '', decimals1: 0,
    label2: '', unit2: '', sub2: '', decimals2: 0,
    label3: '', unit3: '', sub3: '', decimals3: 0
  }, THEMES.dark);

  const tileFields = (n) => [
    { key: 'label' + n, label: `${n}번 이름`, type: 'text', placeholder: '비우면 필드 이름' },
    { key: 'unit' + n, label: `${n}번 단위`, type: 'text', placeholder: '숫자 바로 뒤 (예: 건)' },
    { key: 'sub' + n, label: `${n}번 아래 글`, type: 'text', placeholder: '증감이 없을 때 보이는 작은 글 (예: 곳)' },
    { key: 'decimals' + n, label: `${n}번 소수 자리`, type: 'range', min: 0, max: 2, step: 1 }
  ];

  const SECTIONS = [
    { title: '카드', open: true, fields: [
      { key: 'layout', label: '배치', type: 'select', options: [['row', '가로로 나란히'], ['column', '세로로 쌓기']] },
      { key: 'gap', label: '카드 간격', type: 'range', min: 0, max: 32, step: 2 },
      { key: 'radius', label: '모서리 둥글기', type: 'range', min: 0, max: 28, step: 2 },
      { key: 'fontScale', label: '글자 크기', type: 'range', min: 0.7, max: 1.6, step: 0.05 },
      { key: 'showChange', label: '증감 표시', type: 'check', hint: 'Compare 칸에 지난 기간 값이 있을 때' },
      { key: 'compareLabel', label: '증감 뒤 글', type: 'text', placeholder: '예: 지난달 대비' },
      { key: 'changeDecimals', label: '증감 소수 자리', type: 'range', min: 0, max: 2, step: 1 }
    ] },
    { title: '카드별 이름 · 단위', open: true, fields: [...tileFields(1), ...tileFields(2), ...tileFields(3)] },
    { title: '색', fields: [
      { key: 'tileBg', label: '카드 배경', type: 'color' },
      { key: 'tileBorder', label: '카드 테두리', type: 'color' },
      { key: 'text', label: '숫자', type: 'color' },
      { key: 'muted', label: '이름 · 보조 글', type: 'color' },
      { key: 'upColor', label: '증가 색', type: 'color' },
      { key: 'downColor', label: '감소 색', type: 'color' }
    ] }
  ];

  function buildModel (state, cfg) {
    const vals = (state.enc.value || []).slice(0, 3);
    const cmps = (state.enc.compare || []).slice(0, 3);
    if (!vals.length) {
      return { error: '<b>Value</b>에 측정값을 1~3개 놓아 주세요 (예: 대여건수, 대여소ID 고유 카운트, 대여소당 평균).<br>' +
        '<span style="opacity:.75">Compare에 같은 순서로 지난 기간 값을 놓으면 증감이 표시됩니다. 이 시트에는 차원을 놓지 마세요.</span>' };
    }
    const sum = (f) => {
      let s = 0; let seen = false;
      for (const r of state.rows) { const v = U.num(r[f.name]); if (Number.isFinite(v)) { s += v; seen = true; } }
      return seen ? s : NaN;
    };
    const tiles = vals.map((f, i) => ({ name: U.cleanName(f.name), value: sum(f), prev: cmps[i] ? sum(cmps[i]) : NaN }));
    return { tiles, multiRow: state.rows.length > 1 };
  }

  function render (root, model, cfg, opts) {
    root.innerHTML = '';
    const W = root.clientWidth || 470;
    const H = root.clientHeight || 120;
    const n = model.tiles.length;
    const row = cfg.layout !== 'column';
    const tileW = row ? (W - cfg.gap * (n - 1)) / n : W;
    const tileH = row ? H : (H - cfg.gap * (n - 1)) / n;
    const fs = cfg.fontScale * Math.max(0.45, Math.min(1.4, Math.min(tileW / 150, tileH / 110)));
    const compact = tileH < 72;   // short tiles: drop the third line so nothing is cut off

    const wrap = U.el('div', `position:absolute;inset:0;display:flex;flex-direction:${row ? 'row' : 'column'};gap:${cfg.gap}px;background:${cfg.bg};`);
    model.tiles.forEach((t, i) => {
      const k = i + 1;
      const tile = U.el('div', `flex:1;min-width:0;box-sizing:border-box;padding:${(compact ? 6 : 14) * fs}px ${16 * fs}px;border-radius:${cfg.radius}px;` +
        `background:${cfg.tileBg};border:1px solid ${cfg.tileBorder};display:flex;flex-direction:column;justify-content:center;overflow:hidden;`);
      tile.appendChild(U.el('div', `font-size:${11.5 * fs}px;color:${cfg.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`, cfg['label' + k] || t.name));
      tile.appendChild(U.el('div', `font-size:${25 * fs}px;font-weight:700;color:${cfg.text};margin-top:${6 * fs}px;font-variant-numeric:tabular-nums;white-space:nowrap;letter-spacing:-0.01em;`,
        U.fmt(t.value, cfg['decimals' + k], cfg['unit' + k])));
      const ch = Number.isFinite(t.prev) && t.prev !== 0 ? (t.value - t.prev) / Math.abs(t.prev) : NaN;
      if (compact) {
        // no third line
      } else if (cfg.showChange && Number.isFinite(ch)) {
        const up = ch >= 0;
        tile.appendChild(U.el('div', `font-size:${11 * fs}px;margin-top:${4 * fs}px;color:${up ? cfg.upColor : cfg.downColor};white-space:nowrap;`,
          `${up ? '▲' : '▼'} ${Math.abs(ch * 100).toFixed(cfg.changeDecimals)}% ${cfg.compareLabel}`));
      } else if (cfg['sub' + k]) {
        tile.appendChild(U.el('div', `font-size:${11 * fs}px;margin-top:${4 * fs}px;color:${cfg.muted};white-space:nowrap;`, cfg['sub' + k]));
      }
      wrap.appendChild(tile);
    });
    root.appendChild(wrap);
  }

  function sampleModel () {
    return { tiles: [
      { name: '대여건수', value: 389603, prev: 385595 },
      { name: '대여소ID', value: 2700, prev: NaN },
      { name: '대여소당 평균', value: 144.3, prev: NaN }
    ] };
  }

  window.ExtCore = { SETTINGS_KEY: 'kpiCardsConfig', DEFAULTS, THEMES, SECTIONS, PREVIEW_SIZE: { w: 470, h: 120 }, buildModel, render, sampleModel };
})();
