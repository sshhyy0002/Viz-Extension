'use strict';

/*
 * Rank Bars — horizontal bars ranked by value, with optional change vs a previous value.
 *   Category : the items to rank, e.g. 자치구
 *   Value    : 1st = value, 2nd (optional) = previous value -> ▲/▼ change
 * Clicking a bar selects its marks in Tableau (use it as a dashboard filter source).
 */
(function () {
  const U = window.ExtUtil;

  const THEMES = {
    dark: { label: '다크', bg: '#11151d', text: '#e9eef6', muted: '#8b95a7', track: '#1c2430', barColor: '#3dffa0', upColor: '#3dffa0', downColor: '#ff6b6b' },
    light: { label: '라이트', bg: '#ffffff', text: '#1d2433', muted: '#6b7385', track: '#eef0f3', barColor: '#1f9d55', upColor: '#2f9e44', downColor: '#e03131' },
    navy: { label: '네이비', bg: '#0f1b2d', text: '#eaf2ff', muted: '#8ea3c2', track: '#1a2a42', barColor: '#4dabf7', upColor: '#69db7c', downColor: '#ff8787' }
  };

  const DEFAULTS = Object.assign({
    theme: 'dark',
    title: '',                 // empty = "<category>별 <measure>"
    sort: 'desc',              // desc | asc
    topN: 10,                  // 0 = all
    showRank: false,
    showValue: true,
    showChange: true,
    unit: '',
    decimals: 0,
    changeLabel: '',           // e.g. 지난달 대비 (shown in the header)
    fontScale: 1,
    barThickness: 0.5          // share of each row
  }, THEMES.dark);

  const SECTIONS = [
    { title: '막대', open: true, fields: [
      { key: 'title', label: '제목', type: 'text', placeholder: '비우면 "자치구별 대여건수"처럼 자동' },
      { key: 'topN', label: '표시 개수', type: 'range', min: 0, max: 30, step: 1, hint: '0 = 전부' },
      { key: 'sort', label: '정렬', type: 'select', options: [['desc', '큰 값부터'], ['asc', '작은 값부터']] },
      { key: 'barColor', label: '막대 색', type: 'color' },
      { key: 'barThickness', label: '막대 두께', type: 'range', min: 0.2, max: 0.9, step: 0.05 },
      { key: 'showRank', label: '순위 번호', type: 'check' },
      { key: 'showValue', label: '값 표시', type: 'check' },
      { key: 'unit', label: '단위', type: 'text', placeholder: '예: 건' },
      { key: 'decimals', label: '소수 자리', type: 'range', min: 0, max: 2, step: 1 }
    ] },
    { title: '증감 (Value에 두 번째 값이 있을 때)', open: true, fields: [
      { key: 'showChange', label: '증감 표시', type: 'check' },
      { key: 'changeLabel', label: '증감 머리글', type: 'text', placeholder: '예: 지난달 대비' },
      { key: 'upColor', label: '증가 색', type: 'color' },
      { key: 'downColor', label: '감소 색', type: 'color' }
    ] },
    { title: '글자 · 배경', fields: [
      { key: 'bg', label: '배경', type: 'color' },
      { key: 'text', label: '글자', type: 'color' },
      { key: 'muted', label: '보조 글자', type: 'color' },
      { key: 'track', label: '막대 바탕', type: 'color' },
      { key: 'fontScale', label: '글자 크기', type: 'range', min: 0.7, max: 1.6, step: 0.05 }
    ] }
  ];

  function buildModel (state, cfg) {
    const cat = U.first(state.enc.category);
    const vals = state.enc.value || [];
    if (!cat || !vals.length) {
      return { error: '<b>Category</b>에 순위를 매길 항목(예: 자치구), <b>Value</b>에 값(예: 대여건수)을 놓아 주세요.<br>' +
        '<span style="opacity:.75">Value에 지난 기간 값을 하나 더 놓으면 증감(▲▼)이 표시됩니다.</span>' };
    }
    const groups = U.groupRows(state.rows, cat, vals.slice(0, 2));
    const items = groups.map((g) => ({ name: g.key, value: g.values[0], prev: vals[1] ? g.values[1] : NaN, tupleIds: g.tupleIds }))
      .filter((i) => Number.isFinite(i.value));
    return { catName: U.cleanName(cat.name), measureName: U.cleanName(vals[0].name), hasPrev: !!vals[1], items };
  }

  function render (root, model, cfg, opts) {
    root.innerHTML = '';
    const W = root.clientWidth || 400;
    const H = root.clientHeight || 300;
    const fs = cfg.fontScale * Math.max(0.8, Math.min(1.25, W / 420));
    let items = [...model.items].sort((a, b) => (cfg.sort === 'asc' ? a.value - b.value : b.value - a.value));
    const ranks = new Map([...model.items].sort((a, b) => b.value - a.value).map((it, i) => [it.name, i + 1]));
    if (cfg.topN > 0) items = items.slice(0, cfg.topN);
    const max = Math.max(1e-9, ...items.map((i) => Math.abs(i.value)));
    const showChange = cfg.showChange && model.hasPrev;
    const anySel = opts.selected && opts.selected.size > 0;

    const wrap = U.el('div', `position:absolute;inset:0;padding:${12 * fs}px ${14 * fs}px;box-sizing:border-box;display:flex;flex-direction:column;background:${cfg.bg};color:${cfg.text};`);
    const head = U.el('div', `display:flex;justify-content:space-between;align-items:baseline;margin-bottom:${8 * fs}px;`);
    head.appendChild(U.el('div', `font-size:${12.5 * fs}px;font-weight:700;color:${cfg.muted};`, cfg.title || `${model.catName}별 ${model.measureName}`));
    if (showChange && cfg.changeLabel) head.appendChild(U.el('div', `font-size:${10.5 * fs}px;color:${cfg.muted};`, cfg.changeLabel));
    wrap.appendChild(head);

    const list = U.el('div', 'flex:1;display:flex;flex-direction:column;min-height:0;overflow-y:auto;');
    // fit every row in the sheet when possible; scroll only below 14px per row
    const avail = H - 24 * fs - 12.5 * fs * 1.4 - 8 * fs;
    const rowH = Math.max(14, Math.min(34 * fs, avail / Math.max(1, items.length)));
    const rowFont = Math.min(12 * fs, rowH * 0.62);
    const nameW = Math.min(W * 0.3, Math.max(...items.map((i) => i.name.length), 2) * 12.5 * fs + (cfg.showRank ? 18 * fs : 0));

    for (const it of items) {
      const sel = it.tupleIds.some((id) => opts.selected.has(id));
      const row = U.el('div', `display:flex;align-items:center;gap:${8 * fs}px;height:${rowH}px;flex:none;cursor:pointer;opacity:${anySel && !sel ? 0.35 : 1};`);
      row.dataset.hit = '1';
      const name = U.el('div', `width:${nameW}px;flex:none;font-size:${rowFont}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${sel ? 'font-weight:700;' : ''}`);
      if (cfg.showRank) name.appendChild(U.el('span', `display:inline-block;width:${18 * fs}px;color:${cfg.muted};font-size:${10.5 * fs}px;`, String(ranks.get(it.name))));
      name.appendChild(document.createTextNode(it.name));
      row.appendChild(name);
      const track = U.el('div', `flex:1;height:${Math.max(4, rowH * cfg.barThickness)}px;background:${cfg.track};border-radius:3px;overflow:hidden;`);
      track.appendChild(U.el('div', `width:${(Math.abs(it.value) / max) * 100}%;height:100%;background:${cfg.barColor};border-radius:3px;transition:width .3s;`));
      row.appendChild(track);
      if (cfg.showValue) row.appendChild(U.el('div', `flex:none;min-width:${52 * fs}px;text-align:right;font-size:${Math.min(11 * fs, rowFont)}px;color:${cfg.muted};font-variant-numeric:tabular-nums;`, U.fmt(it.value, cfg.decimals, cfg.unit)));
      if (showChange) {
        const ch = Number.isFinite(it.prev) && it.prev !== 0 ? (it.value - it.prev) / Math.abs(it.prev) : NaN;
        const up = ch >= 0;
        row.appendChild(U.el('div', `flex:none;width:${50 * fs}px;text-align:right;font-size:${Math.min(10.5 * fs, rowFont)}px;font-variant-numeric:tabular-nums;color:${Number.isFinite(ch) ? (up ? cfg.upColor : cfg.downColor) : cfg.muted};`,
          Number.isFinite(ch) ? `${up ? '▲' : '▼'} ${Math.abs(ch * 100).toFixed(Math.abs(ch) >= 0.1 ? 0 : 1)}%` : '–'));
      }
      row.addEventListener('mousemove', (e) => opts.hover(it.tupleIds[0], e));
      row.addEventListener('mouseleave', (e) => opts.hover(null, e));
      row.addEventListener('click', (e) => { e.stopPropagation(); opts.select(it.tupleIds, e); });
      list.appendChild(row);
    }
    wrap.appendChild(list);
    root.appendChild(wrap);
  }

  function sampleModel () {
    const names = ['서초구', '영등포구', '성동구', '서대문구', '종로구', '마포구', '중구', '강서구', '강남구', '송파구', '광진구', '동작구'];
    const vals = [43820, 41588, 34940, 22080, 21510, 21130, 20210, 19020, 17390, 14720, 13310, 12020];
    const prevs = [52112, 36505, 26707, 21400, 20950, 20810, 19840, 19900, 17010, 14950, 12800, 12560];
    return { catName: '자치구', measureName: '대여건수', hasPrev: true, items: names.map((n, i) => ({ name: n, value: vals[i], prev: prevs[i], tupleIds: [i + 1] })) };
  }

  window.ExtCore = { SETTINGS_KEY: 'rankBarsConfig', DEFAULTS, THEMES, SECTIONS, PREVIEW_SIZE: { w: 470, h: 300 }, buildModel, render, sampleModel };
})();
