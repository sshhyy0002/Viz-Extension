'use strict';

// District Bar — dashboard extension main page.
(function () {
  const C = window.ExtCore, U = window.ExtUtil, K = window.DashKit;
  const state = { list: [], current: null, many: 0, note: '', tour: { on: false } };
  let tourTimer = null;

  function targets () {
    const names = K.listNames(K.config().targetSheets);
    const all = K.sheets();
    return names.length ? all.filter((w) => names.includes(w.name)) : all;
  }

  // 자치구 ranking: whole data source first, else a sheet that lists every 자치구 while it is unfiltered
  async function loadRanking () {
    const cfg = K.config();
    for (const ws of K.sheets()) {
      try {
        const rows = await K.fullTable(ws, [cfg.field, cfg.valueField]);
        if (rows) {
          const m = new Map();
          for (const [g, v] of rows) { const n = U.text(g); if (n) m.set(n, (m.get(n) || 0) + (U.num(v) || 0)); }
          if (m.size) { state.list = [...m.entries()].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total); return; }
        }
      } catch (e) { /* try the next sheet */ }
    }
    const sheet = K.sheetByName(cfg.rankSheet);
    if (!sheet) return;
    const t = await K.summaryRows(sheet);
    const gc = t.columns.find((c) => K.same(c.fieldName, cfg.field));
    const vc = t.columns.find((c) => K.same(c.fieldName, cfg.valueField));
    if (!gc) return;
    const m = new Map();
    for (const r of t.rows) { const n = U.text(r[gc.index]); if (n) m.set(n, (m.get(n) || 0) + (vc ? U.num(r[vc.index]) || 0 : 0)); }
    if (m.size >= state.list.length) state.list = [...m.entries()].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
  }

  async function readCurrent () {
    const field = K.config().field;
    const found = new Set();
    for (const ws of K.sheets()) {
      const { sel, filt } = await K.valuesOf(ws, field);
      sel.forEach((v) => found.add(v));
      filt.forEach((v) => found.add(v));
    }
    const vals = [...found];
    const rank = (n) => { const i = state.list.findIndex((g) => g.name === n); return i < 0 ? 999 : i; };
    vals.sort((a, b) => rank(a) - rank(b));
    state.current = vals[0] || null;
    state.many = vals.length;
  }

  async function clearMarks () {
    for (const ws of K.sheets()) { try { await ws.clearSelectedMarksAsync(); } catch (e) { /* nothing selected */ } }
  }

  async function go (name, fromTour) {
    if (!fromTour && state.tour.on) stopTour();
    const field = K.config().field;
    await K.quietly(async () => {
      await clearMarks();
      for (const ws of targets()) {
        try { await ws.applyFilterAsync(field, [name], tableau.FilterUpdateType.Replace); } catch (e) { /* the sheet has no such field */ }
      }
    });
    state.current = name; state.many = 1; state.note = '';
    draw();
  }

  function order () {
    return K.config().tourOrder === 'name' ? [...state.list].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko')) : state.list;
  }

  function stopTour () { clearInterval(tourTimer); tourTimer = null; state.tour = { on: false }; }

  function toggleTour () {
    if (state.tour.on) { stopTour(); draw(); return; }
    if (!state.list.length) { state.note = '순위를 읽지 못해 투어를 시작할 수 없어요'; draw(); return; }
    state.tour = { on: true };
    const next = () => {
      const L = order(), i = L.findIndex((g) => g.name === state.current);
      go(L[(i + 1) % L.length].name, true);
    };
    next();
    tourTimer = setInterval(next, Math.max(2, Number(K.config().tourSeconds) || 4) * 1000);
  }

  // stations of the chosen 자치구 (or all) from the whole table, as a CSV file
  async function downloadCsv () {
    const cfg = K.config();
    let table = null;
    for (const ws of K.sheets()) { try { table = await K.fullTableAll(ws, cfg.field); } catch (e) { table = null; } if (table) break; }
    if (!table) { state.note = 'CSV: 전체 데이터를 읽지 못했어요 ("전체 데이터" 권한 확인)'; draw(); return; }
    const gi = table.columns.findIndex((c) => K.same(c, cfg.field));
    const rows = state.current ? table.rows.filter((r) => String(r[gi] === null || r[gi] === undefined ? "" : r[gi]).trim() === state.current) : table.rows;
    const esc = (v) => { const t = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const text = '\ufeff' + [table.columns.map(esc).join(','), ...rows.map((r) => r.map((d) => esc(d && d.value !== undefined ? d.value : d)).join(','))].join('\r\n');
    const name = `따릉이_${state.current || '전체'}_대여소_${rows.length}곳.csv`;
    if (typeof tableau.extensions.__saveFile === 'function') {   // web version: no downloads, show a copy box
      tableau.extensions.__saveFile(name, text); return;
    }
    try {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      state.note = `${name} 저장`;
    } catch (e) {
      try { await navigator.clipboard.writeText(text); state.note = 'CSV를 클립보드에 복사했어요 (엑셀에 붙여넣기)'; } catch (e2) { state.note = 'CSV 저장이 막혀 있어요'; }
    }
    draw();
    setTimeout(() => { state.note = ''; draw(); }, 4000);
  }

  async function clear () {
    if (state.tour.on) stopTour();
    const field = K.config().field;
    await K.quietly(async () => {
      await clearMarks();
      for (const ws of targets()) { try { await ws.clearFilterAsync(field); } catch (e) { /* no such filter */ } }
    });
    state.current = null; state.many = 0;
    draw();
  }

  function step (d) {
    if (!state.list.length) { state.note = '순위를 읽지 못했어요 · 구성에서 "순위 대체 시트"를 지정하세요'; draw(); return; }
    const i = state.list.findIndex((g) => g.name === state.current);
    const n = state.list.length;
    const next = i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n;
    go(state.list[next].name);
  }

  function draw () { C.render(document.getElementById('root'), state, K.config(), { step, clear, pick: (n) => go(n), tour: toggleTour, csv: downloadCsv }); }

  K.boot({
    onReady: async () => { await loadRanking(); await readCurrent(); draw(); },
    onChange: async (why) => {
      if (why === 'resize') return draw();
      if (why === 'settings') await loadRanking();
      if (!state.list.length) await loadRanking();
      await readCurrent();
      draw();
    }
  });
})();
