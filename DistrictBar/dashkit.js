'use strict';

/*
 * Dash kit — shared helpers for the 따릉이 dashboard extensions (District Bar, Station Card).
 *   DashKit.boot({ onReady, onChange })  initialise, load settings, listen to every sheet
 *   DashKit.sheets()                     dashboard worksheets
 *   DashKit.fullTable(sheet, fields)     whole data-source table (needs "full data"), or null
 *   DashKit.summaryRows(sheet)           the sheet's own (filtered) summary data
 *   DashKit.valuesOf(sheet, field)       values of a field in the sheet's selection and filters
 */
(function () {
  const U = window.ExtUtil;
  const C = () => window.ExtCore;
  let cfg = null;
  let timer = null;
  let busy = 0;

  const load = () => {
    try {
      const raw = tableau.extensions.settings.get(C().SETTINGS_KEY);
      return U.mergeConfig(C().DEFAULTS, raw ? JSON.parse(raw) : null);
    } catch (e) { return U.mergeConfig(C().DEFAULTS, null); }
  };

  async function boot ({ onReady, onChange }) {
    try {
      await tableau.extensions.initializeAsync({ configure: () => openDialog(onChange) });
      cfg = load();
      try { tableau.extensions.settings.addEventListener(tableau.TableauEventType.SettingsChanged, () => { cfg = load(); onChange('settings'); }); } catch (e) { /* older versions */ }
      const fire = (why) => { if (busy) return; clearTimeout(timer); timer = setTimeout(() => onChange(why), 150); };
      for (const ws of sheets()) {
        try { ws.addEventListener(tableau.TableauEventType.MarkSelectionChanged, () => fire('selection')); } catch (e) { /* ignore */ }
        try { ws.addEventListener(tableau.TableauEventType.FilterChanged, () => fire('filter')); } catch (e) { /* ignore */ }
      }
      window.addEventListener('resize', () => onChange('resize'));
      await onReady();
    } catch (err) {
      document.getElementById('root').textContent = (C() && C().NAME ? C().NAME + ': ' : '') + ((err && err.message) || err);
      console.error(err);
    }
  }

  const config = () => cfg;
  const sheets = () => tableau.extensions.dashboardContent.dashboard.worksheets;
  const sheetByName = (n) => sheets().find((w) => w.name === String(n || '').trim()) || null;
  const listNames = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
  const same = (a, b) => U.cleanName(a).trim() === String(b).trim();

  // run Tableau calls without reacting to our own filter/selection events
  async function quietly (fn) {
    busy++;
    try { return await fn(); } finally { setTimeout(() => { busy--; }, 400); }
  }

  async function fullTable (sheet, fields) {
    if (!sheet || typeof sheet.getDataSourcesAsync !== 'function') return null;
    const dss = await sheet.getDataSourcesAsync();
    for (const ds of dss) {
      if (typeof ds.getLogicalTablesAsync !== 'function') continue;
      let tables = [];
      try { tables = await ds.getLogicalTablesAsync(); } catch (e) { continue; }
      for (const t of tables) {
        let reader;
        try { reader = await ds.getLogicalTableDataReaderAsync(t.id); } catch (e) { continue; }
        try {
          const rows = [];
          let idx = null;
          for (let p = 0; p < reader.pageCount; p++) {
            const page = await reader.getPageAsync(p);
            if (!idx) {
              idx = fields.map((f) => { if (!f) return -1; const c = page.columns.find((col) => same(col.fieldName, f)); return c ? c.index : -1; });
              if (idx[0] < 0 || idx[1] < 0) break;     // the first two fields are required
            }
            for (const r of page.data) rows.push(idx.map((i) => (i < 0 ? null : r[i])));
          }
          if (idx && idx[0] >= 0 && idx[1] >= 0 && rows.length) return rows;
        } finally { try { await reader.releaseAsync(); } catch (e) { /* ignore */ } }
      }
    }
    return null;
  }

  // whole table (every column) of the logical table that has `field`
  async function fullTableAll (sheet, field) {
    if (!sheet || typeof sheet.getDataSourcesAsync !== 'function') return null;
    for (const ds of await sheet.getDataSourcesAsync()) {
      if (typeof ds.getLogicalTablesAsync !== 'function') continue;
      let tables = [];
      try { tables = await ds.getLogicalTablesAsync(); } catch (e) { continue; }
      for (const t of tables) {
        let reader;
        try { reader = await ds.getLogicalTableDataReaderAsync(t.id); } catch (e) { continue; }
        try {
          let columns = null; const rows = [];
          for (let p = 0; p < reader.pageCount; p++) {
            const page = await reader.getPageAsync(p);
            if (!columns) { columns = page.columns.map((c) => c.fieldName); if (!columns.some((c) => same(c, field))) break; }
            for (const r of page.data) rows.push(r.map((d) => (d && d.value !== undefined ? d.value : d)));
          }
          if (columns && columns.some((c) => same(c, field))) return { columns, rows };
        } finally { try { await reader.releaseAsync(); } catch (e) { /* ignore */ } }
      }
    }
    return null;
  }

  async function summaryRows (sheet) {
    if (!sheet) return null;
    if (typeof sheet.getSummaryDataReaderAsync === 'function') {
      const reader = await sheet.getSummaryDataReaderAsync(undefined, { ignoreSelection: true });
      try {
        let cols = null; const rows = [];
        for (let p = 0; p < reader.pageCount; p++) {
          const page = await reader.getPageAsync(p);
          cols = cols || page.columns;
          for (const r of page.data) rows.push(r);
        }
        return { columns: cols || [], rows };
      } finally { try { await reader.releaseAsync(); } catch (e) { /* ignore */ } }
    }
    if (typeof sheet.getSummaryDataAsync !== 'function') return { columns: [], rows: [] };
    const t = await sheet.getSummaryDataAsync({ ignoreSelection: true });
    return { columns: t.columns, rows: t.data };
  }

  // values of one field found in a sheet's selection and in its (non-all) categorical filters
  async function valuesOf (sheet, field) {
    const sel = new Set(), filt = new Set();
    try {
      const marks = await sheet.getSelectedMarksAsync();
      for (const table of (marks && marks.data) || []) {
        const col = table.columns.find((c) => same(c.fieldName, field));
        if (col) for (const r of table.data) { const v = U.text(r[col.index]); if (v) sel.add(v); }
      }
    } catch (e) { /* ignore */ }
    try {
      const filters = await sheet.getFiltersAsync();
      for (const f of filters) {
        if (f.filterType !== 'categorical' || f.isAllSelected || !same(f.fieldName, field)) continue;
        for (const v of f.appliedValues || []) { const t = U.text(v); if (t) filt.add(t); }
      }
    } catch (e) { /* ignore */ }
    return { sel, filt };
  }

  async function openDialog (onChange) {
    const url = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}config.html`;
    const payload = JSON.stringify({ config: cfg, model: C().sampleModel(), size: { w: window.innerWidth, h: window.innerHeight } });
    try { await tableau.extensions.ui.displayDialogAsync(url, payload, { width: 1000, height: 640, dialogStyle: tableau.DialogStyle && tableau.DialogStyle.Modal }); }
    catch (err) { if (!(err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser)) console.warn(err); }
    cfg = load();
    onChange('settings');
  }

  window.DashKit = { boot, config, sheets, sheetByName, listNames, same, quietly, fullTable, fullTableAll, summaryRows, valuesOf };
})();
