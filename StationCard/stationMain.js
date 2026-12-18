'use strict';

// Station Card — dashboard extension main page.
(function () {
  const C = window.ExtCore, U = window.ExtUtil, K = window.DashKit;
  let stations = [];        // [{ name, group, value, prev, lat, lon }]
  let partial = false;
  let model = { message: '데이터를 읽는 중…' };

  const num = (d) => (d === null || d === undefined ? NaN : U.num(d));

  async function loadStations () {
    const cfg = K.config();
    const map = K.sheetByName(cfg.mapSheet) || K.sheets()[0];
    const fields = [cfg.nameField, cfg.valueField, cfg.groupField, cfg.prevField, cfg.latField, cfg.lonField, cfg.idField];
    let rows = null;
    try { rows = await K.fullTable(map, fields); } catch (e) { rows = null; }
    if (rows) {
      // one row per station in the source; sum in case a station appears twice
      const m = new Map();
      for (const r of rows) {
        const name = U.text(r[0]); if (!name) continue;
        const group = U.text(r[2]);
        const key = group + '|' + name;
        const s = m.get(key) || { name, group, value: 0, prev: 0, lat: num(r[4]), lon: num(r[5]), id: U.text(r[6]), hasPrev: false };
        s.value += num(r[1]) || 0;
        if (Number.isFinite(num(r[3]))) { s.prev += num(r[3]); s.hasPrev = true; }
        m.set(key, s);
      }
      stations = [...m.values()].map((s) => Object.assign(s, { prev: s.hasPrev ? s.prev : NaN }));
      partial = false;
      return;
    }
    // fallback: the map sheet's own data (only what the sheet shows)
    if (!map) { stations = []; return; }
    let t = { columns: [], rows: [] };
    try { t = await K.summaryRows(map); } catch (e) { console.warn(e); }
    const col = (f) => (f ? t.columns.find((c) => K.same(c.fieldName, f)) : null);
    const cI = col(cfg.idField), cN = col(cfg.nameField) || cI, cV = col(cfg.valueField), cG = col(cfg.groupField), cP = col(cfg.prevField), cLa = col(cfg.latField), cLo = col(cfg.lonField);
    stations = cN && cV ? t.rows.map((r) => ({ id: cI ? U.text(r[cI.index]) : '', name: U.text(r[cN.index]), group: cG ? U.text(r[cG.index]) : '', value: U.num(r[cV.index]) || 0,
      prev: cP ? U.num(r[cP.index]) : NaN, lat: cLa ? U.num(r[cLa.index]) : NaN, lon: cLo ? U.num(r[cLo.index]) : NaN })) : [];
    partial = true;
  }

  async function update () {
    const cfg = K.config();
    if (!stations.length) { model = { message: `"${cfg.mapSheet}" 시트에서 ${cfg.nameField} · ${cfg.valueField} 필드를 찾지 못했어요. 구성에서 이름을 확인해 주세요.` }; return draw(); }
    const map = K.sheetByName(cfg.mapSheet);
    // 1) stations selected on the map
    let picked = [];
    if (map) {
      const byName = (await K.valuesOf(map, cfg.nameField)).sel;
      const byId = cfg.idField ? (await K.valuesOf(map, cfg.idField)).sel : new Set();
      picked = stations.filter((s) => byName.has(s.name) || (s.id && byId.has(s.id)));
    }
    // 2) the chosen 자치구, from any sheet
    const groups = new Set();
    for (const ws of K.sheets()) {
      const { sel, filt } = await K.valuesOf(ws, cfg.groupField);
      sel.forEach((g) => groups.add(g)); filt.forEach((g) => groups.add(g));
    }
    const byVal = (a, b) => b.value - a.value;
    let st, why;
    if (picked.length) { st = picked.sort(byVal)[0]; why = picked.length > 1 ? `선택한 ${picked.length}곳 중 1위` : '지도에서 선택'; }
    else if (groups.size) {
      const inG = stations.filter((s) => groups.has(s.group)).sort(byVal);
      st = inG[0]; why = st ? `${[...groups].join(', ')} 1위` : '';
    } else { st = [...stations].sort(byVal)[0]; why = '전체 1위'; }
    if (!st) { model = { message: '선택한 곳에 대여소가 없어요.' }; return draw(); }
    const sameGu = stations.filter((s) => s.group === st.group).sort(byVal);
    const all = [...stations].sort(byVal);
    model = {
      st, why, partial,
      guRank: sameGu.indexOf(st) + 1, guCount: sameGu.length,
      guAvg: sameGu.reduce((a, s) => a + s.value, 0) / Math.max(1, sameGu.length),
      cityRank: partial ? 0 : all.indexOf(st) + 1, cityCount: all.length
    };
    draw();
  }

  function draw () { C.render(document.getElementById('root'), model, K.config()); }

  K.boot({
    onReady: async () => { await loadStations(); await update(); },
    onChange: async (why) => {
      if (why === 'resize') return draw();
      if (why === 'settings' || partial) await loadStations();
      await update();
    }
  });
})();
