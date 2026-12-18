'use strict';

/*
 * InsightCore — stacked insight cards (one sentence per card) and the
 * automatic insight writer. Shared by the extension (insightCards.js)
 * and the Format dialog preview (config.js). No dependency on Tableau.
 *
 *   const deck = InsightCore.create(container, { onSelect });
 *   deck.setConfig(cfg);
 *   deck.setCards(cards);   // [{ headline: '**강남구**의 …', footer, tupleIds }]
 *
 *   InsightCore.autoInsights(groups, cfg, meta) -> cards
 *     groups: [{ name, value, prev, tupleIds }]
 */
(function () {
  const DEFAULTS = {
    theme: 'mint',
    label: '이번 달 인사이트',
    period: '2026년 11월',
    footer: '{period} · {measure}',
    showCounter: true,
    autoRotate: 0,            // seconds, 0 = off
    textScale: 1,
    stackDepth: 2,            // cards visible behind the front card
    pagerColor: '#3a4250',    // page dashes sit on the sheet background, not on the card

    // automatic insights
    measureLabel: '',         // empty = field name
    unit: '건',
    decimals: 0,
    prevLabel: '지난달',
    maxCards: 4,
    useTop: true,
    useRise: true,
    useFall: true,
    useShare: true,
    useBottom: false,
    shareTopK: 3,
    tplTop: '**{name}**{이/가} {measure} {value}{으로/로} 가장 많아요',
    tplRise: '**{name}** {measure}{이/가} {prevLabel}보다 {change} 늘었어요',
    tplFall: '**{name}** {measure}{은/는} {prevLabel}보다 {change} 줄었어요',
    tplShare: '상위 {k}곳{이/가} 전체 {measure}의 **{share}**{을/를} 차지해요',
    tplBottom: '**{name}**{은/는} {measure} {value}{으로/로} 가장 적어요',
    tplSingle: '**{name}** {measure}{은/는} {value}, {prevLabel}보다 {changeWord}'
  };

  // Card colours: [gradient start, gradient end, text, muted text, back cards]
  const THEMES = {
    mint: { label: '민트', c1: '#d9f7dc', c2: '#8fe39b', text: '#14301a', muted: '#3d6b46', back: '#b7efbf', accent: '#1f7a35' },
    sky: { label: '스카이', c1: '#ddf0ff', c2: '#8cc8f5', text: '#0f2a40', muted: '#3c6584', back: '#b9dcf7', accent: '#1666a8' },
    lavender: { label: '라벤더', c1: '#ece6ff', c2: '#b7a4f5', text: '#231a45', muted: '#5b4e8c', back: '#d3c8fa', accent: '#5b3fd1' },
    amber: { label: '앰버', c1: '#fff1d6', c2: '#ffc970', text: '#3d2604', muted: '#7d5a24', back: '#ffdea3', accent: '#b26a00' },
    night: { label: '다크', c1: '#1c2433', c2: '#0f1520', text: '#eef3fb', muted: '#8d9ab0', back: '#263247', accent: '#3dffa0' },
    neon: { label: '네온 그린', c1: '#10241a', c2: '#07110c', text: '#eafff2', muted: '#7fb594', back: '#163222', accent: '#3dffa0' }
  };

  function mergeConfig (saved) {
    const cfg = Object.assign({}, DEFAULTS);
    if (saved && typeof saved === 'object') for (const k in DEFAULTS) if (saved[k] !== undefined && saved[k] !== null) cfg[k] = saved[k];
    for (const k of ['autoRotate', 'textScale', 'stackDepth', 'decimals', 'maxCards', 'shareTopK']) cfg[k] = Number(cfg[k]);
    for (const k of ['showCounter', 'useTop', 'useRise', 'useFall', 'useShare', 'useBottom']) cfg[k] = cfg[k] === true || cfg[k] === 'true';
    return cfg;
  }

  // ---------------------------------------------------------------------------
  // Korean particles: {이/가} {은/는} {을/를} {과/와} {으로/로} {이에요/예요}
  // pick the form from the character just before the token.
  // ---------------------------------------------------------------------------
  const DIGIT_BATCHIM = { 0: true, 1: true, 2: false, 3: true, 4: false, 5: false, 6: true, 7: true, 8: true, 9: false };
  function batchim (ch) {
    if (!ch) return { has: false, rieul: false };
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const jong = (code - 0xac00) % 28;
      return { has: jong !== 0, rieul: jong === 8 };
    }
    if (/[0-9]/.test(ch)) return { has: DIGIT_BATCHIM[ch], rieul: ch === '1' || ch === '7' || ch === '8' };
    if (/[lmnLMN]/.test(ch)) return { has: true, rieul: /[lL]/.test(ch) };
    return { has: false, rieul: false };
  }
  function applyParticles (s) {
    return s.replace(/(\S?)(\**)\{(이|은|을|과|으로|이에요)\/(가|는|를|와|로|예요)\}/g, (m, prev, stars, withB, withoutB) => {
      const b = batchim(prev);
      let form = b.has ? withB : withoutB;
      if (withB === '으로' && b.rieul) form = '로';
      return prev + stars + form;
    });
  }
  function fill (tpl, vars) {
    const s = String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
    return applyParticles(s);
  }

  function fmtNum (v, cfg) {
    return Number(v).toLocaleString('ko-KR', { maximumFractionDigits: cfg.decimals, minimumFractionDigits: cfg.decimals });
  }
  function fmtVal (v, cfg) { return fmtNum(v, cfg) + (cfg.unit || ''); }
  function pct (v) { return (Math.abs(v) >= 10 ? Math.round(Math.abs(v)) : Math.round(Math.abs(v) * 10) / 10) + '%'; }

  // ---------------------------------------------------------------------------
  // Automatic insights from groups with a current (and optional previous) value
  // ---------------------------------------------------------------------------
  function autoInsights (groups, cfg, meta) {
    cfg = mergeConfig(cfg);
    meta = meta || {};
    const list = groups.filter((g) => Number.isFinite(g.value));
    if (!list.length) return [];
    const measure = cfg.measureLabel || meta.measureName || '값';
    const footer = fill(cfg.footer, { period: cfg.period, measure });
    const base = { measure, prevLabel: cfg.prevLabel };
    const cards = [];
    const hasPrev = list.some((g) => Number.isFinite(g.prev) && g.prev !== 0);

    if (list.length === 1) {
      const g = list[0];
      const ch = hasPrev ? ((g.value - g.prev) / Math.abs(g.prev)) * 100 : NaN;
      const changeWord = Number.isFinite(ch) ? (ch >= 0 ? `${pct(ch)} 늘었어요` : `${pct(ch)} 줄었어요`) : '';
      const tpl = Number.isFinite(ch) ? cfg.tplSingle : '**{name}** {measure}{은/는} {value}{이에요/예요}';
      cards.push({ headline: fill(tpl, Object.assign({}, base, { name: g.name, value: fmtVal(g.value, cfg), changeWord })), footer, tupleIds: g.tupleIds, key: 'single' });
      return cards;
    }

    const byValue = [...list].sort((a, b) => b.value - a.value);
    const total = list.reduce((s, g) => s + g.value, 0);

    if (cfg.useTop) {
      const g = byValue[0];
      cards.push({ headline: fill(cfg.tplTop, Object.assign({}, base, { name: g.name, value: fmtVal(g.value, cfg) })), footer, tupleIds: g.tupleIds, key: 'top' });
    }
    if (hasPrev) {
      const withCh = list.filter((g) => Number.isFinite(g.prev) && g.prev > 0).map((g) => Object.assign({ ch: ((g.value - g.prev) / g.prev) * 100 }, g));
      const rise = [...withCh].sort((a, b) => b.ch - a.ch)[0];
      const fall = [...withCh].sort((a, b) => a.ch - b.ch)[0];
      if (cfg.useRise && rise && rise.ch > 0) {
        cards.push({ headline: fill(cfg.tplRise, Object.assign({}, base, { name: rise.name, value: fmtVal(rise.value, cfg), change: pct(rise.ch), diff: fmtVal(rise.value - rise.prev, cfg) })), footer, tupleIds: rise.tupleIds, key: 'rise' });
      }
      if (cfg.useFall && fall && fall.ch < 0) {
        cards.push({ headline: fill(cfg.tplFall, Object.assign({}, base, { name: fall.name, value: fmtVal(fall.value, cfg), change: pct(fall.ch), diff: fmtVal(fall.prev - fall.value, cfg) })), footer, tupleIds: fall.tupleIds, key: 'fall' });
      }
    }
    if (cfg.useShare && total > 0 && list.length > cfg.shareTopK) {
      const k = Math.max(1, cfg.shareTopK);
      const top = byValue.slice(0, k);
      const share = (top.reduce((s, g) => s + g.value, 0) / total) * 100;
      cards.push({ headline: fill(cfg.tplShare, Object.assign({}, base, { k, share: pct(share), names: top.map((g) => g.name).join(', ') })), footer, tupleIds: top.flatMap((g) => g.tupleIds || []), key: 'share' });
    }
    if (cfg.useBottom) {
      const g = byValue[byValue.length - 1];
      cards.push({ headline: fill(cfg.tplBottom, Object.assign({}, base, { name: g.name, value: fmtVal(g.value, cfg) })), footer, tupleIds: g.tupleIds, key: 'bottom' });
    }
    return cards.slice(0, Math.max(1, cfg.maxCards));
  }

  // ---------------------------------------------------------------------------
  // Card deck
  // ---------------------------------------------------------------------------
  function create (container, opts) {
    opts = opts || {};
    container.innerHTML = '';
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    container.style.overflow = 'hidden';
    container.tabIndex = 0;
    container.style.outline = 'none';

    const stage = document.createElement('div');
    stage.style.cssText = 'position:absolute;inset:0;';
    container.appendChild(stage);

    let cfg = mergeConfig(null);
    let cards = [];
    let index = 0;
    let timer = null;
    let selectedKey = null;

    function setConfig (c) { cfg = mergeConfig(c); restartTimer(); render(); }
    function setCards (list) {
      const prevKey = cards[index] && cards[index].key;
      cards = list || [];
      const keep = cards.findIndex((c) => c.key && c.key === prevKey);
      index = keep >= 0 ? keep : Math.min(index, Math.max(0, cards.length - 1));
      render();
    }
    function go (d) {
      if (cards.length < 2) return;
      index = (index + d + cards.length) % cards.length;
      render();
      restartTimer();
    }
    function restartTimer () {
      if (timer) clearInterval(timer);
      timer = null;
      if (cfg.autoRotate > 0) timer = setInterval(() => { if (!container.matches(':hover')) go(1); }, cfg.autoRotate * 1000);
    }

    function render () {
      stage.innerHTML = '';
      const W = container.clientWidth || 400;
      const H = container.clientHeight || 220;
      const th = THEMES[cfg.theme] || THEMES.mint;
      if (!cards.length) {
        stage.appendChild(el('div', `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${th.muted};font-size:13px;`, '표시할 인사이트가 없습니다.'));
        return;
      }
      const depth = Math.max(0, Math.min(3, cfg.stackDepth, cards.length - 1));
      const pagerH = cards.length > 1 ? 26 : 0;
      const pad = 10;
      const offset = Math.min(W * 0.07, 46);
      const cw = Math.max(160, W - pad * 2 - offset * depth);
      const ch = Math.max(110, H - pad * 2 - pagerH);
      const s = Math.max(0.65, Math.min(1.6, Math.min(cw / 360, ch / 230))) * cfg.textScale;

      // back cards, furthest first
      for (let d = depth; d >= 1; d--) {
        const k = 1 - d * 0.07;
        const back = el('div', `position:absolute;left:${pad + offset * d}px;top:${pad + (ch * (1 - k)) / 2}px;width:${cw}px;height:${ch * k}px;` +
          `border-radius:${18 * s}px;background:${th.back};opacity:${d === 1 ? 0.75 : 0.45};` +
          'box-shadow:0 6px 18px rgba(0,0,0,0.08);cursor:pointer;transition:all .3s ease;');
        back.addEventListener('click', (e) => { e.stopPropagation(); go(1); });
        stage.appendChild(back);
      }

      // front card
      const c = cards[index];
      const isSel = selectedKey !== null && selectedKey === (c.key || index);
      const front = el('div', `position:absolute;left:${pad}px;top:${pad}px;width:${cw}px;height:${ch}px;box-sizing:border-box;` +
        `padding:${18 * s}px ${22 * s}px;border-radius:${18 * s}px;background:linear-gradient(145deg, ${th.c1} 0%, ${th.c2} 100%);color:${th.text};` +
        `box-shadow:0 10px 28px rgba(0,0,0,0.12), inset 0 1px 0 rgba(255,255,255,0.45);display:flex;flex-direction:column;cursor:pointer;` +
        (isSel ? `outline:2px solid ${th.accent};outline-offset:2px;` : '') + 'transition:all .3s ease;');

      const top = el('div', `display:flex;justify-content:space-between;align-items:center;font-size:${12.5 * s}px;color:${th.text};opacity:0.85;`);
      top.appendChild(el('span', '', cfg.label));
      if (cfg.showCounter && cards.length > 1) top.appendChild(el('span', 'font-variant-numeric:tabular-nums;', `${index + 1}/${cards.length}`));
      front.appendChild(top);

      const head = el('div', `flex:1;display:flex;align-items:center;font-size:${clamp(21 * s, 14, 40)}px;line-height:1.38;letter-spacing:-0.01em;margin:${8 * s}px 0;word-break:keep-all;overflow-wrap:break-word;`);
      const p = document.createElement('div');
      renderRich(p, c.headline, th);
      head.appendChild(p);
      front.appendChild(head);

      const foot = el('div', `display:flex;justify-content:space-between;align-items:center;font-size:${11 * s}px;color:${th.muted};`);
      foot.appendChild(el('span', '', c.footer || ''));
      if (opts.onSelect) foot.appendChild(el('span', `font-size:${15 * s}px;opacity:0.7;`, isSel ? '●' : '↗'));
      front.appendChild(foot);

      front.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!opts.onSelect) { go(1); return; }
        const key = c.key || index;
        selectedKey = selectedKey === key ? null : key;
        opts.onSelect(selectedKey === null ? null : c);
        render();
      });
      stage.appendChild(front);

      // pager
      if (cards.length > 1) {
        const pager = el('div', `position:absolute;right:${pad + 4}px;bottom:${6}px;display:flex;gap:6px;align-items:center;`);
        cards.forEach((_, i) => {
          const dash = el('div', `width:${i === index ? 22 : 14}px;height:3px;border-radius:2px;background:${cfg.pagerColor};opacity:${i === index ? 0.9 : 0.3};cursor:pointer;transition:all .3s ease;`);
          dash.addEventListener('click', (e) => { e.stopPropagation(); index = i; render(); restartTimer(); });
          pager.appendChild(dash);
        });
        stage.appendChild(pager);
      }
    }

    // **bold** markup -> <b>; everything else is text
    function renderRich (node, text, th) {
      String(text || '').split(/(\*\*[^*]+\*\*)/g).forEach((part) => {
        if (!part) return;
        if (/^\*\*[^*]+\*\*$/.test(part)) {
          const b = document.createElement('b');
          b.style.fontWeight = '800';
          b.textContent = part.slice(2, -2);
          node.appendChild(b);
        } else {
          node.appendChild(document.createTextNode(part));
        }
      });
    }

    container.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') go(1);
      if (e.key === 'ArrowLeft') go(-1);
    });
    let sx = null;
    container.addEventListener('pointerdown', (e) => { sx = e.clientX; });
    container.addEventListener('pointerup', (e) => {
      if (sx !== null && Math.abs(e.clientX - sx) > 40) go(e.clientX < sx ? 1 : -1);
      sx = null;
    });
    container.addEventListener('click', () => {
      if (selectedKey !== null && opts.onSelect) { selectedKey = null; opts.onSelect(null); render(); }
    });
    const ro = new ResizeObserver(() => render());
    ro.observe(container);

    return { setConfig, setCards, next: () => go(1), prev: () => go(-1), clearSelection: () => { selectedKey = null; render(); } };
  }

  function el (tag, css, text) {
    const n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function clamp (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  // Sample groups for the dialog preview when opened outside Tableau (not real data)
  const SAMPLE_GROUPS = [
    { name: '강남구', value: 12340, prev: 11820 }, { name: '영등포구', value: 11210, prev: 10010 },
    { name: '송파구', value: 10480, prev: 10930 }, { name: '마포구', value: 9870, prev: 9120 },
    { name: '성동구', value: 8720, prev: 7380 }, { name: '강서구', value: 8410, prev: 8650 },
    { name: '서초구', value: 7990, prev: 8810 }, { name: '노원구', value: 6120, prev: 6010 }
  ];

  window.InsightCore = { DEFAULTS, THEMES, mergeConfig, autoInsights, create, fill, SAMPLE_GROUPS };
})();
