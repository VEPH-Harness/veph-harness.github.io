/* =========================================================
   RoboHarness Multi-Benchmark Video & Trace Explorer
   Data-driven by site/data/benchmarks*.json with mediaBaseUrl support
   ========================================================= */

const PAGE_SIZE = 16;
const IS_EN = (document.documentElement.lang || '').toLowerCase().startsWith('en');
const ALL_CAT = IS_EN ? 'All' : '全部';
const VALID_OUTCOMES = new Set(['all', 'success', 'failure', 'ablation']);

const BENCH_DEFAULTS = {
  all: IS_EN ? {
    badge: 'Evaluation Rollouts',
    platform: 'RoboDojo · RoboLab · LIBERO-Pro',
    title: 'Multi-Benchmark Simulation Rollouts',
    summary: 'Zero-shot simulation rollouts and controlled mechanism ablations across RoboDojo, RoboLab, and LIBERO-Pro.',
    scale: 'RoboDojo 1,800 · RoboLab 600 · LIBERO-Pro 1,600 eps',
    scoring: 'Native environment grading · Per-suite & per-tier metrics',
    constraint: 'Frozen system · Public observations only · Zero-shot',
    categories: ['All', 'Ablations', 'Generalization', 'Precision', 'Long-Horizon', 'Simple', 'Moderate', 'Complex', 'libero_10_task', 'libero_10_swap'],
  } : {
    badge: 'Evaluation Rollouts',
    platform: 'RoboDojo · RoboLab · LIBERO-Pro',
    title: '多基准仿真实验录像',
    summary: '覆盖 RoboDojo、RoboLab 与 LIBERO-Pro 三大基准，集中展示零样本任务执行录像与核心机制消融对照。',
    scale: 'RoboDojo 1800 局 · RoboLab 600 局 · LIBERO-Pro 1600 局',
    scoring: '环境原生判分 · 分套件 / 分维度独立统计',
    constraint: '冻结系统 · 仅公开观测 · 零样本评测',
    categories: ['全部', '机制消融', 'Generalization', 'Precision', 'Long-Horizon', 'Simple', 'Moderate', 'Complex', 'libero_10_task', 'libero_10_swap'],
  },
};

function applySavedTheme() {
  try {
    const saved = localStorage.getItem('harness-site-theme');
    if (saved === 'light' || saved === 'dark' || saved === 'auto') {
      document.documentElement.dataset.theme = saved;
    }
  } catch { /* ignore */ }
}

function setText(el, val) {
  if (el && el.textContent !== val) el.textContent = val;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeMediaBase(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val) || val.startsWith('/') || val.startsWith('./') || val.startsWith('../')) {
    return val.replace(/\/+$/, '');
  }
  return '';
}

function inferOutcome(item) {
  if (item.outcome && VALID_OUTCOMES.has(item.outcome)) return item.outcome;
  if (item.mode === 'pair') return 'ablation';
  if (item.badgeTone === 'warn') return 'failure';
  return 'success';
}

function splitLabel(split) {
  if (!split) return '';
  if (IS_EN) return split;
  if (split === 'Formal') return '正式';
  if (split === 'Dev') return '开发集';
  return split;
}

async function bootExplorer() {
  applySavedTheme();

  const dataUrl = IS_EN ? 'data/benchmarks-en.json?v=20261220a' : 'data/benchmarks.json?v=20261220a';
  const res = await fetch(dataUrl);
  if (!res.ok) throw new Error(`Failed to load ${dataUrl} (${res.status})`);
  const data = await res.json();

  const params = new URLSearchParams(window.location.search);
  const mediaParam = sanitizeMediaBase(params.get('media'));
  const mediaBase = mediaParam || sanitizeMediaBase(data.mediaBaseUrl);

  function resolveMediaUrl(raw) {
    const src = String(raw || '').trim();
    if (!src) return '';
    if (/^(https?:|data:|blob:)/i.test(src)) return src;
    if (!mediaBase) return src;
    return `${mediaBase}/${src.replace(/^\/+/, '')}`;
  }

  const langSwitch = document.querySelector('[data-lang-switch]');
  const langBaseHref = langSwitch ? (langSwitch.getAttribute('href') || '').split('?')[0] : '';

  const benchmarks = data.benchmarks || {};
  const allItems = data.items || [];

  const navWrap = document.querySelector('[data-exp-bench-nav]');
  const navPill = document.querySelector('[data-exp-nav-pill]');
  const navBtns = Array.from(document.querySelectorAll('[data-exp-bench]'));
  const obsLink = document.querySelector('[data-exp-observatory]');

  if (obsLink && data.observatoryUrl) {
    obsLink.href = data.observatoryUrl;
    obsLink.hidden = false;
  }

  const elBadge = document.querySelector('[data-exp-badge]');
  const elPlatform = document.querySelector('[data-exp-platform]');
  const elTitle = document.querySelector('[data-exp-title]');
  const elSummary = document.querySelector('[data-exp-summary]');
  const elScale = document.querySelector('[data-exp-scale]');
  const elScoring = document.querySelector('[data-exp-scoring]');
  const elConstraint = document.querySelector('[data-exp-constraint]');

  const elCats = document.querySelector('[data-exp-categories]');
  const elOutcomeBtns = Array.from(document.querySelectorAll('[data-outcome]'));
  const elSearch = document.querySelector('[data-exp-search]');
  const elCount = document.querySelector('[data-exp-count]');
  const elGrid = document.querySelector('[data-exp-grid]');
  const elEmpty = document.querySelector('[data-exp-empty]');
  const elReset = document.querySelector('[data-exp-reset]');
  const elPager = document.querySelector('[data-exp-pagination]');
  const elLoadMore = document.querySelector('[data-exp-load-more]');

  // Lightbox elements
  const lb = document.querySelector('[data-exp-lightbox]');
  const lbBench = document.querySelector('[data-lb-bench]');
  const lbTitle = document.querySelector('[data-lb-title]');
  const lbSingleWrap = document.querySelector('[data-lb-single]');
  const lbViewsWrap = document.querySelector('[data-lb-views]');
  const lbSingleVideo = document.querySelector('[data-lb-single-video]');
  const lbPairWrap = document.querySelector('[data-lb-pair]');
  const lbLeftLabel = document.querySelector('[data-lb-left-label]');
  const lbLeftVerdict = document.querySelector('[data-lb-left-verdict]');
  const lbLeftVideo = document.querySelector('[data-lb-left-video]');
  const lbLeftNote = document.querySelector('[data-lb-left-note]');
  const lbRightLabel = document.querySelector('[data-lb-right-label]');
  const lbRightVerdict = document.querySelector('[data-lb-right-verdict]');
  const lbRightVideo = document.querySelector('[data-lb-right-video]');
  const lbRightNote = document.querySelector('[data-lb-right-note]');
  const lbSyncPlay = document.querySelector('[data-lb-sync-play]');
  const lbSyncLabel = document.querySelector('[data-lb-sync-label]');
  const lbSyncReplay = document.querySelector('[data-lb-sync-replay]');
  const lbProvBlock = document.querySelector('[data-lb-prov-block]');
  const lbProvenance = document.querySelector('[data-lb-provenance]');
  const lbPrimitives = document.querySelector('[data-lb-primitives]');
  const lbObs = document.querySelector('[data-lb-observation]');
  const lbProto = document.querySelector('[data-lb-protocol]');
  const lbMechLink = document.querySelector('[data-lb-mech-link]');
  const lbMechLabel = document.querySelector('[data-lb-mech-label]');
  const lbResultsLink = document.querySelector('[data-lb-results-link]');
  const lbSpeedBtns = Array.from(document.querySelectorAll('[data-lb-rate]'));

  let activeBench = params.get('bench') || 'all';
  if (activeBench !== 'all' && !benchmarks[activeBench]) activeBench = 'all';
  let activeCat = params.get('cat') || ALL_CAT;
  let activeOutcome = params.get('outcome') || (params.get('pair') === '1' ? 'ablation' : 'all');
  if (!VALID_OUTCOMES.has(activeOutcome)) activeOutcome = 'all';
  let searchQuery = '';
  let visibleLimit = PAGE_SIZE;
  let filteredItems = [];
  let activeItemId = null;
  let activeItemViews = [];
  let playbackRate = 1;

  function moveNavPill(btn) {
    if (!navWrap || !navPill || !btn || navWrap.offsetParent === null) return;
    const wr = navWrap.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    if (!br.width) return;
    navWrap.style.setProperty('--pill-x', `${(br.left - wr.left).toFixed(1)}px`);
    navWrap.style.setProperty('--pill-w', `${br.width.toFixed(1)}px`);
    navWrap.style.setProperty('--pill-opacity', '1');
  }

  function syncOutcomeButtons() {
    elOutcomeBtns.forEach((btn) => {
      const active = btn.dataset.outcome === activeOutcome;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncUrl() {
    const next = new URLSearchParams();
    if (activeBench !== 'all') next.set('bench', activeBench);
    if (activeCat !== ALL_CAT) next.set('cat', activeCat);
    if (activeOutcome !== 'all') next.set('outcome', activeOutcome);
    if (activeItemId) next.set('item', activeItemId);
    if (mediaParam) next.set('media', mediaParam);
    const qs = next.toString();
    const url = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', url);
    if (langSwitch && langBaseHref) {
      const langParams = new URLSearchParams();
      if (activeBench !== 'all') langParams.set('bench', activeBench);
      if (activeOutcome !== 'all') langParams.set('outcome', activeOutcome);
      if (activeItemId) langParams.set('item', activeItemId);
      if (mediaParam) langParams.set('media', mediaParam);
      const lqs = langParams.toString();
      langSwitch.href = `${langBaseHref}${lqs ? `?${lqs}` : ''}`;
    }
  }

  function renderBanner() {
    if (activeBench === 'all') {
      const d = BENCH_DEFAULTS.all;
      setText(elBadge, d.badge);
      setText(elPlatform, d.platform);
      setText(elTitle, d.title);
      setText(elSummary, d.summary);
      setText(elScale, d.scale);
      setText(elScoring, d.scoring);
      setText(elConstraint, d.constraint);
    } else {
      const b = benchmarks[activeBench];
      setText(elBadge, `${b.name} · ${b.badge}`);
      setText(elPlatform, b.platform);
      setText(elTitle, IS_EN ? `${b.name} Simulation Rollouts` : `${b.name} 仿真实验录像`);
      setText(elSummary, b.summary);
      setText(elScale, b.scale);
      setText(elScoring, b.scoring);
      setText(elConstraint, b.constraint);
    }
  }

  function renderCategories() {
    const cats = activeBench === 'all'
      ? BENCH_DEFAULTS.all.categories
      : (benchmarks[activeBench]?.categories || [ALL_CAT]);
    if (!cats.includes(activeCat)) activeCat = ALL_CAT;
    if (!elCats) return;
    elCats.innerHTML = cats
      .map((c) => `<button type="button" class="exp-cat-btn${c === activeCat ? ' is-active' : ''}" data-cat="${escapeHtml(c)}" aria-pressed="${c === activeCat}">${escapeHtml(c)}</button>`)
      .join('');
  }

  function computeFiltered() {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (activeBench !== 'all' && item.benchmark !== activeBench) return false;
      if (activeCat !== ALL_CAT && item.category !== activeCat) return false;
      if (activeOutcome !== 'all' && inferOutcome(item) !== activeOutcome) return false;
      if (q) {
        const hay = [
          item.title,
          item.category,
          item.benchmark,
          item.expId,
          item.split,
          item.arm,
          item.metrics,
          item.badge,
          (item.primitives || []).join(' '),
          item.observation,
        ].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderCardProvenance(item) {
    const pills = [];
    if (item.split) {
      const cls = item.split === 'Formal' ? 'is-formal' : 'is-dev';
      pills.push(`<span class="exp-split-pill ${cls}">${escapeHtml(splitLabel(item.split))}</span>`);
    }
    if (item.expId) {
      pills.push(`<span class="exp-exp-tag">${escapeHtml(item.expId)}</span>`);
    }
    if (item.metrics) {
      pills.push(`<span class="exp-metric-tag">${escapeHtml(item.metrics)}</span>`);
    }
    if (!pills.length) return '';
    return `<div class="exp-prov-row">${pills.join('')}</div>`;
  }

  function renderGrid() {
    filteredItems = computeFiltered();
    setText(elCount, IS_EN ? `${filteredItems.length} rollouts` : `共 ${filteredItems.length} 条`);

    if (!filteredItems.length) {
      elGrid.innerHTML = '';
      if (elEmpty) elEmpty.hidden = false;
      if (elPager) elPager.hidden = true;
      return;
    }

    if (elEmpty) elEmpty.hidden = true;
    const slice = filteredItems.slice(0, visibleLimit);

    elGrid.innerHTML = slice.map((item) => {
      const bench = benchmarks[item.benchmark];
      const aspectCls = item.aspect === '16/9' ? ' is-wide' : '';
      const outcome = inferOutcome(item);
      let modePill;
      if (item.mode === 'pair') {
        modePill = `<span class="exp-mode-tag">${IS_EN ? 'Dual Ablation' : '双路消融对照'}</span>`;
      } else if (outcome === 'failure') {
        modePill = `<span class="exp-mode-tag is-warn">${IS_EN ? 'Failure Case' : '失败剖析'}</span>`;
      } else {
        modePill = `<span class="exp-mode-tag is-single">${IS_EN ? 'Rollout' : '单局仿真'}</span>`;
      }
      const prims = (item.primitives || []).slice(0, 3).map((p) => `<code>${escapeHtml(p)}</code>`).join('');
      const playLabel = IS_EN ? '▶ Play Rollout' : '▶ 播放录像';
      const ariaOpen = escapeHtml(IS_EN ? `Play ${item.title} rollout` : `打开 ${item.title} 仿真回放`);
      const altPoster = escapeHtml(IS_EN ? `${item.title} preview` : `${item.title} 首帧预览`);
      const posterSrc = escapeHtml(resolveMediaUrl(item.poster));
      return `
        <article class="exp-card" data-item-id="${escapeHtml(item.id)}" tabindex="0" role="button" aria-label="${ariaOpen}">
          <div class="exp-poster-wrap${aspectCls}">
            <img src="${posterSrc}" alt="${altPoster}" loading="lazy">
            <span class="exp-bench-chip chip-${escapeHtml(item.benchmark)}"><i class="tile-dot dot-${escapeHtml(item.benchmark)}"></i>${escapeHtml(bench?.name || item.benchmark)}</span>
            ${modePill}
            <span class="exp-play-overlay" aria-hidden="true">${playLabel}</span>
          </div>
          <div class="exp-card-body">
            <div class="exp-card-meta">
              <span class="exp-cat-tag">${escapeHtml(item.category)}</span>
              <span class="clip-verdict verdict-${escapeHtml(item.badgeTone || 'blue')}">${escapeHtml(item.badge)}</span>
            </div>
            <h3>${escapeHtml(item.title)}</h3>
            ${renderCardProvenance(item)}
            <div class="exp-prims">${prims}</div>
          </div>
        </article>
      `;
    }).join('');

    if (elPager) {
      elPager.hidden = filteredItems.length <= visibleLimit;
      if (elLoadMore) {
        const rem = filteredItems.length - visibleLimit;
        setText(elLoadMore, IS_EN ? `Load more (${rem} remaining)` : `加载更多（剩余 ${rem} 条）`);
      }
    }
  }

  function setBench(key) {
    activeBench = key;
    activeCat = ALL_CAT;
    visibleLimit = PAGE_SIZE;
    let activeBtn = null;
    navBtns.forEach((b) => {
      const m = b.dataset.expBench === key;
      b.classList.toggle('is-active', m);
      if (m) activeBtn = b;
    });
    if (activeBtn) moveNavPill(activeBtn);
    renderBanner();
    renderCategories();
    renderGrid();
    syncUrl();
  }

  // Lightbox Controller
  function pauseLightboxVideos() {
    [lbSingleVideo, lbLeftVideo, lbRightVideo].forEach((v) => {
      if (v) v.pause();
    });
  }

  function applyPlaybackRate(rate) {
    playbackRate = rate;
    [lbSingleVideo, lbLeftVideo, lbRightVideo].forEach((v) => {
      if (v) v.playbackRate = rate;
    });
    lbSpeedBtns.forEach((b) => {
      b.classList.toggle('is-active', Number(b.dataset.lbRate) === rate);
    });
  }

  function updatePairSyncUI() {
    if (!lbLeftVideo || !lbRightVideo) return;
    const anyPlaying = (!lbLeftVideo.paused && !lbLeftVideo.ended) || (!lbRightVideo.paused && !lbRightVideo.ended);
    setText(lbSyncLabel, IS_EN ? (anyPlaying ? 'Pause Both' : 'Play Both in Sync') : (anyPlaying ? '暂停双路对照' : '同步播放双路对照'));
  }

  function selectSingleView(index) {
    if (!activeItemViews.length || !lbSingleVideo) return;
    const view = activeItemViews[index] || activeItemViews[0];
    const resumeTime = lbSingleVideo.currentTime || 0;
    const wasPlaying = !lbSingleVideo.paused && !lbSingleVideo.ended;
    lbSingleVideo.poster = resolveMediaUrl(view.poster || '');
    lbSingleVideo.src = resolveMediaUrl(view.video || '');
    lbSingleVideo.playbackRate = playbackRate;
    lbSingleVideo.addEventListener('loadedmetadata', () => {
      if (resumeTime > 0 && lbSingleVideo.duration && resumeTime < lbSingleVideo.duration) {
        lbSingleVideo.currentTime = resumeTime;
      }
      lbSingleVideo.playbackRate = playbackRate;
      if (wasPlaying) lbSingleVideo.play().catch(() => {});
    }, { once: true });
    if (lbViewsWrap) {
      lbViewsWrap.querySelectorAll('[data-view-idx]').forEach((btn) => {
        const active = Number(btn.dataset.viewIdx) === index;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
  }

  function renderLightboxProvenance(item) {
    if (!lbProvenance || !lbProvBlock) return;
    const pills = [];
    if (item.split) {
      const cls = item.split === 'Formal' ? 'is-formal' : 'is-dev';
      pills.push(`<span class="exp-split-pill ${cls}">${escapeHtml(splitLabel(item.split))}</span>`);
    }
    if (item.expId) {
      pills.push(`<span class="exp-exp-tag">${escapeHtml(item.expId)}</span>`);
    }
    if (item.arm) {
      pills.push(`<span class="lb-prov-chip">${escapeHtml(item.arm)}</span>`);
    }
    if (item.metrics) {
      pills.push(`<span class="lb-prov-chip is-metric">${escapeHtml(item.metrics)}</span>`);
    }
    lbProvenance.innerHTML = pills.join('');
    lbProvBlock.hidden = pills.length === 0;
  }

  function openLightbox(itemId) {
    const item = allItems.find((x) => x.id === itemId);
    if (!item || !lb) return;
    activeItemId = item.id;
    activeItemViews = [];
    pauseLightboxVideos();

    const bench = benchmarks[item.benchmark];
    setText(lbBench, `${bench?.name || item.benchmark} · ${item.category}`);
    setText(lbTitle, item.title);
    setText(lbObs, item.observation || '');
    setText(lbProto, bench ? `${bench.scale}${IS_EN ? ' · ' : '｜'}${bench.constraint}` : '');
    renderLightboxProvenance(item);
    if (lbPrimitives) {
      lbPrimitives.innerHTML = (item.primitives || []).map((p) => `<code>${escapeHtml(p)}</code>`).join('');
    }
    const homeFile = IS_EN ? 'index-en.html' : 'index.html';
    if (lbMechLink) lbMechLink.href = item.mechHref || `${homeFile}#mechanisms`;
    setText(lbMechLabel, item.mechLabel || (IS_EN ? 'View Mechanism' : '查看对应核心机制'));
    if (lbResultsLink) {
      const anchor = item.benchmark ? `results-${item.benchmark}` : 'results';
      lbResultsLink.href = `${homeFile}#${anchor}`;
    }

    if (item.mode === 'pair') {
      lbSingleWrap.hidden = true;
      if (lbViewsWrap) lbViewsWrap.hidden = true;
      lbPairWrap.hidden = false;
      setText(lbLeftLabel, item.left.label);
      setText(lbLeftVerdict, item.left.verdict);
      lbLeftVerdict.className = `clip-verdict verdict-${item.left.verdictTone || 'warn'}`;
      setText(lbLeftNote, item.left.note || '');
      lbLeftVideo.poster = resolveMediaUrl(item.left.poster);
      lbLeftVideo.src = resolveMediaUrl(item.left.video);
      lbLeftVideo.playbackRate = playbackRate;

      setText(lbRightLabel, item.right.label);
      setText(lbRightVerdict, item.right.verdict);
      lbRightVerdict.className = `clip-verdict verdict-${item.right.verdictTone || 'pass'}`;
      setText(lbRightNote, item.right.note || '');
      lbRightVideo.poster = resolveMediaUrl(item.right.poster);
      lbRightVideo.src = resolveMediaUrl(item.right.video);
      lbRightVideo.playbackRate = playbackRate;

      lbLeftVideo.play().catch(() => {});
      lbRightVideo.play().catch(() => {});
      updatePairSyncUI();
    } else {
      lbPairWrap.hidden = true;
      lbSingleWrap.hidden = false;
      if (Array.isArray(item.views) && item.views.length > 1 && lbViewsWrap) {
        activeItemViews = item.views;
        lbViewsWrap.innerHTML = item.views
          .map((v, i) => `<button type="button" class="lb-view-btn${i === 0 ? ' is-active' : ''}" data-view-idx="${i}" aria-pressed="${i === 0}">${escapeHtml(v.label)}</button>`)
          .join('');
        lbViewsWrap.hidden = false;
        lbSingleVideo.poster = resolveMediaUrl(item.views[0].poster || item.poster);
        lbSingleVideo.src = resolveMediaUrl(item.views[0].video || item.video);
      } else {
        if (lbViewsWrap) {
          lbViewsWrap.innerHTML = '';
          lbViewsWrap.hidden = true;
        }
        lbSingleVideo.poster = resolveMediaUrl(item.poster);
        lbSingleVideo.src = resolveMediaUrl(item.video);
      }
      lbSingleVideo.playbackRate = playbackRate;
      lbSingleVideo.play().catch(() => {});
    }

    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    syncUrl();
  }

  function closeLightbox() {
    if (!lb || lb.hidden) return;
    pauseLightboxVideos();
    lb.hidden = true;
    document.body.style.overflow = '';
    activeItemId = null;
    activeItemViews = [];
    syncUrl();
  }

  function stepLightbox(delta) {
    if (!activeItemId || !filteredItems.length) return;
    const idx = filteredItems.findIndex((x) => x.id === activeItemId);
    if (idx < 0) return;
    const next = filteredItems[(idx + delta + filteredItems.length) % filteredItems.length];
    if (next) openLightbox(next.id);
  }

  // Event bindings
  navBtns.forEach((btn) => {
    btn.addEventListener('click', () => setBench(btn.dataset.expBench));
  });

  if (elCats) {
    elCats.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      activeCat = btn.dataset.cat;
      visibleLimit = PAGE_SIZE;
      renderCategories();
      renderGrid();
      syncUrl();
    });
  }

  elOutcomeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.outcome || 'all';
      if (!VALID_OUTCOMES.has(next)) return;
      activeOutcome = next;
      visibleLimit = PAGE_SIZE;
      syncOutcomeButtons();
      renderGrid();
      syncUrl();
    });
  });

  if (elSearch) {
    elSearch.addEventListener('input', () => {
      searchQuery = elSearch.value;
      visibleLimit = PAGE_SIZE;
      renderGrid();
    });
  }

  if (elReset) {
    elReset.addEventListener('click', () => {
      activeCat = ALL_CAT;
      activeOutcome = 'all';
      searchQuery = '';
      if (elSearch) elSearch.value = '';
      syncOutcomeButtons();
      renderCategories();
      renderGrid();
      syncUrl();
    });
  }

  if (elLoadMore) {
    elLoadMore.addEventListener('click', () => {
      visibleLimit += PAGE_SIZE;
      renderGrid();
    });
  }

  if (elGrid) {
    elGrid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-item-id]');
      if (card) openLightbox(card.dataset.itemId);
    });
    elGrid.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('[data-item-id]');
      if (card) {
        e.preventDefault();
        openLightbox(card.dataset.itemId);
      }
    });
  }

  if (lbViewsWrap) {
    lbViewsWrap.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-idx]');
      if (!btn) return;
      selectSingleView(Number(btn.dataset.viewIdx));
    });
  }

  document.querySelectorAll('[data-lb-close]').forEach((el) => {
    el.addEventListener('click', closeLightbox);
  });
  document.querySelector('[data-lb-prev]')?.addEventListener('click', () => stepLightbox(-1));
  document.querySelector('[data-lb-next]')?.addEventListener('click', () => stepLightbox(1));

  lbSpeedBtns.forEach((b) => {
    b.addEventListener('click', () => applyPlaybackRate(Number(b.dataset.lbRate)));
  });

  [lbLeftVideo, lbRightVideo].forEach((v) => {
    v?.addEventListener('play', updatePairSyncUI);
    v?.addEventListener('pause', updatePairSyncUI);
    v?.addEventListener('ended', updatePairSyncUI);
  });

  lbSyncPlay?.addEventListener('click', () => {
    const anyPlaying = (!lbLeftVideo.paused && !lbLeftVideo.ended) || (!lbRightVideo.paused && !lbRightVideo.ended);
    if (anyPlaying) {
      lbLeftVideo.pause();
      lbRightVideo.pause();
    } else {
      lbLeftVideo.play().catch(() => {});
      lbRightVideo.play().catch(() => {});
    }
    updatePairSyncUI();
  });

  lbSyncReplay?.addEventListener('click', () => {
    lbLeftVideo.currentTime = 0;
    lbRightVideo.currentTime = 0;
    lbLeftVideo.play().catch(() => {});
    lbRightVideo.play().catch(() => {});
    updatePairSyncUI();
  });

  document.addEventListener('keydown', (e) => {
    if (!lb || lb.hidden) return;
    if (e.target && ['INPUT', 'TEXTAREA'].includes(e.target.tagName)) return;
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') stepLightbox(-1);
    else if (e.key === 'ArrowRight') stepLightbox(1);
    else if (e.key === '1') applyPlaybackRate(1);
    else if (e.key === '2') applyPlaybackRate(2);
    else if (e.key === '4') applyPlaybackRate(4);
  });

  if ('ResizeObserver' in window && navWrap) {
    new ResizeObserver(() => {
      const cur = navWrap.querySelector('.exp-nav-btn.is-active');
      if (cur) moveNavPill(cur);
    }).observe(navWrap);
  }

  syncOutcomeButtons();
  setBench(activeBench);

  const initialItem = params.get('item');
  if (initialItem && allItems.some((x) => x.id === initialItem)) {
    openLightbox(initialItem);
  }
}

bootExplorer().catch((err) => {
  console.error(err);
});
