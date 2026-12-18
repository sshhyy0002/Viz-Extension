'use strict';

/*
 * Generic Format Extension dialog. The fields come from ExtCore.SECTIONS,
 * the theme buttons from ExtCore.THEMES, the preview from ExtCore.render.
 * Settings are saved with tableau.extensions.settings (stored in the workbook).
 */
(function () {
  const C = window.ExtCore;
  const U = window.ExtUtil;
  let cfg = U.mergeConfig(C.DEFAULTS, null);
  let model = C.sampleModel();
  let size = Object.assign({}, C.PREVIEW_SIZE || { w: 480, h: 300 });
  const inputs = {};

  window.addEventListener('load', async () => {
    let payload = null;
    try {
      const open = await tableau.extensions.initializeDialogAsync();
      payload = open ? JSON.parse(open) : null;
    } catch (e) {
      console.warn('Opened outside Tableau; using sample data', e);
    }
    if (payload && payload.config) cfg = U.mergeConfig(C.DEFAULTS, payload.config);
    if (payload && payload.model) model = payload.model;
    if (payload && payload.size && payload.size.w > 100 && payload.size.h > 60) size = payload.size;

    buildThemes();
    buildForm();
    refreshForm();
    layoutStage();
    preview();

    document.getElementById('ok').addEventListener('click', async () => { await save(); close('saved'); });
    document.getElementById('apply').addEventListener('click', async () => { await save(); flash('적용했습니다'); });
    document.getElementById('cancel').addEventListener('click', () => close('cancel'));
    document.getElementById('reset').addEventListener('click', () => { cfg = U.mergeConfig(C.DEFAULTS, null); refreshForm(); preview(); });
    window.addEventListener('resize', () => { layoutStage(); preview(); });
  });

  function layoutStage () {
    const box = document.getElementById('preview');
    const stage = document.getElementById('stage');
    const k = Math.min((box.clientWidth - 24) / size.w, (box.clientHeight - 24) / size.h, 1.6);
    stage.style.width = size.w * k + 'px';
    stage.style.height = size.h * k + 'px';
  }

  function preview () {
    const stage = document.getElementById('stage');
    // themes with a transparent background are previewed on their dashboard colour
    stage.style.background = cfg.bg && cfg.bg !== 'transparent' ? cfg.bg : (cfg.backdrop || '#e9ebef');
    C.render(stage, JSON.parse(JSON.stringify(model)), cfg, { select: () => {}, hover: () => {}, selected: new Set() });
  }

  function buildThemes () {
    const box = document.getElementById('presets');
    for (const name in C.THEMES) {
      const t = C.THEMES[name];
      const b = document.createElement('button');
      b.textContent = t.label;
      b.dataset.preset = name;
      const face = t.bg && t.bg !== 'transparent' ? t.bg : (t.chipBg || t.tileBg || t.backdrop);
      if (face) { b.style.background = face; b.style.color = t.text || '#222'; }
      b.addEventListener('click', () => {
        const v = Object.assign({}, t);
        delete v.label;
        Object.assign(cfg, v, { theme: name });
        refreshForm();
        preview();
      });
      box.appendChild(b);
    }
  }

  function buildForm () {
    const form = document.getElementById('form');
    for (const sec of C.SECTIONS) {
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
        if (f.type === 'select') {
          input = document.createElement('select');
          for (const [v, t] of f.options) { const o = document.createElement('option'); o.value = v; o.textContent = t; input.appendChild(o); }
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
        } else {
          input = document.createElement('input');
          input.type = f.type === 'color' ? 'color' : 'text';
          if (f.placeholder) input.placeholder = f.placeholder;
          holder = input;
        }
        row.appendChild(holder);
        if (f.hint) { const h = document.createElement('div'); h.className = 'hint'; h.textContent = f.hint; row.appendChild(h); }
        const onChange = () => {
          const d = C.DEFAULTS[f.key];
          cfg[f.key] = f.type === 'check' ? input.checked : typeof d === 'number' ? Number(input.value) : input.value;
          if (input._out) input._out.textContent = input.value;
          refreshVisibility();
          markTheme();
          preview();
        };
        input.addEventListener(['text', 'range'].includes(f.type) ? 'input' : 'change', onChange);
        inputs[f.key] = { input, row, field: f };
        det.appendChild(row);
      }
      form.appendChild(det);
    }
  }

  function refreshForm () {
    for (const key in inputs) {
      const { input, field } = inputs[key];
      if (field.type === 'check') input.checked = !!cfg[key];
      else input.value = cfg[key];
      if (input._out) input._out.textContent = cfg[key];
    }
    refreshVisibility();
    markTheme();
  }
  function refreshVisibility () {
    for (const key in inputs) { const { row, field } = inputs[key]; row.style.display = field.show && !field.show(cfg) ? 'none' : ''; }
  }
  function markTheme () {
    document.querySelectorAll('#presets button').forEach((b) => b.classList.toggle('active', b.dataset.preset === cfg.theme));
  }

  async function save () {
    try {
      tableau.extensions.settings.set(C.SETTINGS_KEY, JSON.stringify(cfg));
      await tableau.extensions.settings.saveAsync();
    } catch (e) {
      console.warn('save failed', e);
      flash('저장하지 못했습니다');
    }
  }
  function close (p) { try { tableau.extensions.ui.closeDialog(p || ' '); } catch (e) { console.warn(e); } }
  function flash (t) {
    const s = document.getElementById('status');
    s.textContent = t;
    clearTimeout(flash.t);
    flash.t = setTimeout(() => { s.textContent = ''; }, 1500);
  }
})();
