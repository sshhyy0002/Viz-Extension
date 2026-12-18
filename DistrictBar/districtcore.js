'use strict';

/*
 * District Bar — the top filter bar of the 따릉이 dashboard (a dashboard extension).
 *   [📍 자치구 성동구 ×]  [◀ 3위 / 25 ▶]
 * Shows which 자치구 is chosen (from a filter or a mark selection on any sheet),
 * steps to the previous / next 자치구 by 대여건수 rank, and clears with ×.
 * It sets the 자치구 filter on the target sheets and clears mark selections first,
 * so the existing "자치구선택" action and this bar never fight.
 */
(function () {
  const U = window.ExtUtil;

  const THEMES = {
    dark: { label: '어두운 테마', bg: 'transparent', pageBg: '#0d1016', chipBg: '#151a23', line: '#2a3242', text: '#e9eef6', muted: '#8b95a7', accent: '#4cc2ff', accentBg: '#12202c', btnBg: '#1f2633' },
    light: { label: '밝은 테마', bg: 'transparent', pageBg: '#ffffff', chipBg: '#ffffff', line: '#d3d8e0', text: '#1d2433', muted: '#6b7385', accent: '#1f6feb', accentBg: '#eaf2ff', btnBg: '#f0f2f5' }
  };

  const DEFAULTS = Object.assign({
    theme: 'dark',
    field: '자치구',            // the field to filter on
    valueField: '대여건수',      // ranks are by the sum of this field
    chipLabel: '자치구',
    allText: '전체',
    targetSheets: '',          // comma-separated sheet names; empty = every sheet on the dashboard
    rankSheet: '',             // optional: a sheet that lists every 자치구 (used only if the full table can't be read)
    align: 'right',            // left | right
    showRank: true,
    unit: '위',
    showSearch: true,
    showTour: true,
    tourSeconds: 4,
    tourOrder: 'rank',         // rank | name
    showCsv: true
  }, THEMES.dark);

  const SECTIONS = [
    { title: '필터', open: true, fields: [
      { key: 'field', label: '필터 필드', type: 'text', hint: '대시보드 시트들에 있는 필드 이름' },
      { key: 'valueField', label: '순위 기준 필드', type: 'text', hint: '이 필드 합계 순서로 ◀ ▶ 이동' },
      { key: 'targetSheets', label: '움직일 시트', type: 'text', placeholder: '비우면 모든 시트 · 예: 맵, KPI, insight card' },
      { key: 'rankSheet', label: '순위 대체 시트', type: 'text', placeholder: '전체 데이터를 못 읽을 때만 · 예: 자치구별 대여건수' }
    ] },
    { title: '모양', open: true, fields: [
      { key: 'chipLabel', label: '칩 이름', type: 'text' },
      { key: 'allText', label: '전체일 때 글', type: 'text' },
      { key: 'showRank', label: '순위 표시', type: 'check' },
      { key: 'showSearch', label: '자치구 선택 목록', type: 'check' },
      { key: 'showTour', label: '투어 버튼', type: 'check' },
      { key: 'tourSeconds', label: '투어 간격 (초)', type: 'range', min: 2, max: 20, step: 1, show: (c) => c.showTour },
      { key: 'tourOrder', label: '투어 순서', type: 'select', options: [['rank', '대여건수 순위'], ['name', '가나다순']], show: (c) => c.showTour },
      { key: 'showCsv', label: 'CSV 버튼', type: 'check' },
      { key: 'align', label: '정렬', type: 'select', options: [['right', '오른쪽'], ['left', '왼쪽']] },
      { key: 'pageBg', label: '전체 바탕 (칸 배경)', type: 'color', hint: '대시보드 배경색과 같게' },
      { key: 'chipBg', label: '칩 · 버튼 바탕', type: 'color' },
      { key: 'line', label: '테두리', type: 'color' },
      { key: 'text', label: '글자', type: 'color' },
      { key: 'muted', label: '보조 글자', type: 'color' },
      { key: 'accent', label: '선택 강조', type: 'color' }
    ] }
  ];

  const IC = {
    pin: (c) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="${c}" stroke-width="2.2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`,
    search: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
    play: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>',
    pause: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="4" width="5" height="16"/><rect x="14" y="4" width="5" height="16"/></svg>',
    csv: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    left: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
    right: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>'
  };

  // model: { list:[{name,total}], current: name|null, many: n, note }
  function render (root, model, cfg, opts) {
    opts = opts || {};
    root.innerHTML = '';
    const page = cfg.pageBg || 'transparent';
    document.documentElement.style.background = page;
    document.body.style.background = page;
    root.style.background = page;
    const H = Math.max(28, Math.min(44, (root.clientHeight || 44) - 6));
    const fs = Math.max(11, Math.round(H * 0.36));
    const bar = U.el('div', `position:absolute;inset:0;display:flex;align-items:center;justify-content:${cfg.align === 'left' ? 'flex-start' : 'flex-end'};gap:8px;padding:0 4px;` +
      `font-family:"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif;font-size:${fs}px;color:${cfg.text}`);
    root.appendChild(bar);
    const on = !!model.current;
    const chip = U.el('div', `height:${H}px;display:flex;align-items:center;gap:8px;padding:0 ${on ? 6 : 14}px 0 12px;border-radius:999px;white-space:nowrap;` +
      `background:${on ? cfg.accentBg : cfg.chipBg};border:1px solid ${on ? cfg.accent : cfg.line};color:${cfg.muted}`);
    chip.insertAdjacentHTML('beforeend', IC.pin(cfg.accent));
    chip.appendChild(U.el('span', '', cfg.chipLabel));
    const val = model.many > 1 ? `${model.current} 외 ${model.many - 1}곳` : (model.current || cfg.allText);
    chip.appendChild(U.el('b', `color:${cfg.text};font-weight:700`, val));
    if (on) {
      const x = U.el('button', `all:unset;cursor:pointer;width:${H - 14}px;height:${H - 14}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${cfg.btnBg};color:${cfg.muted};font-size:${fs + 2}px`, '×');
      x.title = '선택 해제'; x.setAttribute('aria-label', '선택 해제');
      x.addEventListener('click', () => opts.clear && opts.clear());
      chip.appendChild(x);
    }
    bar.appendChild(chip);

    const grp = U.el('div', `height:${H}px;display:flex;align-items:center;border:1px solid ${cfg.line};border-radius:8px;overflow:hidden;background:${cfg.chipBg}`);
    const btn = (html, label, fn) => {
      const b = U.el('button', `all:unset;cursor:pointer;height:${H}px;padding:0 ${Math.round(H * 0.3)}px;display:flex;align-items:center;color:${cfg.text}`);
      b.innerHTML = html; b.setAttribute('aria-label', label); b.title = label;
      b.addEventListener('click', fn);
      b.addEventListener('mouseenter', () => { b.style.background = cfg.btnBg; });
      b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; });
      return b;
    };
    grp.appendChild(btn(IC.left, '이전 자치구', () => opts.step && opts.step(-1)));
    if (cfg.showRank) {
      const i = model.list.findIndex((g) => g.name === model.current);
      const pos = U.el('span', `height:${H}px;display:flex;align-items:center;padding:0 10px;border-left:1px solid ${cfg.line};border-right:1px solid ${cfg.line};color:${cfg.muted};font-size:${fs - 1}px;white-space:nowrap;font-variant-numeric:tabular-nums`,
        i >= 0 ? `${i + 1}${cfg.unit} / ${model.list.length}` : (model.list.length ? `순위 이동 · ${model.list.length}곳` : '순위 이동'));
      grp.appendChild(pos);
    }
    grp.appendChild(btn(IC.right, '다음 자치구', () => opts.step && opts.step(1)));
    bar.appendChild(grp);

    const box = (css) => U.el('div', `height:${H}px;display:flex;align-items:center;border:1px solid ${cfg.line};border-radius:8px;overflow:hidden;background:${cfg.chipBg};position:relative;${css || ''}`);
    if (cfg.showSearch) {
      // a native list opens outside the extension's box, so it is not cut off by the object size
      const b = box(`padding:0 0 0 ${Math.round(H * 0.28)}px;gap:6px;color:${cfg.muted}`);
      b.insertAdjacentHTML('beforeend', IC.search);
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', cfg.chipLabel + ' 고르기');
      sel.style.cssText = `all:unset;cursor:pointer;height:${H}px;line-height:${H}px;box-sizing:border-box;padding:0 ${Math.round(H * 0.3)}px 0 2px;min-width:${Math.round(fs * 7)}px;color:${cfg.text};font-size:${fs}px;font-family:inherit`;
      const first = document.createElement('option'); first.value = ''; first.textContent = `${cfg.chipLabel} 선택`; sel.appendChild(first);
      const items = [...model.list].sort((a, b2) => String(a.name).localeCompare(String(b2.name), 'ko'));
      items.forEach((g) => { const o = document.createElement('option'); o.value = g.name; o.textContent = g.total ? `${g.name}  ·  ${Number(g.total).toLocaleString('ko-KR')}` : g.name; if (g.name === model.current) o.selected = true; sel.appendChild(o); });
      sel.querySelectorAll('option').forEach((o) => { o.style.background = cfg.chipBg; o.style.color = cfg.text; });
      sel.addEventListener('change', () => { if (sel.value) { opts.pick && opts.pick(sel.value); } else { opts.clear && opts.clear(); } });
      b.appendChild(sel);
      bar.appendChild(b);
    }
    if (cfg.showTour) {
      const on = !!(model.tour && model.tour.on);
      const b = box(on ? `background:${cfg.accent};border-color:${cfg.accent}` : '');
      const t = U.el('button', `all:unset;cursor:pointer;height:${H}px;padding:0 ${Math.round(H * 0.32)}px;display:flex;align-items:center;gap:7px;white-space:nowrap;color:${on ? '#0d1016' : cfg.text};font-weight:${on ? 700 : 400}`);
      t.innerHTML = (on ? IC.pause : IC.play) + `<span>${on ? `투어 중 · ${cfg.tourSeconds}초` : `${cfg.chipLabel} 투어`}</span>`;
      t.title = on ? '투어 멈추기' : `${cfg.tourSeconds}초마다 다음 ${cfg.chipLabel}로`;
      t.addEventListener('click', () => opts.tour && opts.tour());
      b.appendChild(t);
      if (on) {
        const pr = U.el('span', `position:absolute;left:0;bottom:0;height:3px;background:#0d1016;opacity:.55;width:0;animation:db-prog ${cfg.tourSeconds}s linear forwards`);
        b.appendChild(pr);
        if (!document.getElementById('db-style')) { const st = document.createElement('style'); st.id = 'db-style'; st.textContent = '@keyframes db-prog{from{width:0}to{width:100%}}'; document.head.appendChild(st); }
      }
      bar.appendChild(b);
    }
    if (cfg.showCsv) {
      const b = box();
      const c = U.el('button', `all:unset;cursor:pointer;height:${H}px;padding:0 ${Math.round(H * 0.32)}px;display:flex;align-items:center;gap:6px;white-space:nowrap;color:${cfg.text}`);
      c.innerHTML = IC.csv + '<span>CSV</span>';
      c.title = (model.current ? model.current : '전체') + ' 대여소 목록 내려받기';
      c.addEventListener('click', () => opts.csv && opts.csv());
      b.appendChild(c);
      bar.appendChild(b);
    }
    if (model.note) bar.appendChild(U.el('span', `font-size:${fs - 2}px;color:${cfg.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:280px`, model.note));
  }

  function sampleModel () {
    const names = ['서초구', '영등포구', '성동구', '서대문구', '종로구'];
    return { list: names.map((n, i) => ({ name: n, total: 40000 - i * 3000 })), current: '성동구', many: 1, tour: { on: true } };
  }

  window.ExtCore = { NAME: 'District Bar', SETTINGS_KEY: 'districtBarConfig', DEFAULTS, SECTIONS, THEMES, render, sampleModel, buildModel: () => ({}) };
})();
