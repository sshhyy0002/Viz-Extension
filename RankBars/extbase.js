'use strict';

/*
 * ExtUtil — small helpers shared by the RankBars, HourBars and KPI Cards extensions.
 * The same file is copied into each extension folder so every folder also works on its own.
 */
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // Merge saved settings over the defaults, keeping each value's type
  function mergeConfig (defaults, saved) {
    const cfg = Object.assign({}, defaults);
    if (saved && typeof saved === 'object') {
      for (const k in defaults) {
        if (saved[k] === undefined || saved[k] === null) continue;
        const d = defaults[k];
        if (typeof d === 'number') cfg[k] = Number(saved[k]);
        else if (typeof d === 'boolean') cfg[k] = saved[k] === true || saved[k] === 'true';
        else cfg[k] = saved[k];
      }
    }
    return cfg;
  }

  function num (dv) {
    if (!dv) return NaN;
    const v = dv.value;
    if (v === null || v === undefined || v === '') return NaN;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }

  function text (dv) {
    if (!dv || dv.value === null || dv.value === undefined || dv.formattedValue === 'Null') return '';
    return String(dv.formattedValue !== undefined ? dv.formattedValue : dv.value);
  }

  // SUM(대여건수) / 합계(대여건수) -> 대여건수, CNTD(대여소ID) / 카운트(고유)(대여소ID) -> 대여소ID
  const AGG_NAME = /^(?:SUM|AVG|MIN|MAX|COUNT|COUNTD|CNTD|MEDIAN|ATTR|AGG|STDEV|STDEVP|VAR|VARP|합계|평균|최소값|최솟값|최대값|최댓값|카운트\(고유\)|고유 카운트|카운트|중앙값|특성|집계|표준 편차|분산)\((.*)\)$/;
  function cleanName (n) { return String(n || '').replace(AGG_NAME, '$1'); }

  function fmt (v, decimals, unit) {
    if (!Number.isFinite(v)) return '–';
    const d = Number(decimals) || 0;
    return v.toLocaleString('ko-KR', { maximumFractionDigits: d, minimumFractionDigits: d }) + (unit || '');
  }

  function pct (v, decimals) {
    if (!Number.isFinite(v)) return '–';
    return (v * 100).toFixed(decimals === undefined ? 1 : decimals) + '%';
  }

  function naturalCompare (a, b) {
    const na = Number(a); const nb = Number(b);
    if (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a).localeCompare(String(b), 'ko', { numeric: true });
  }

  function esc (s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function el (tag, css, txt) {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function svg (tag, attrs, txt) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const k in attrs || {}) n.setAttribute(k, attrs[k]);
    if (txt !== undefined) n.textContent = txt;
    return n;
  }

  function hexToRgb (hex) {
    let h = String(hex).trim().replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h, 16);
    if (!Number.isFinite(n)) return '0,0,0';
    return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
  }
  function hexA (hex, a) { return `rgba(${hexToRgb(hex)},${a})`; }

  function first (a) { return a && a.length ? a[0] : null; }

  // Group rows by a text key; sums the listed measure fields and keeps tuple ids
  function groupRows (rows, keyField, measureFields) {
    const map = new Map();
    for (const row of rows) {
      const key = keyField ? text(row[keyField.name]) : '';
      if (keyField && key === '') continue;
      let g = map.get(key);
      if (!g) { g = { key, sums: measureFields.map(() => 0), seen: measureFields.map(() => false), tupleIds: [] }; map.set(key, g); }
      measureFields.forEach((f, i) => { const v = num(row[f.name]); if (Number.isFinite(v)) { g.sums[i] += v; g.seen[i] = true; } });
      g.tupleIds.push(row.tupleId);
    }
    return [...map.values()].map((g) => ({ key: g.key, values: g.sums.map((s, i) => (g.seen[i] ? s : NaN)), tupleIds: g.tupleIds }));
  }

  window.ExtUtil = { mergeConfig, num, text, cleanName, fmt, pct, naturalCompare, esc, el, svg, hexToRgb, hexA, first, groupRows };
})();
