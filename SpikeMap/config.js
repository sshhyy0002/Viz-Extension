'use strict';

/*
 * Format Extension dialog for Spike Map.
 * Saves the look into tableau.extensions.settings ("spikeConfig"), stored with the workbook.
 */
(function () {
  const SETTINGS_KEY = 'spikeConfig';

  const SECTIONS = [
    {
      title: '기둥', open: true,
      fields: [
        { key: 'tilt', label: '지도 기울기', type: 'range', min: 0.3, max: 1, step: 0.02, hint: '1 = 위에서 내려다봄, 작을수록 비스듬히' },
        { key: 'heightScale', label: '최대 높이', type: 'range', min: 0.3, max: 2.5, step: 0.05 },
        { key: 'heightCurve', label: '높이 곡선', type: 'range', min: 0.3, max: 1.5, step: 0.05, hint: '1보다 작으면 작은 값도 잘 보임, 1이면 값에 정비례' },
        { key: 'spikeWidth', label: '기둥 굵기', type: 'range', min: 0.8, max: 8, step: 0.2 },
        { key: 'colorMode', label: '색 기준', type: 'select', options: [['single', '한 가지 색'], ['group', 'Group 값마다'], ['value', '값에 따라 그라데이션']] },
        { key: 'spikeColor', label: '기둥 색', type: 'color', show: (c) => c.colorMode === 'single' },
        { key: 'palette', label: 'Group 색', type: 'text', show: (c) => c.colorMode === 'group', hint: '쉼표로 구분, 차례로 사용' },
        { key: 'lowColor', label: '낮은 값 색', type: 'color', show: (c) => c.colorMode === 'value' },
        { key: 'highColor', label: '높은 값 색', type: 'color', show: (c) => c.colorMode === 'value' },
        { key: 'baseOpacity', label: '아래쪽 투명도', type: 'range', min: 0, max: 1, step: 0.05 },
        { key: 'tipOpacity', label: '끝 불투명도', type: 'range', min: 0.2, max: 1, step: 0.05 },
        { key: 'glow', label: '빛 효과', type: 'check', hint: '겹칠수록 밝아지고 높은 기둥 끝이 빛남 (어두운 배경용)' },
        { key: 'glowTop', label: '빛나는 끝 개수', type: 'range', min: 0, max: 200, step: 5, show: (c) => c.glow }
      ]
    },
    {
      title: '바탕 지도', open: true,
      fields: [
        { key: 'boundary', label: '경계', type: 'select', options: [['seoul', '서울 자치구 (내장)'], ['custom', '내 GeoJSON 파일'], ['none', '없음 (데이터 범위)']] },
        { key: 'boundaryUrl', label: 'GeoJSON 파일', type: 'text', placeholder: '예: ./busan.geojson', show: (c) => c.boundary === 'custom', hint: 'spikeMap.html과 같은 폴더에 넣고 ./파일이름' },
        { key: 'showRiver', label: '한강', type: 'check', show: (c) => c.boundary === 'seoul' },
        { key: 'bgColor', label: '배경색', type: 'color' },
        { key: 'areaFill', label: '지역 채우기', type: 'color', show: (c) => c.boundary !== 'none' },
        { key: 'areaStroke', label: '지역 경계선', type: 'color', show: (c) => c.boundary !== 'none' },
        { key: 'areaLineWidth', label: '자치구 경계선 두께', type: 'range', min: 0, max: 4, step: 0.1, hint: '0 = 선 없음 · 구역을 또렷하게 나누려면 1.5~2.5', show: (c) => c.boundary !== 'none' },
        { key: 'riverColor', label: '한강 색', type: 'color', show: (c) => c.boundary === 'seoul' && c.showRiver },
        { key: 'showAreaLabels', label: '지역 이름', type: 'check', show: (c) => c.boundary !== 'none' },
        { key: 'areaLabelColor', label: '지역 이름 색', type: 'color', show: (c) => c.boundary !== 'none' && c.showAreaLabels }
      ]
    },
    {
      title: '라벨 · 패널',
      fields: [
        { key: 'callouts', label: '상위 라벨 수', type: 'range', min: 0, max: 5, step: 1, hint: '가장 높은 기둥 몇 개에 라벨 상자' },
        { key: 'showPanel', label: 'Group 순위 패널', type: 'check', hint: 'Group 칸에 필드가 있을 때 오른쪽에 표시' },
        { key: 'panelTop', label: '패널 항목 수', type: 'range', min: 3, max: 25, step: 1, show: (c) => c.showPanel },
        { key: 'title', label: '제목', type: 'text', placeholder: '예: 서울 따릉이 스카이라인' },
        { key: 'subtitle', label: '부제', type: 'text', placeholder: '예: 대여소별 대여 건수, 2026년 11월' },
        { key: 'textColor', label: '글자 색', type: 'color' },
        { key: 'mutedColor', label: '보조 글자 색', type: 'color' }
      ]
    },
    {
      title: '선택한 Group 집중 보기',
      fields: [
        { key: 'focusMode', label: '다른 Group 대여소', type: 'select', options: [['hide', '숨기기 (선택한 곳만 불빛)'], ['dim', '흐리게'], ['off', '집중 보기 끄기']] },
        { key: 'zoomToFocus', label: '선택한 곳으로 확대', type: 'check', show: (c) => c.focusMode !== 'off' },
        { key: 'stationPanel', label: '대여소 정보 패널', type: 'check', hint: '상위 대여소 목록 + 대여소 정보 카드', show: (c) => c.focusMode !== 'off' },
        { key: 'stationTop', label: '목록 대여소 수', type: 'range', min: 3, max: 15, step: 1, show: (c) => c.focusMode !== 'off' && c.stationPanel },
        { key: 'focusColor', label: '강조 색 (경계선 · 고리)', type: 'color', show: (c) => c.focusMode !== 'off' }
      ]
    }
  ];

  let cfg = SpikeCore.mergeConfig(null);
  let points = SpikeCore.samplePoints();
  let meta = { valueName: '대여 건수', groupName: '자치구' };
  let size = { w: 1200, h: 640 };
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
    if (payload && payload.config) cfg = SpikeCore.mergeConfig(payload.config);
    if (payload && payload.points && payload.points.length) {
      points = payload.points.map(([lat, lon, value, group, label]) => ({ lat, lon, value, group, label }));
      meta = payload.meta || {};
    }
    if (payload && payload.size && payload.size.w > 100 && payload.size.h > 80) size = payload.size;

    buildPresets();
    buildForm();
    refreshForm();

    const stage = document.createElement('div');
    stage.id = 'stage';
    document.getElementById('preview').appendChild(stage);
    layoutStage();
    map = SpikeCore.create(stage, {});
    map.setConfig(cfg);
    map.setData(points, meta);

    document.getElementById('ok').addEventListener('click', async () => { await save(); close('saved'); });
    document.getElementById('apply').addEventListener('click', async () => { await save(); flash('적용했습니다'); });
    document.getElementById('cancel').addEventListener('click', () => close('cancel'));
    document.getElementById('reset').addEventListener('click', () => { cfg = SpikeCore.mergeConfig(null); refreshForm(); preview(); });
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

  function preview () { if (map) map.setConfig(cfg); }

  // ---------------------------------------------------------------------------
  function buildPresets () {
    const box = document.getElementById('presets');
    for (const name in SpikeCore.PRESETS) {
      const b = document.createElement('button');
      b.textContent = SpikeCore.PRESETS[name].label;
      b.dataset.preset = name;
      b.addEventListener('click', () => {
        const p = Object.assign({}, SpikeCore.PRESETS[name]);
        delete p.label;
        Object.assign(cfg, p, { preset: name });
        refreshForm();
        preview();
      });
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
        if (f.type === 'button') {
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

        if (f.type !== 'button') {
          const onChange = () => {
            cfg[f.key] = f.type === 'check' ? input.checked : f.type === 'range' ? Number(input.value) : input.value;
            if (input._out) input._out.textContent = input.value;
            cfg.preset = 'custom';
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
      if (field.type === 'button') continue;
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
    document.querySelectorAll('#presets button').forEach((b) => b.classList.toggle('active', b.dataset.preset === cfg.preset));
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
