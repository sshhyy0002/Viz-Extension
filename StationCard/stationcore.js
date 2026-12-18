'use strict';

/*
 * Station Card — the blue "대여소 정보" card of the 따릉이 dashboard (a dashboard extension).
 * Which station it shows:
 *   1. a station selected on the map sheet (the busiest one, if several)
 *   2. else the busiest station of the chosen 자치구 (from any sheet's filter or selection)
 *   3. else the busiest station in the whole data
 * Ranks, averages and last-month change come from the whole data-source table
 * (needs "full data"); without it the map sheet's own data is used.
 */
(function () {
  const U = window.ExtUtil;

  const THEMES = {
    dark: { label: '어두운 테마', bg: '#11151d', cardBg: '#151b25', line: '#4ad8ff', text: '#f2f5fa', muted: '#8b95a7', accent: '#4ad8ff', up: '#3dffa0', down: '#ff6b6b' },
    light: { label: '밝은 테마', bg: '#ffffff', cardBg: '#f7f9fc', line: '#1f6feb', text: '#1d2433', muted: '#6b7385', accent: '#1f6feb', up: '#12a150', down: '#d6336c' }
  };

  const DEFAULTS = Object.assign({
    theme: 'dark',
    mapSheet: '맵',
    nameField: '대여소명',
    idField: '대여소ID',         // the map's point field may be the id instead of the name
    groupField: '자치구',
    valueField: '대여건수',
    prevField: '지난달대여건수',   // optional
    latField: '위도',
    lonField: '경도',
    title: '대여소 정보',
    valueLabel: '대여건수',
    groupLabel: '자치구',
    showLocation: true,
    showHint: true
  }, THEMES.dark);

  const SECTIONS = [
    { title: '데이터', open: true, fields: [
      { key: 'mapSheet', label: '지도 시트 이름', type: 'text', hint: '대여소를 클릭하는 시트' },
      { key: 'nameField', label: '대여소 이름 필드', type: 'text' },
      { key: 'idField', label: '대여소 ID 필드', type: 'text', hint: '지도의 점(Point)에 ID를 놓았을 때 클릭을 알아보는 데 써요' },
      { key: 'groupField', label: '자치구 필드', type: 'text' },
      { key: 'valueField', label: '값 필드', type: 'text' },
      { key: 'prevField', label: '지난달 값 필드', type: 'text', hint: '비우면 지난달 비교 없음' },
      { key: 'latField', label: '위도 필드', type: 'text' },
      { key: 'lonField', label: '경도 필드', type: 'text' }
    ] },
    { title: '모양', open: true, fields: [
      { key: 'title', label: '카드 제목', type: 'text' },
      { key: 'valueLabel', label: '값 이름', type: 'text' },
      { key: 'groupLabel', label: '자치구 이름', type: 'text' },
      { key: 'showLocation', label: '위치 줄', type: 'check' },
      { key: 'showHint', label: '안내 줄', type: 'check' },
      { key: 'bg', label: '전체 바탕 (칸 배경)', type: 'color', hint: '지도 배경색과 같게' },
      { key: 'cardBg', label: '카드', type: 'color' },
      { key: 'line', label: '테두리', type: 'color' },
      { key: 'text', label: '글자', type: 'color' },
      { key: 'muted', label: '보조 글자', type: 'color' },
      { key: 'accent', label: '제목 색', type: 'color' },
      { key: 'up', label: '증가', type: 'color' },
      { key: 'down', label: '감소', type: 'color' }
    ] }
  ];

  const fmt = (v) => Number(v).toLocaleString('ko-KR', { maximumFractionDigits: 1 });

  // model: { st:{name,group,value,prev,lat,lon}, guRank, guCount, guAvg, cityRank, cityCount, why, partial }
  function render (root, model, cfg) {
    root.innerHTML = '';
    const page = cfg.bg || 'transparent';
    document.documentElement.style.background = page;
    document.body.style.background = page;
    root.style.background = page;
    const W = root.clientWidth || 300, H = root.clientHeight || 240;
    const fs = Math.max(11, Math.min(14, Math.round(Math.min(W / 24, H / 17))));
    const card = U.el('div', `position:absolute;inset:4px;box-sizing:border-box;padding:${Math.round(fs * 0.9)}px ${Math.round(fs * 1.1)}px;border-radius:10px;` +
      `background:${cfg.cardBg};border:1px solid ${U.hexA(cfg.line, 0.6)};color:${cfg.text};display:flex;flex-direction:column;gap:${Math.round(fs * 0.25)}px;overflow:hidden;` +
      `font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif;font-size:${fs}px`);
    root.appendChild(card);
    const top = U.el('div', 'display:flex;justify-content:space-between;align-items:baseline;gap:8px'); card.appendChild(top);
    top.appendChild(U.el('span', `font-size:${fs - 1}px;color:${cfg.accent};font-weight:700`, cfg.title));
    top.appendChild(U.el('span', `font-size:${fs - 2}px;color:${cfg.muted};white-space:nowrap`, model.why || ''));
    if (!model.st) {
      card.appendChild(U.el('div', `margin-top:8px;color:${cfg.muted};line-height:1.5`, model.message || '지도에서 대여소를 누르면 정보가 나와요.'));
      return;
    }
    const st = model.st;
    card.appendChild(U.el('div', `font-size:${fs + 4}px;font-weight:700;margin:2px 0 ${Math.round(fs * 0.4)}px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`, st.name));
    const row = (k, v, color) => {
      const r = U.el('div', `display:flex;justify-content:space-between;gap:10px;margin:${Math.round(fs * 0.12)}px 0`);
      r.appendChild(U.el('span', `color:${cfg.muted};white-space:nowrap`, k));
      r.appendChild(U.el('span', `text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;${color ? 'color:' + color + ';font-weight:700' : ''}`, v));
      card.appendChild(r);
    };
    row(cfg.valueLabel, fmt(st.value));
    if (Number.isFinite(st.prev) && st.prev > 0) {
      const d = (st.value - st.prev) / st.prev * 100;
      row('지난달 대비', `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}% (${fmt(st.prev)})`, d >= 0 ? cfg.up : cfg.down);
    }
    if (st.group) row(`${cfg.groupLabel} 안 순위`, `${model.guRank}위 / ${model.guCount}`);
    if (model.cityRank) row('전체 순위', `${fmt(model.cityRank)}위 / ${fmt(model.cityCount)}`);
    if (st.group && model.guAvg) {
      const d = (st.value - model.guAvg) / model.guAvg * 100;
      row(`${cfg.groupLabel} 평균 대비`, `${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}% (평균 ${fmt(Math.round(model.guAvg))})`);
    }
    if (cfg.showLocation && Number.isFinite(st.lat) && Number.isFinite(st.lon)) row('위치', `${st.group ? st.group + ' · ' : ''}${st.lat.toFixed(4)}, ${st.lon.toFixed(4)}`);
    if (cfg.showHint) card.appendChild(U.el('div', `margin-top:auto;padding-top:4px;font-size:${fs - 2}px;color:${cfg.muted};line-height:1.4`,
      model.partial ? '전체 데이터를 읽지 못해 지도에 보이는 대여소만으로 계산했어요' : '지도에서 대여소를 누르면 그 대여소로 바뀌어요'));
  }

  function sampleModel () {
    return { st: { name: '테스트 대여소 2134', group: '성동구', value: 1972, prev: 1610, lat: 37.5447, lon: 127.0513 }, guRank: 1, guCount: 150, guAvg: 233, cityRank: 1, cityCount: 2700, why: '성동구 1위' };
  }

  window.ExtCore = { NAME: 'Station Card', SETTINGS_KEY: 'stationCardConfig', DEFAULTS, SECTIONS, THEMES, render, sampleModel, buildModel: () => ({}) };
})();
