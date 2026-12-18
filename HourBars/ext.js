'use strict';

/*
 * Generic main page for RankBars, HourBars and KPI Cards.
 * Everything specific to one extension lives in its core file (window.ExtCore):
 *   ExtCore.SETTINGS_KEY, DEFAULTS, buildModel(state, cfg), render(root, model, cfg, opts)
 * This file reads Tableau's data, keeps the selection, saves settings and opens
 * the Format Extension dialog (config.html).
 */
(function () {
  const C = window.ExtCore;
  const U = window.ExtUtil;
  let worksheet = null;
  let cfg = U.mergeConfig(C.DEFAULTS, null);
  const state = { rows: [], enc: {}, columns: {}, model: null, selected: new Set() };

  window.addEventListener('load', async () => {
    try {
      await tableau.extensions.initializeAsync({ configure: openFormatDialog });
      worksheet = tableau.extensions.worksheetContent.worksheet;
      cfg = loadConfig();
      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
      listen(worksheet, 'MarkSelectionChanged', () => refreshSelection(false));   // the event object must not be taken as "quiet"
      listen(tableau.extensions.settings, 'SettingsChanged', () => { cfg = loadConfig(); rebuild(); });
      let t = null;
      window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 100); });
      document.getElementById('root').addEventListener('click', (e) => {
        if (!e.target.closest('[data-hit]')) select(null, e);
      });
      await refresh();
    } catch (err) {
      showMessage('Failed to start the extension.<br>' + U.esc(errText(err)));
      console.error(err);
    }
  });

  function loadConfig () {
    try {
      const raw = tableau.extensions.settings.get(C.SETTINGS_KEY);
      return U.mergeConfig(C.DEFAULTS, raw ? JSON.parse(raw) : null);
    } catch (e) {
      return U.mergeConfig(C.DEFAULTS, null);
    }
  }

  async function openFormatDialog () {
    const url = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}config.html`;
    const payload = JSON.stringify({ config: cfg, model: state.model && !state.model.error ? state.model : null, size: { w: window.innerWidth, h: window.innerHeight } });
    try {
      await tableau.extensions.ui.displayDialogAsync(url, payload, { width: 1000, height: 700, dialogStyle: tableau.DialogStyle && tableau.DialogStyle.Modal });
    } catch (err) {
      if (!(err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser)) console.warn(err);
    }
    cfg = loadConfig();
    rebuild();
  }

  async function refresh () {
    try {
      const [enc, data] = await Promise.all([getEncodingMap(), getSummaryData()]);
      state.enc = enc;
      state.rows = data.rows;
      state.columns = data.columns;
      state.extra = null;
      if (typeof C.loadExtra === 'function') {
        try { state.extra = await C.loadExtra(worksheet, state); } catch (e) { console.warn('extra data not available', e); }
      }
      await refreshSelection(true);
      rebuild();
    } catch (err) {
      showMessage('Could not read data from Tableau.<br>' + U.esc(errText(err)));
      console.error(err);
    }
  }

  function rebuild () {
    state.model = C.buildModel(state, cfg);
    draw();
  }

  function draw () {
    const root = document.getElementById('root');
    document.body.style.background = cfg.bg || 'transparent';
    if (!state.model || state.model.error) {
      root.innerHTML = '';
      showMessage(state.model ? state.model.error : 'Loading...');
      return;
    }
    hideMessage();
    C.render(root, state.model, cfg, { select, hover, selected: state.selected });
  }

  // ---------------------------------------------------------------------------
  // Selection: clicking a bar selects its marks in Tableau (drives dashboard actions)
  // ---------------------------------------------------------------------------
  async function select (tupleIds, ev) {
    if (!worksheet) return;
    try {
      if (!tupleIds || !tupleIds.length) {
        // clear even when our copy says nothing is selected (Tableau may not have reported it back)
        if (typeof worksheet.clearSelectedMarksAsync === 'function') await worksheet.clearSelectedMarksAsync();
        else await worksheet.selectTuplesAsync([], tableau.SelectOptions.Simple, {});
        state.selected = new Set();
      } else {
        const multi = ev && (ev.ctrlKey || ev.metaKey);
        const already = tupleIds.every((id) => state.selected.has(id));
        let next;
        if (multi) {
          next = new Set(state.selected);
          tupleIds.forEach((id) => (already ? next.delete(id) : next.add(id)));
        } else {
          next = already && state.selected.size === tupleIds.length ? new Set() : new Set(tupleIds);
        }
        if (next.size) await worksheet.selectTuplesAsync([...next], tableau.SelectOptions.Simple, {});
        else if (typeof worksheet.clearSelectedMarksAsync === 'function') await worksheet.clearSelectedMarksAsync();
        state.selected = next;
      }
    } catch (err) {
      console.warn('selection failed', err);
    }
    draw();
  }

  function hover (tupleId, ev) {
    if (!worksheet || typeof worksheet.hoverTupleAsync !== 'function') return;
    worksheet.hoverTupleAsync(tupleId || NaN, { tooltipAnchorPoint: { x: ev.pageX, y: ev.pageY } }).catch(() => {});
  }

  async function refreshSelection (quiet) {
    const ids = new Set();
    try {
      const res = await worksheet.getSelectedMarksAsync();
      const table = res && res.data && res.data[0];
      if (table && table.data.length && state.rows.length) {
        // match on dimension (text/date) columns only: measure values can come back rounded differently
        let cols = table.columns.filter((c) => c.fieldName in state.rows[0]);
        const dims = cols.filter((c) => { const t = String((state.columns[c.fieldName] || c).dataType || '').toLowerCase(); return t && !/(int|float|real|number)/.test(t); });
        if (dims.length) cols = dims;
        if (cols.length) {
          const key = (get) => cols.map((c) => String(get(c))).join('\u0000');
          const keys = new Set(table.data.map((r) => key((c) => { const d = r[c.index]; return d ? d.value : undefined; })));
          for (const row of state.rows) if (keys.has(key((c) => (row[c.fieldName] ? row[c.fieldName].value : undefined)))) ids.add(row.tupleId);
        }
      }
    } catch (e) { /* selection is optional */ }
    state.selected = ids;
    if (!quiet) draw();
  }

  // ---------------------------------------------------------------------------
  async function getEncodingMap () {
    const spec = await worksheet.getVisualSpecificationAsync();
    const map = {};
    if (spec.activeMarksSpecificationIndex < 0) return map;
    const marks = spec.marksSpecifications[spec.activeMarksSpecificationIndex];
    for (const e of marks.encodings) (map[e.id] = map[e.id] || []).push(e.field);
    return map;
  }

  async function getSummaryData () {
    const reader = await worksheet.getSummaryDataReaderAsync(undefined, { ignoreSelection: true });
    const rows = [];
    const columns = {};
    try {
      for (let p = 0; p < reader.pageCount; p++) {
        const page = await reader.getPageAsync(p);
        for (const c of page.columns) columns[c.fieldName] = c;
        for (const r of page.data) {
          const row = { tupleId: rows.length + 1 };
          for (const c of page.columns) row[c.fieldName] = r[c.index];
          rows.push(row);
        }
      }
    } finally {
      await reader.releaseAsync();
    }
    return { rows, columns };
  }

  function listen (target, name, fn) {
    try { const t = tableau.TableauEventType[name]; if (t) target.addEventListener(t, fn); } catch (e) { /* unsupported */ }
  }
  function errText (e) { return String((e && e.message) || e); }
  function showMessage (html) {
    const m = document.getElementById('message');
    m.innerHTML = '<div>' + html + '</div>';
    m.style.display = 'flex';
    m.style.color = cfg.muted || '#8b95a7';
    m.style.background = cfg.bg || '#11151d';
  }
  function hideMessage () { document.getElementById('message').style.display = 'none'; }
})();
