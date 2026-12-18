'use strict';

/*
 * Spike Map — Tableau viz extension (main page)
 *
 * Marks card tiles (see spikeMap.trex):
 *   point     one row per place (e.g. 대여소명 or 대여소ID). Recommended; used as the label.
 *   location  two fields: latitude and longitude (order does not matter if the
 *             names contain 위도/경도 or lat/lon)
 *   height    measure for spike height (e.g. SUM(대여건수)). Required.
 *   group     optional dimension (e.g. 자치구): ranking panel, colour by group
 *
 * The look is set in "Format Extension" (config.html) and saved with the workbook.
 */
(function () {
  const SETTINGS_KEY = 'spikeConfig';
  let worksheet = null;
  let map = null;
  let config = SpikeCore.mergeConfig(null);
  const state = { rows: [], points: [], enc: {}, selected: new Set(), meta: {} };

  window.addEventListener('load', async () => {
    try {
      await tableau.extensions.initializeAsync({ configure: openFormatDialog });
      worksheet = tableau.extensions.worksheetContent.worksheet;
      config = loadConfig();

      map = SpikeCore.create(document.getElementById('map'), { onHover: hover, onClick: click });
      map.setConfig(config);

      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
      safeListen(worksheet, 'MarkSelectionChanged', refreshSelection);
      safeListen(tableau.extensions.settings, 'SettingsChanged', () => { config = loadConfig(); map.setConfig(config); });

      await refresh();
    } catch (err) {
      showMessage('Failed to start the extension.<br>' + esc(errText(err)));
      console.error(err);
    }
  });

  // ---------------------------------------------------------------------------
  async function openFormatDialog () {
    const url = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}config.html`;
    const pts = state.points.slice(0, 8000).map((p) => [round(p.lat, 6), round(p.lon, 6), p.value, p.group, p.label]);
    const payload = JSON.stringify({ config, points: pts, meta: state.meta, size: { w: window.innerWidth, h: window.innerHeight } });
    try {
      await tableau.extensions.ui.displayDialogAsync(url, payload, { width: 1100, height: 720, dialogStyle: tableau.DialogStyle && tableau.DialogStyle.Modal });
    } catch (err) {
      if (!(err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser)) console.warn(err);
    }
    config = loadConfig();
    map.setConfig(config);
  }

  function loadConfig () {
    try {
      const raw = tableau.extensions.settings.get(SETTINGS_KEY);
      return SpikeCore.mergeConfig(raw ? JSON.parse(raw) : null);
    } catch (e) {
      return SpikeCore.mergeConfig(null);
    }
  }

  // ---------------------------------------------------------------------------
  async function refresh () {
    try {
      const [enc, rows] = await Promise.all([getEncodingMap(), getSummaryRows()]);
      state.enc = enc;
      state.rows = rows;
      const msg = buildPoints();
      if (msg) { showMessage(msg); map.setData([], {}); return; }
      hideMessage();
      map.setData(state.points, state.meta);
      await refreshSelection();
    } catch (err) {
      showMessage('Could not read data from Tableau.<br>' + esc(errText(err)));
      console.error(err);
    }
  }

  async function getEncodingMap () {
    const spec = await worksheet.getVisualSpecificationAsync();
    const map = {};
    if (spec.activeMarksSpecificationIndex < 0) return map;
    const marks = spec.marksSpecifications[spec.activeMarksSpecificationIndex];
    for (const e of marks.encodings) (map[e.id] = map[e.id] || []).push(e.field);
    return map;
  }

  async function getSummaryRows () {
    const reader = await worksheet.getSummaryDataReaderAsync(undefined, { ignoreSelection: true });
    const rows = [];
    try {
      for (let p = 0; p < reader.pageCount; p++) {
        const page = await reader.getPageAsync(p);
        for (const r of page.data) {
          const row = { tupleId: rows.length + 1 };
          for (const c of page.columns) row[c.fieldName] = r[c.index];
          rows.push(row);
        }
      }
    } finally {
      await reader.releaseAsync();
    }
    return rows;
  }

  // Returns an error message, or '' when points were built
  function buildPoints () {
    const loc = state.enc.location || [];
    const heightF = first(state.enc.height);
    if (loc.length < 2 || !heightF) {
      return 'Marks 카드에 <b>Location</b>(위도, 경도 두 개)과 <b>Height</b>(예: 대여 건수)를 놓아 주세요.<br>' +
        '<span style="opacity:.7">Point: 대여소명 · Group: 자치구 (선택)</span><br>' +
        '<span style="opacity:.7">색, 기울기, 라벨은 Marks 카드의 <b>익스텐션 서식 지정</b>에서 바꿀 수 있습니다.</span>';
    }
    const [latF, lonF] = pickLatLon(loc[0], loc[1]);
    const groupF = first(state.enc.group);
    const pointF = first(state.enc.point);
    state.meta = { valueName: cleanName(heightF.name), groupName: groupF ? cleanName(groupF.name) : '' };

    const pts = [];
    for (const row of state.rows) {
      const lat = num(row[latF.name]);
      const lon = num(row[lonF.name]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const value = num(row[heightF.name]);
      if (!Number.isFinite(value)) continue;
      pts.push({
        lat, lon, value,
        group: groupF && row[groupF.name] ? String(row[groupF.name].formattedValue) : '',
        label: pointF && row[pointF.name] ? String(row[pointF.name].formattedValue) : '',
        tupleId: row.tupleId
      });
    }
    state.points = pts;
    return pts.length ? '' : '위도·경도 값이 있는 데이터가 없습니다.';
  }

  // Decide which field is latitude: by name first, then by value range
  function pickLatLon (a, b) {
    const isLat = (f) => /(^|[^a-z])lat|위도|y좌표|y_좌표/i.test(f.name);
    const isLon = (f) => /lon|lng|경도|x좌표|x_좌표/i.test(f.name);
    if (isLat(b) || isLon(a)) return [b, a];
    if (isLat(a) || isLon(b)) return [a, b];
    const over90 = (f) => state.rows.some((r) => Math.abs(num(r[f.name])) > 90);
    if (over90(a) && !over90(b)) return [b, a];
    return [a, b];
  }

  async function refreshSelection () {
    const sel = new Set();
    try {
      const res = await worksheet.getSelectedMarksAsync();
      const table = res && res.data && res.data[0];
      if (table && table.data.length) {
        const names = table.columns.map((c) => c.fieldName).filter((n) => state.rows.length && n in state.rows[0]);
        const key = (get) => names.map((n) => String(get(n))).join('\u0000');
        const idx = Object.fromEntries(table.columns.map((c) => [c.fieldName, c.index]));
        const keys = new Set(table.data.map((r) => key((n) => r[idx[n]].value)));
        const byTuple = new Map(state.points.map((p, i) => [p.tupleId, i]));
        for (const row of state.rows) {
          if (keys.has(key((n) => (row[n] ? row[n].value : undefined))) && byTuple.has(row.tupleId)) sel.add(byTuple.get(row.tupleId));
        }
      }
    } catch (e) {
      console.warn('getSelectedMarksAsync failed', e);
    }
    state.selected = sel;
    map.setSelected(sel);
  }

  // ---------------------------------------------------------------------------
  function hover (p, ev) {
    if (!worksheet || typeof worksheet.hoverTupleAsync !== 'function') return;
    worksheet.hoverTupleAsync(p ? p.tupleId : NaN, { tooltipAnchorPoint: { x: ev.pageX, y: ev.pageY } }).catch(() => {});
  }

  async function click (p, index, ev) {
    try {
      if (!p) {
        if (state.selected.size === 0) return;
        if (typeof worksheet.clearSelectedMarksAsync === 'function') await worksheet.clearSelectedMarksAsync();
        else await worksheet.selectTuplesAsync([], tableau.SelectOptions.Simple, {});
        state.selected = new Set();
      } else {
        const next = new Set(ev.ctrlKey || ev.metaKey ? state.selected : []);
        if (state.selected.has(index) && next.has(index)) next.delete(index);
        else if (!(state.selected.has(index) && state.selected.size === 1)) next.add(index);
        const tuples = [...next].map((i) => state.points[i].tupleId);
        await worksheet.selectTuplesAsync(tuples, tableau.SelectOptions.Simple, { tooltipAnchorPoint: { x: ev.pageX, y: ev.pageY } });
        state.selected = next;
      }
    } catch (err) {
      console.warn('selection failed', err);
    }
    map.setSelected(state.selected);
  }

  // ---------------------------------------------------------------------------
  function num (dv) {
    if (!dv) return NaN;
    const v = dv.value;
    if (v === null || v === undefined || v === '') return NaN;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }
  // SUM(대여건수) -> 대여건수
  function cleanName (n) { return String(n).replace(/^(?:SUM|AVG|MIN|MAX|COUNT|COUNTD|CNTD|MEDIAN|ATTR|AGG|STDEV|STDEVP|VAR|VARP|합계|평균|최소값|최솟값|최대값|최댓값|카운트\(고유\)|고유 카운트|카운트|중앙값|특성|집계|표준 편차|분산)\((.*)\)$/, '$1'); }
  function round (v, d) { const k = Math.pow(10, d); return Math.round(v * k) / k; }
  function safeListen (target, name, fn) {
    try { const t = tableau.TableauEventType[name]; if (t) target.addEventListener(t, fn); } catch (e) { /* unsupported */ }
  }
  function first (a) { return a && a.length ? a[0] : null; }
  function errText (e) { return String((e && e.message) || e); }
  function esc (s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function showMessage (html) {
    const m = document.getElementById('message');
    m.innerHTML = '<div>' + html + '</div>';
    m.style.display = 'flex';
  }
  function hideMessage () { document.getElementById('message').style.display = 'none'; }
})();
