'use strict';

/*
 * Insight Cards — Tableau viz extension (main page)
 *
 * Two ways to use it (picked automatically):
 *
 *  A. Automatic insights (Text tile empty)
 *     Subject : group to compare, e.g. 자치구
 *     Value   : 1st = this period, 2nd (optional) = previous period
 *     -> cards like "강남구가 대여 건수 12,340건으로 가장 많아요"
 *
 *  B. Your own sentences (Text tile filled)
 *     Subject : bold word at the start of the sentence (optional)
 *     Text    : 1st = sentence, 2nd (optional) = small footer
 *     Value   : optional, usable as {value} in the sentence
 *     Order   : optional card order
 *
 * Clicking a card selects its marks in Tableau, so it can drive dashboard actions.
 */
(function () {
  const SETTINGS_KEY = 'insightConfig';
  let worksheet = null;
  let deck = null;
  let config = InsightCore.mergeConfig(null);
  const state = { rows: [], enc: {}, columns: {}, mode: 'auto', groups: [], manual: [], meta: {} };

  window.addEventListener('load', async () => {
    try {
      await tableau.extensions.initializeAsync({ configure: openFormatDialog });
      worksheet = tableau.extensions.worksheetContent.worksheet;
      config = loadConfig();
      deck = InsightCore.create(document.getElementById('deck'), { onSelect: select });
      deck.setConfig(config);
      worksheet.addEventListener(tableau.TableauEventType.SummaryDataChanged, refresh);
      safeListen(tableau.extensions.settings, 'SettingsChanged', () => { config = loadConfig(); deck.setConfig(config); rebuild(); });
      await refresh();
    } catch (err) {
      showMessage('Failed to start the extension.<br>' + esc(errText(err)));
      console.error(err);
    }
  });

  async function openFormatDialog () {
    const url = `${window.location.origin}${window.location.pathname.replace(/[^/]*$/, '')}config.html`;
    const payload = JSON.stringify({
      config,
      mode: state.mode,
      groups: state.groups.map((g) => ({ name: g.name, value: g.value, prev: g.prev })),
      manual: state.manual.map((c) => ({ headline: c.headline, footer: c.footer })),
      meta: state.meta,
      size: { w: window.innerWidth, h: window.innerHeight }
    });
    try {
      await tableau.extensions.ui.displayDialogAsync(url, payload, { width: 1000, height: 700, dialogStyle: tableau.DialogStyle && tableau.DialogStyle.Modal });
    } catch (err) {
      if (!(err && err.errorCode === tableau.ErrorCodes.DialogClosedByUser)) console.warn(err);
    }
    config = loadConfig();
    deck.setConfig(config);
    rebuild();
  }

  function loadConfig () {
    try {
      const raw = tableau.extensions.settings.get(SETTINGS_KEY);
      return InsightCore.mergeConfig(raw ? JSON.parse(raw) : null);
    } catch (e) {
      return InsightCore.mergeConfig(null);
    }
  }

  // ---------------------------------------------------------------------------
  async function refresh () {
    try {
      const [enc, data] = await Promise.all([getEncodingMap(), getSummaryData()]);
      state.enc = enc;
      state.rows = data.rows;
      state.columns = data.columns;
      rebuild();
    } catch (err) {
      showMessage('Could not read data from Tableau.<br>' + esc(errText(err)));
      console.error(err);
    }
  }

  function rebuild () {
    const subjectF = first(state.enc.subject);
    const valueF = state.enc.value || [];
    const textF = state.enc.text || [];
    const orderF = first(state.enc.order);

    if (textF.length) {
      state.mode = 'manual';
      const cards = [];
      for (const row of state.rows) {
        const subject = subjectF ? cell(row, subjectF) : '';
        const sentence = cell(row, textF[0]);
        if (!sentence && !subject) continue;
        const value = valueF[0] ? num(row[valueF[0].name]) : NaN;
        const vars = { subject, value: Number.isFinite(value) ? fmtNumber(value) : '' };
        let headline;
        if (/\{subject\}|\*\*/.test(sentence)) headline = InsightCore.fill(sentence, vars);
        else headline = InsightCore.fill((subject ? `**${subject}** ` : '') + sentence, vars);
        cards.push({
          headline,
          footer: textF[1] ? cell(row, textF[1]) : InsightCore.fill(config.footer, { period: config.period, measure: config.measureLabel || '' }),
          order: orderF ? (row[orderF.name] && row[orderF.name].value) : cards.length,
          tupleIds: [row.tupleId],
          key: 'm' + (subject + sentence)
        });
      }
      cards.sort((a, b) => naturalCompare(a.order, b.order));
      state.manual = cards;
      if (!cards.length) { showMessage('Text 칸의 문장이 비어 있습니다.'); deck.setCards([]); return; }
      hideMessage();
      deck.setCards(cards);
      return;
    }

    state.mode = 'auto';
    if (!subjectF || !valueF.length) {
      deck.setCards([]);
      showMessage('<b>자동 인사이트</b>: Subject에 비교할 그룹(예: 자치구), Value에 이번 기간 값(예: 대여 건수)을 놓으세요.<br>' +
        'Value에 지난 기간 값을 하나 더 놓으면 증가·감소 인사이트도 만들어집니다.<br><br>' +
        '<b>직접 쓴 문장</b>: Text 칸에 문장 필드를 놓으면 그 문장을 카드로 보여 줍니다.<br>' +
        '<span style="opacity:.7">문장 템플릿과 색은 Marks 카드의 <b>익스텐션 서식 지정</b>에서 바꿀 수 있습니다.</span>');
      return;
    }
    const byName = new Map();
    for (const row of state.rows) {
      const name = cell(row, subjectF);
      if (!name) continue;
      const g = byName.get(name) || { name, value: 0, prev: valueF[1] ? 0 : NaN, tupleIds: [] };
      const v = num(row[valueF[0].name]);
      if (Number.isFinite(v)) g.value += v;
      if (valueF[1]) { const p = num(row[valueF[1].name]); if (Number.isFinite(p)) g.prev += p; }
      g.tupleIds.push(row.tupleId);
      byName.set(name, g);
    }
    state.groups = [...byName.values()];
    state.meta = { measureName: cleanName(valueF[0].name) };
    const cards = InsightCore.autoInsights(state.groups, config, state.meta);
    if (!cards.length) { showMessage('인사이트를 만들 값이 없습니다.'); deck.setCards([]); return; }
    hideMessage();
    deck.setCards(cards);
  }

  async function select (card) {
    try {
      if (!card) {
        if (typeof worksheet.clearSelectedMarksAsync === 'function') await worksheet.clearSelectedMarksAsync();
        else await worksheet.selectTuplesAsync([], tableau.SelectOptions.Simple, {});
      } else {
        await worksheet.selectTuplesAsync(card.tupleIds || [], tableau.SelectOptions.Simple, {});
      }
    } catch (err) {
      console.warn('selection failed', err);
    }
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

  function cell (row, field) {
    const dv = row[field.name];
    if (!dv || dv.value === null || dv.value === undefined || dv.formattedValue === 'Null') return '';
    return String(dv.formattedValue !== undefined ? dv.formattedValue : dv.value);
  }
  function num (dv) {
    if (!dv) return NaN;
    const v = dv.value;
    if (v === null || v === undefined || v === '') return NaN;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
    return Number.isFinite(n) ? n : NaN;
  }
  function fmtNumber (v) {
    return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: config.decimals, minimumFractionDigits: config.decimals }) + (config.unit || '');
  }
  function naturalCompare (a, b) {
    const na = Number(a); const nb = Number(b);
    if (a !== '' && b !== '' && Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return String(a).localeCompare(String(b), 'ko', { numeric: true });
  }
  function cleanName (n) { return String(n).replace(/^(?:SUM|AVG|MIN|MAX|COUNT|COUNTD|CNTD|MEDIAN|ATTR|AGG|STDEV|STDEVP|VAR|VARP|합계|평균|최소값|최솟값|최대값|최댓값|카운트\(고유\)|고유 카운트|카운트|중앙값|특성|집계|표준 편차|분산)\((.*)\)$/, '$1'); }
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
