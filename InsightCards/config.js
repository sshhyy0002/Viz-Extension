'use strict';

/*
 * Format Extension dialog for Insight Cards.
 * Saves the settings into tableau.extensions.settings ("insightConfig"), stored with the workbook.
 */
(function () {
  const SETTINGS_KEY = 'insightConfig';

  const VARS = '쓸 수 있는 값: {name} 이름 · {value} 이번 값 · {change} 변화율 · {diff} 변화량 · {measure} 측정값 이름 · ' +
    '{prevLabel} 비교 기간 · {k} 상위 개수 · {share} 비중 · {names} 상위 이름들 · **굵게** · ' +
    '조사: {이/가} {은/는} {을/를} {과/와} {으로/로} {이에요/예요} (앞 글자에 맞춰 자동 선택)';

  const SECTIONS = [
    {
      title: '카드', open: true,
      fields: [
        { key: 'label', label: '카드 제목', type: 'text', placeholder: '예: 이번 달 인사이트' },
        { key: 'period', label: '기간 이름', type: 'text', placeholder: '예: 2026년 11월', hint: '아래 하단 문구의 {period}에 들어감' },
        { key: 'footer', label: '하단 문구', type: 'text', placeholder: '{period} · {measure}' },
        { key: 'showCounter', label: '1/3 표시', type: 'check' },
        { key: 'autoRotate', label: '자동 넘김(초)', type: 'range', min: 0, max: 15, step: 1, hint: '0 = 자동으로 넘기지 않음. 마우스를 올리면 멈춤' },
        { key: 'textScale', label: '글자 크기', type: 'range', min: 0.7, max: 1.5, step: 0.05 },
        { key: 'stackDepth', label: '뒤 카드 수', type: 'range', min: 0, max: 3, step: 1 },
        { key: 'pagerColor', label: '페이지 표시 색', type: 'color', hint: '카드 아래 — 표시. 대시보드 배경에 맞춰 고르세요' }
      ]
    },
    {
      title: '자동 인사이트', open: true,
      fields: [
        { key: 'measureLabel', label: '측정값 이름', type: 'text', placeholder: '비우면 필드 이름 (예: 대여 건수)' },
        { key: 'unit', label: '단위', type: 'text', placeholder: '예: 건, 원, 명' },
        { key: 'decimals', label: '소수 자리', type: 'range', min: 0, max: 2, step: 1 },
        { key: 'prevLabel', label: '비교 기간', type: 'text', placeholder: '예: 지난달, 지난주, 전년' },
        { key: 'maxCards', label: '최대 카드 수', type: 'range', min: 1, max: 5, step: 1 },
        { key: 'useTop', label: '1위', type: 'check' },
        { key: 'useRise', label: '가장 많이 늘어남', type: 'check', hint: 'Value에 지난 기간 값이 있을 때' },
        { key: 'useFall', label: '가장 많이 줄어듦', type: 'check', hint: 'Value에 지난 기간 값이 있을 때' },
        { key: 'useShare', label: '상위 비중', type: 'check' },
        { key: 'shareTopK', label: '상위 몇 곳', type: 'range', min: 2, max: 10, step: 1, show: (c) => c.useShare },
        { key: 'useBottom', label: '꼴찌', type: 'check' }
      ]
    },
    {
      title: '문장 템플릿',
      fields: [
        { key: '_vars', label: '', type: 'note', text: VARS },
        { key: 'tplTop', label: '1위', type: 'textarea' },
        { key: 'tplRise', label: '늘어남', type: 'textarea' },
        { key: 'tplFall', label: '줄어듦', type: 'textarea' },
        { key: 'tplShare', label: '상위 비중', type: 'textarea' },
        { key: 'tplBottom', label: '꼴찌', type: 'textarea' },
        { key: 'tplSingle', label: '하나만 선택됨', type: 'textarea', hint: '대시보드에서 한 곳만 걸러졌을 때. {changeWord} = "18% 늘었어요"' }
      ]
    }
  ];

  let cfg = InsightCore.mergeConfig(null);
  let groups = InsightCore.SAMPLE_GROUPS.map((g) => Object.assign({}, g));
  let manual = [];
  let mode = 'auto';
  let meta = { measureName: '대여 건수' };
  let size = { w: 560, h: 280 };   // typical size of an insight card sheet
  let map = null;
  const inputs = {};

  window.addEventListener('load', async () => {
    let payload = null;
    try {
      const open = await tableau.extensions.initializeDialogAsync();
      payload = open ? JSON.parse(open) : null;
    } catch (e) {
      console.warn('Opened outside Tableau; using sample data', e);
    }
    if (payload && payload.config) cfg = InsightCore.mergeConfig(payload.config);
    if (payload && payload.mode) mode = payload.mode;
    if (payload && payload.manual) manual = payload.manual;
    if (payload && payload.groups && payload.groups.length) {
      groups = payload.groups;
      meta = payload.meta || meta;
    }
    if (payload && payload.size && payload.size.w > 100 && payload.size.h > 80) size = payload.size;

    buildPresets();
    buildForm();
    refreshForm();

    const stage = document.createElement('div');
    stage.id = 'stage';
    document.getElementById('preview').appendChild(stage);
    layoutStage();
    map = InsightCore.create(stage, {});
    preview();

    document.getElementById('ok').addEventListener('click', async () => { await save(); close('saved'); });
    document.getElementById('apply').addEventListener('click', async () => { await save(); flash('적용했습니다'); });
    document.getElementById('cancel').addEventListener('click', () => close('cancel'));
    document.getElementById('reset').addEventListener('click', () => { cfg = InsightCore.mergeConfig(null); refreshForm(); preview(); });
    window.addEventListener('resize', layoutStage);
  });

  // Same proportions as the worksheet, as large as the pane allows
  function layoutStage () {
    const box = document.getElementById('preview');
    const stage = document.getElementById('stage');
    const k = Math.min(box.clientWidth / size.w, box.clientHeight / size.h);
    const w = size.w * k;
    const h = size.h * k;
    stage.style.width = w + 'px';
    stage.style.height = h + 'px';
    stage.style.left = (box.clientWidth - w) / 2 + 'px';
    stage.style.top = (box.clientHeight - h) / 2 + 'px';
  }

  function preview () {
    if (!map) return;
    map.setConfig(cfg);
    map.setCards(mode === 'manual' && manual.length ? manual : InsightCore.autoInsights(groups, cfg, meta));
  }

  // ---------------------------------------------------------------------------
  function buildPresets () {
    const box = document.getElementById('presets');
    for (const name in InsightCore.THEMES) {
      const t = InsightCore.THEMES[name];
      const b = document.createElement('button');
      b.textContent = t.label;
      b.dataset.preset = name;
      b.style.background = `linear-gradient(145deg, ${t.c1}, ${t.c2})`;
      b.style.color = t.text;
      b.addEventListener('click', () => { cfg.theme = name; refreshForm(); preview(); });
      box.appendChild(b);
    }
  }

  function buildForm () {
    const form = document.getElementById('form');
    for (const sec of SECTIONS) {
      const det = document.createElement('details');
      if (sec.open) det.open = true;
      const sum = document.createElement('summary');
      sum.textContent = sec.title;
      det.appendChild(sum);

      for (const f of sec.fields) {
        const row = document.createElement('div');
        row.className = 'row';
        const lab = document.createElement('label');
        lab.textContent = f.label;
        row.appendChild(lab);

        let input;
        let holder;
        if (f.type === 'note') {
          row.removeChild(lab);
          input = document.createElement('div');
          input.className = 'vars';
          input.textContent = f.text;
          holder = input;
        } else if (f.type === 'button') {
          input = document.createElement('button');
          input.className = 'small';
          input.textContent = f.text;
          input.addEventListener('click', f.action);
          holder = input;
        } else if (f.type === 'select') {
          input = document.createElement('select');
          for (const [v, text] of f.options) {
            const o = document.createElement('option');
            o.value = v; o.textContent = text;
            input.appendChild(o);
          }
          holder = input;
        } else if (f.type === 'range') {
          holder = document.createElement('div');
          holder.className = 'range';
          input = document.createElement('input');
          input.type = 'range'; input.min = f.min; input.max = f.max; input.step = f.step;
          const out = document.createElement('span');
          holder.appendChild(input); holder.appendChild(out);
          input._out = out;
        } else if (f.type === 'check') {
          input = document.createElement('input');
          input.type = 'checkbox';
          holder = document.createElement('div');
          holder.appendChild(input);
        } else if (f.type === 'textarea') {
          input = document.createElement('textarea');
          if (f.placeholder) input.placeholder = f.placeholder.replace(/\\n/g, '\n');
          holder = input;
        } else {
          input = document.createElement('input');
          input.type = f.type === 'color' ? 'color' : 'text';
          if (f.placeholder) input.placeholder = f.placeholder;
          holder = input;
        }
        row.appendChild(holder);
        if (f.hint) {
          const h = document.createElement('div');
          h.className = 'hint';
          h.textContent = f.hint;
          row.appendChild(h);
        }

        if (f.type !== 'button' && f.type !== 'note') {
          const onChange = () => {
            cfg[f.key] = f.type === 'check' ? input.checked : f.type === 'range' ? Number(input.value) : input.value;
            if (input._out) input._out.textContent = input.value;
            refreshVisibility();
            markPreset();
            preview();
          };
          input.addEventListener(['text', 'textarea', 'range'].includes(f.type) ? 'input' : 'change', onChange);
        }
        inputs[f.key] = { input, row, field: f };
        det.appendChild(row);
      }
      form.appendChild(det);
    }
  }

  function refreshForm () {
    for (const key in inputs) {
      const { input, field } = inputs[key];
      if (field.type === 'button' || field.type === 'note') continue;
      if (field.type === 'check') input.checked = !!cfg[key];
      else input.value = cfg[key];
      if (input._out) input._out.textContent = cfg[key];
    }
    refreshVisibility();
    markPreset();
  }

  function refreshVisibility () {
    for (const key in inputs) {
      const { row, field } = inputs[key];
      row.style.display = field.show && !field.show(cfg) ? 'none' : '';
    }
  }

  function markPreset () {
    document.querySelectorAll('#presets button').forEach((b) => b.classList.toggle('active', b.dataset.preset === cfg.theme));
  }

  async function save () {
    try {
      tableau.extensions.settings.set(SETTINGS_KEY, JSON.stringify(cfg));
      await tableau.extensions.settings.saveAsync();
    } catch (e) {
      console.warn('save failed', e);
      flash('저장하지 못했습니다');
    }
  }

  function close (payload) {
    try { tableau.extensions.ui.closeDialog(payload || ' '); } catch (e) { console.warn(e); }
  }

  function flash (text) {
    const s = document.getElementById('status');
    s.textContent = text;
    clearTimeout(flash.t);
    flash.t = setTimeout(() => { s.textContent = ''; }, 1500);
  }
})();
