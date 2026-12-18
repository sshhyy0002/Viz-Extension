/*
 * Tableau stand-in for the web version of the 따릉이 dashboard.
 * Each extension page runs in an <iframe> of index.html and loads this file in place of
 * tableau.extensions.1.latest.js. Every call goes to window.parent.HUB, which holds the data,
 * the filters, the mark selections and the "자치구선택" action.
 * The iframe says which sheet (or dashboard object) it is with data-sheet / data-kind.
 */
(function () {
  'use strict';
  const HUB = window.parent && window.parent.HUB;
  const frame = window.frameElement;
  const me = frame ? frame.dataset.sheet : '';
  const kind = frame ? frame.dataset.kind : 'viz';
  if (!HUB) { document.addEventListener('DOMContentLoaded', () => { document.body.textContent = '이 페이지는 대시보드 안에서 열려요.'; }); return; }

  const T = {
    SummaryDataChanged: 'summary-data-changed',
    MarkSelectionChanged: 'mark-selection-changed',
    FilterChanged: 'filter-changed',
    SettingsChanged: 'settings-changed',
    WorksheetFormattingChanged: 'worksheet-formatting-changed'
  };

  const dv = (v) => ({ value: v, formattedValue: v === null || v === undefined ? '' : String(v), nativeValue: v });
  const toTable = (t) => ({
    columns: t.columns.map((c, i) => ({ fieldName: c.name, index: i, dataType: c.type })),
    data: t.rows.map((r) => r.map(dv)),
    totalRowCount: t.rows.length
  });
  const reader = (t) => ({
    pageCount: 1, totalRowCount: t.rows.length,
    getPageAsync: async () => toTable(t),
    releaseAsync: async () => {}
  });

  function sheetApi (name) {
    return {
      name,
      sheetType: 'worksheet',
      addEventListener: (type, fn) => HUB.on(name, type, fn),
      removeEventListener: () => {},
      getVisualSpecificationAsync: async () => ({ activeMarksSpecificationIndex: 0, marksSpecifications: [{ encodings: HUB.encodings(name).map(([id, f]) => ({ id, field: { name: f } })) }] }),
      getSummaryDataReaderAsync: async () => reader(HUB.table(name)),
      getSummaryDataAsync: async () => toTable(HUB.table(name)),
      getSelectedMarksAsync: async () => ({ data: [toTable(HUB.selectedTable(name))] }),
      selectTuplesAsync: async (ids) => HUB.selectTuples(name, ids || []),
      clearSelectedMarksAsync: async () => HUB.selectTuples(name, []),
      hoverTupleAsync: async () => {},
      getFiltersAsync: async () => HUB.filters(name),
      applyFilterAsync: async (field, values) => { HUB.applyFilter(name, field, values); return field; },
      clearFilterAsync: async (field) => { HUB.clearFilter(name, field); return field; },
      getDataSourcesAsync: async () => HUB.dataSources().map((ds) => ({
        name: ds.name,
        getLogicalTablesAsync: async () => ds.tables.map((t) => ({ id: t.id, caption: t.id })),
        getLogicalTableDataReaderAsync: async (id) => reader(ds.tables.find((t) => t.id === id).table)
      }))
    };
  }

  const settingsStore = HUB.settingsFor(me);
  window.tableau = {
    TableauEventType: T,
    SelectOptions: { Simple: 'select-replace', Add: 'select-add', Remove: 'select-remove' },
    FilterUpdateType: { Replace: 'replace', Add: 'add', Remove: 'remove', All: 'all' },
    ErrorCodes: { DialogClosedByUser: 'dialog-closed-by-user' },
    DialogStyle: { Modal: 'modal', Window: 'window', Popup: 'popup' },
    extensions: {
      initializeAsync: () => HUB.ready,
      initializeDialogAsync: () => HUB.ready.then(() => ''),
      settings: {
        get: (k) => settingsStore[k],
        set: (k, v) => { settingsStore[k] = v; },
        getAll: () => Object.assign({}, settingsStore),
        saveAsync: async () => settingsStore,
        addEventListener: () => {}
      },
      ui: {
        displayDialogAsync: () => Promise.reject({ errorCode: 'dialog-closed-by-user', message: '웹 버전에서는 서식 창이 없어요' }),
        closeDialog: () => {}
      },
      environment: { context: 'web', mode: 'viewing' },
      worksheetContent: kind === 'viz' ? { worksheet: sheetApi(me) } : undefined,
      dashboardContent: { dashboard: { name: '대시보드 1', worksheets: HUB.sheetNames().map(sheetApi) } },
      // web only: the page cannot download files, so CSV text is shown in a copy box
      __saveFile: (name, text) => HUB.showText(name, text)
    }
  };
})();
