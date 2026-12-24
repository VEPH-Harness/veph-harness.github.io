import { initArchitectureWorkbench } from './arch-sim.js?v=20261224d';
import { initInferenceScalingChart } from './libero-pro-charts.js?v=20261207j';
import { initRoboDojoScalingChart } from './robodojo-charts.js?v=20261224a';

const IS_EN = (document.documentElement.lang || '').toLowerCase().startsWith('en');

const plotGrid = '<path class="plot-grid" d="M24 24H336M24 54H336M24 84H336M24 114H336M24 144H336M24 174H336M48 18V174M92 18V174M136 18V174M180 18V174M224 18V174M268 18V174M312 18V174"/>';

const ICONS = {
  play: '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M4.2 3.1a1 1 0 0 1 1.5-.86l7.5 4.9a1 1 0 0 1 0 1.72l-7.5 4.9A1 1 0 0 1 4.2 12.9V3.1Z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.8" width="3.2" height="10.4" rx="1.2"/><rect x="9.3" y="2.8" width="3.2" height="10.4" rx="1.2"/></svg>',
  replay: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 7.8a4.8 4.8 0 1 1 1.4 3.4"/><path d="M3.2 4.2v3.6h3.6"/></svg>',
};

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const mountPlot = (root, name, content) => {
  const holder = root.querySelector(`[data-plot="${name}"]`);
  holder.innerHTML = `<svg viewBox="0 0 360 190" aria-hidden="true" focusable="false">${plotGrid}${content}</svg>`;
  return holder.firstElementChild;
};

const setText = (element, value) => {
  if (element && element.textContent !== value) element.textContent = value;
};

const setRangePct = (input, value, max) => {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  input.style.setProperty('--range-pct', `${pct.toFixed(2)}%`);
};

/* =========================================================
   1. Interactive Subgoal Handoff Simulation
   ========================================================= */
function initHandoff(root) {
  const seek = root.querySelector('#handoff-progress');
  const play = root.querySelector('.demo-play');
  const playIcon = play.querySelector('.play-icon');
  const playLabel = play.querySelector('.play-label');
  const stage = root.querySelector('.demo-stage');
  const narration = root.querySelector('[data-announcement]');
  const phaseChips = Array.from(root.querySelectorAll('[data-jump-phase]'));

  const phases = ['夹住外壳', '抬起插头', '对准插孔', '向下插入', '回放结束'];
  const end = phases.length - 1;
  const sourceX = 84, targetX = 252, startY = 141, liftY = 65, socketY = 153;
  const plugBottom = 17, pinLength = 15, jawTip = 15;
  const jawPadTop = -5;
  const seatedY = socketY - plugBottom;
  const socketCenterline = `M${sourceX} ${startY}V${liftY}H${targetX}V${seatedY}`;

  const boards = ['baseline', 'handoff'].map((name) => {
    const preview = name === 'handoff';
    const gripOffset = preview ? -7 : 14;
    const svg = mountPlot(root, name, `
      <path class="plot-guide" d="${socketCenterline}"/>
      <path class="plot-support" d="M37 173H131V180H37Z"/>
      <path class="plot-strip-base" d="M163 153H339V169Q339 175 332 175H170Q163 175 163 169Z"/>
      <path class="plot-shell" d="M163 153L172 143Q175 140 181 140H328Q331 140 334 145L339 153Z"/>
      <path class="plot-socket-outline" d="M227 153L235 143H275L282 153"/>
      <path class="plot-unused-sockets" d="M181 149L183 145M193 149L195 145M309 149L307 145M321 149L319 145"/>
      <path class="plot-slots" d="M239 153L242 147H248L245 153ZM259 153L262 147H268L265 153Z"/>
      <rect class="plot-power-light" x="315" y="160" width="13" height="4" rx="2"/>
      <g data-pose>
        <path class="plot-cord" d="M-24-9C-42-9-44-13-61-13"/>
        <rect class="plot-shell" x="-24" y="-17" width="48" height="34" rx="6"/>
        <path class="plot-body-detail" d="M-15 9H15M-15-9H-10"/>
        <rect class="plot-pin" x="-13" y="${plugBottom}" width="6" height="${pinLength}" rx="1"/>
        <rect class="plot-pin" x="7" y="${plugBottom}" width="6" height="${pinLength}" rx="1"/>
        <g transform="translate(0 ${gripOffset})">
          <path class="plot-grip" d="M-11-46H11V-30H-11ZM-47-32H47V-23H-47Z"/>
          <path class="plot-grip" data-jaw="left" d="M-40-26H-32V${jawPadTop}H-24V${jawTip}H-40Z"/>
          <path class="plot-grip" data-jaw="right" d="M40-26H32V${jawPadTop}H24V${jawTip}H40Z"/>
        </g>
      </g>
      <path class="plot-collision" data-hit d="M215 148L225 158M225 148L215 158M279 148L289 158M289 148L279 158" visibility="hidden"/>`);
    return {
      preview,
      gripOffset,
      pose: svg.querySelector('[data-pose]'),
      pins: svg.querySelectorAll('.plot-pin'),
      jaws: svg.querySelectorAll('[data-jaw]'),
      hit: svg.querySelector('[data-hit]'),
      result: root.querySelector(`[data-result="${name}"]`),
    };
  });

  let progress = 0;
  let frame = null;

  function setPlayState(mode) {
    const label = mode === 'playing'
      ? '暂停回放'
      : mode === 'ended'
        ? '重新播放'
        : mode === 'paused'
          ? '继续播放'
          : '播放回放';
    const icon = mode === 'playing' ? ICONS.pause : mode === 'ended' ? ICONS.replay : ICONS.play;
    if (playIcon) playIcon.innerHTML = icon;
    if (playLabel) setText(playLabel, label);
    play.setAttribute('aria-label', label);
  }

  function render(value) {
    progress = value;
    const step = Math.floor(value);
    const phase = phases[step];
    setText(stage, phase);
    seek.value = value;
    setRangePct(seek, value, end);
    seek.setAttribute('aria-valuetext', `${phase}，${Math.round((value / end) * 100)}%`);

    phaseChips.forEach((chip) => {
      const idx = Number(chip.dataset.jumpPhase);
      chip.classList.toggle('is-active', idx === step);
    });

    const gap = Math.max(0, 7 * (1 - value));
    const x = step < 2 ? sourceX : step === 2 ? sourceX + (targetX - sourceX) * (value - 2) : targetX;
    const desiredY = step === 0 ? startY
      : step === 1 ? startY + (liftY - startY) * (value - 1)
      : step === 2 ? liftY
      : liftY + (seatedY - liftY) * (value - 3);

    for (const board of boards) {
      const collisionY = socketY - (board.gripOffset + jawTip);
      const blocked = step >= 3 && desiredY >= collisionY;
      const y = blocked ? collisionY : desiredY;
      const visiblePin = step < 3 ? pinLength : Math.max(0, Math.min(pinLength, socketY - y - plugBottom));
      board.pose.setAttribute('transform', `translate(${x} ${y})`);
      board.pins.forEach((pin) => pin.setAttribute('height', visiblePin));
      board.jaws.forEach((jaw, i) => jaw.setAttribute('transform', `translate(${i === 0 ? -gap : gap} 0)`));
      board.hit.setAttribute('visibility', blocked ? 'visible' : 'hidden');
      const grip = board.preview ? '外壳上部' : '外壳下缘';
      const status = blocked
        ? '抓取成功，但夹爪先碰到排插，插头未完全插入。'
        : step === end
          ? '插头完全插入，夹爪未碰到排插。'
          : step === 3
            ? '插脚已对准，向下插入。'
            : step >= 1
              ? `已夹住${grip}，保持同一抓姿。`
              : board.preview
                ? `预检插入净空，选择夹住${grip}。`
                : `只按抓取选姿势，夹向${grip}。`;
      setText(board.result, status);
      board.result.dataset.outcome = blocked ? 'blocked' : step === end ? 'clear' : 'pending';
    }
  }

  function stop() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    setPlayState(progress === end ? 'ended' : progress > 0 ? 'paused' : 'idle');
  }

  function announce() {
    setText(narration, `只检查抓取：${boards[0].result.textContent} 预检插入约束：${boards[1].result.textContent}`);
  }

  function animateTo(target) {
    stop();
    if (reducedMotion.matches) {
      render(target);
      announce();
      return;
    }
    const from = progress;
    const distance = target - from;
    if (Math.abs(distance) < 0.005) {
      render(target);
      return;
    }
    const duration = Math.max(220, Math.min(540, Math.abs(distance) * 260));
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      // Smooth cubic deceleration matching iOS scrubbing settle
      const eased = 1 - Math.pow(1 - t, 3);
      render(from + distance * eased);
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = null;
        setPlayState(progress === end ? 'ended' : progress > 0 ? 'paused' : 'idle');
        announce();
      }
    };
    frame = requestAnimationFrame(tick);
  }

  play.addEventListener('click', () => {
    if (frame !== null) {
      stop();
      announce();
      return;
    }
    if (progress === end) render(0);
    const startingProgress = progress;
    const start = performance.now();
    setPlayState('playing');
    const tick = (now) => {
      const value = Math.min(end, startingProgress + (now - start) / 850);
      render(reducedMotion.matches ? Math.max(startingProgress, Math.floor(value)) : value);
      if (value === end) {
        stop();
        announce();
      } else {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
  });

  seek.addEventListener('input', () => {
    render(Number(seek.value));
    stop();
    announce();
  });

  phaseChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      animateTo(Number(chip.dataset.jumpPhase));
    });
  });

  setPlayState('idle');
  render(0);
  announce();
}

/* =========================================================
   2. Morphing Floating Glass Navigation & Sliding Pill
   ========================================================= */
function initNavigation() {
  const masthead = document.querySelector('.masthead');
  const nav = document.querySelector('[data-segmented-nav]');
  const indicator = nav ? nav.querySelector('[data-nav-indicator]') : null;
  const links = nav ? Array.from(nav.querySelectorAll('[data-section-link]')) : [];
  const floatingTop = document.querySelector('[data-floating-top]');

  let activeId = 'harness-agent';

  function moveIndicator(targetLink) {
    if (!nav || !indicator || !targetLink) return;
    if (nav.offsetParent === null) return;
    const navRect = nav.getBoundingClientRect();
    const linkRect = targetLink.getBoundingClientRect();
    if (!linkRect.width) return;
    nav.style.setProperty('--pill-x', `${(linkRect.left - navRect.left).toFixed(1)}px`);
    nav.style.setProperty('--pill-w', `${linkRect.width.toFixed(1)}px`);
    nav.style.setProperty('--pill-opacity', '1');
  }

  function setActive(id) {
    activeId = id;
    let activeLink = null;
    links.forEach((link) => {
      const match = link.dataset.sectionLink === id;
      link.classList.toggle('is-active', match);
      if (match) activeLink = link;
    });
    if (activeLink) moveIndicator(activeLink);
  }

  // Morph top bar, reading progress bar & reveal floating top pill on scroll
  const progressBar = document.getElementById('progress');
  let scrollRaf = null;
  const updateScrollChrome = () => {
    scrollRaf = null;
    const y = window.scrollY;
    if (masthead) {
      masthead.classList.toggle('is-scrolled', y > 24);
      masthead.classList.toggle('solid', y > 24);
    }
    document.body.classList.toggle('is-page-scrolled', y > 24);
    if (floatingTop) floatingTop.classList.toggle('is-visible', y > 420);
    if (progressBar) {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const pct = Math.max(0, Math.min(100, (y / maxScroll) * 100));
      progressBar.style.width = `${pct.toFixed(2)}%`;
    }
  };
  window.addEventListener('scroll', () => {
    if (scrollRaf === null) scrollRaf = requestAnimationFrame(updateScrollChrome);
  }, { passive: true });
  updateScrollChrome();

  // Scroll-spy for sections
  if (links.length && 'IntersectionObserver' in window) {
    const sections = links
      .map((l) => document.getElementById(l.dataset.sectionLink))
      .filter(Boolean);

    const visibility = new Map();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        visibility.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
      });
      let bestId = activeId;
      let bestScore = -1;
      sections.forEach((sec) => {
        const rect = sec.getBoundingClientRect();
        const score = visibility.get(sec.id) || 0;
        if (score > bestScore && rect.top < window.innerHeight * 0.65) {
          bestScore = score;
          bestId = sec.id;
        }
      });
      if (window.scrollY < 160) bestId = 'harness-agent';
      if (bestId !== activeId) setActive(bestId);
    }, {
      rootMargin: '-22% 0px -45% 0px',
      threshold: [0, 0.15, 0.35, 0.6, 0.9],
    });

    sections.forEach((sec) => observer.observe(sec));
  }

  links.forEach((link) => {
    link.addEventListener('click', () => setActive(link.dataset.sectionLink));
  });

  if (nav && 'ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      const current = nav.querySelector('a.is-active');
      if (current) moveIndicator(current);
    });
    ro.observe(nav);
  }

  requestAnimationFrame(() => setActive(activeId));
}

/* =========================================================
   3. iOS 27 Appearance & Liquid Glass Transparency Control
   ========================================================= */
function initAppearanceSheet() {
  const toggle = document.getElementById('appearance-toggle');
  const sheet = document.getElementById('appearance-sheet');
  const slider = document.getElementById('glass-tint-slider');
  const readout = document.getElementById('glass-tint-readout');
  const themeButtons = Array.from(document.querySelectorAll('[data-theme-option]'));
  if (!toggle || !sheet || !slider) return;

  const root = document.documentElement;
  const safeStorage = {
    get(key) { try { return localStorage.getItem(key); } catch { return null; } },
    set(key, val) { try { localStorage.setItem(key, val); } catch { /* ignore */ } },
  };

  function applyTheme(mode) {
    root.dataset.theme = mode;
    themeButtons.forEach((btn) => {
      const selected = btn.dataset.themeOption === mode;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });
    safeStorage.set('harness-site-theme', mode);
  }

  function applyGlassTint(rawValue) {
    const t = Math.max(0, Math.min(100, Number(rawValue))) / 100;
    // Clear (0%) -> high translucency & bright lensing; Tinted (100%) -> dense frosted diffusion
    const alpha = 0.34 + t * 0.56;
    const alphaScrolled = Math.min(0.95, alpha + 0.12);
    const blur = 14 + t * 22;
    const sat = 225 - t * 85;
    root.style.setProperty('--glass-alpha', alpha.toFixed(3));
    root.style.setProperty('--glass-alpha-scrolled', alphaScrolled.toFixed(3));
    root.style.setProperty('--glass-blur', `${blur.toFixed(1)}px`);
    root.style.setProperty('--glass-sat', `${Math.round(sat)}%`);

    slider.value = String(Math.round(t * 100));
    setRangePct(slider, t * 100, 100);

    const label = IS_EN
      ? (t < 0.2 ? 'Ultra Clear'
        : t < 0.4 ? 'Clear'
        : t < 0.65 ? 'Balanced'
        : t < 0.85 ? 'Soft Frost'
        : 'Tinted')
      : (t < 0.2 ? '极透 Clear'
        : t < 0.4 ? '通透'
        : t < 0.65 ? '均衡'
        : t < 0.85 ? '柔和磨砂'
        : '深磨砂 Tinted');
    setText(readout, label);
    safeStorage.set('harness-site-glass-tint', String(Math.round(t * 100)));
  }

  function setSheetOpen(open) {
    sheet.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }

  toggle.addEventListener('click', (e) => {
    e.stopPropagation();
    setSheetOpen(sheet.hidden);
  });

  document.addEventListener('click', (e) => {
    if (!sheet.hidden && !sheet.contains(e.target) && !toggle.contains(e.target)) {
      setSheetOpen(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) {
      setSheetOpen(false);
      toggle.focus();
    }
  });

  themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeOption));
  });

  slider.addEventListener('input', () => applyGlassTint(slider.value));

  const savedTheme = safeStorage.get('harness-site-theme');
  applyTheme(savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'auto' ? savedTheme : 'auto');

  const savedTint = safeStorage.get('harness-site-glass-tint');
  applyGlassTint(savedTint !== null ? Number(savedTint) : 42);
}

/* =========================================================
   4. Pointer-Driven Specular Light Reflections
   ========================================================= */
function initSpecular() {
  if (reducedMotion.matches || window.matchMedia('(pointer: coarse)').matches) return;
  const targets = document.querySelectorAll('[data-specular]');
  targets.forEach((el) => {
    el.addEventListener('pointermove', (e) => {
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${(e.clientX - rect.left).toFixed(1)}px`);
      el.style.setProperty('--my', `${(e.clientY - rect.top).toFixed(1)}px`);
    }, { passive: true });
  });
}

/* =========================================================
   5. Spring Scroll-Reveal Entrances
   ========================================================= */
function initScrollReveal() {
  const nodes = Array.from(document.querySelectorAll('[data-reveal]'));
  if (!nodes.length) return;

  if (reducedMotion.matches || !('IntersectionObserver' in window)) {
    nodes.forEach((el) => el.classList.add('is-revealed'));
    return;
  }

  document.documentElement.classList.add('js-ready');
  const observer = new IntersectionObserver((entries, obs) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-revealed');
        obs.unobserve(entry.target);
      }
    });
  }, {
    threshold: 0.08,
    rootMargin: '0px 0px -40px 0px',
  });

  nodes.forEach((el) => observer.observe(el));
}

/* =========================================================
   6. Hero Simulation Mosaic
   ========================================================= */
function initHeroMosaic() {
  const stage = document.querySelector('[data-mosaic-stage]');
  const wall = stage?.querySelector('[data-hero-mosaic]');
  if (!wall) return;

  const clips = Array.from(wall.querySelectorAll('.mosaic-tile'), (tile) => ({
    tile, video: tile.querySelector('video'),
  }));
  const filterButtons = Array.from(stage.querySelectorAll('[data-platform-filter]'));
  const hoverInput = window.matchMedia('(hover: hover) and (pointer: fine)');
  let activeButton = null;
  let inViewport = !('IntersectionObserver' in window);

  function preview({ tile, platform } = {}) {
    const focusedTile = activeButton ? null : tile;
    const focusedPlatform = activeButton?.dataset.platformFilter ?? platform;
    stage.classList.toggle('is-video-previewing', Boolean(focusedTile || focusedPlatform));
    stage.classList.toggle('is-tile-previewing', Boolean(focusedTile));
    clips.forEach(({ tile: candidate }) => {
      candidate.classList.toggle('is-previewed', candidate === focusedTile || candidate.dataset.platform === focusedPlatform);
    });
  }

  function bindPreview(element, target) {
    element.addEventListener('pointerenter', (event) => {
      if (!activeButton && hoverInput.matches && event.pointerType === 'mouse') preview(target());
    });
    element.addEventListener('pointerleave', () => {
      if (!activeButton) preview();
    });
  }

  function applyPlayback() {
    const shouldPlay = inViewport && !document.hidden && !reducedMotion.matches;
    const platform = activeButton?.dataset.platformFilter;
    clips.forEach(({ tile, video }) => {
      if (shouldPlay && (!platform || tile.dataset.platform === platform)) {
        if (video.paused) video.play().catch(() => {});
      } else {
        video.pause();
      }
    });
  }

  clips.forEach(({ tile, video }) => {
    bindPreview(tile, () => ({ tile }));
    const startAt = Number(video.dataset.start) || 0;
    const prime = () => {
      video.playbackRate = Number(video.dataset.rate) || 1;
      if (!reducedMotion.matches && startAt > 0 && Number.isFinite(video.duration) && video.duration > 2) {
        video.currentTime = Math.min(startAt, video.duration - 1);
      }
    };
    if (video.readyState >= 1) prime();
    else video.addEventListener('loadedmetadata', prime, { once: true });
  });

  filterButtons.forEach((button) => {
    bindPreview(button, () => ({ platform: button.dataset.platformFilter }));
    button.addEventListener('click', () => {
      activeButton = activeButton === button ? null : button;
      wall.setAttribute('aria-hidden', String(!activeButton));
      filterButtons.forEach((filter) => filter.setAttribute('aria-pressed', String(filter === activeButton)));
      preview();
      applyPlayback();
    });
  });

  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      applyPlayback();
    });
    observer.observe(wall);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) preview();
    applyPlayback();
  });
  hoverInput.addEventListener('change', () => preview());
  reducedMotion.addEventListener('change', applyPlayback);
  applyPlayback();
}

/* =========================================================
   7. Page 3: Core Mechanisms Deep-Dive Workbench
   ========================================================= */
function initMechanismsWorkbench() {
  const section = document.querySelector('[data-mech-workbench]');
  if (!section) return;

  const tabsWrap = section.querySelector('[data-mech-tabs]');
  const thumb = section.querySelector('[data-mech-thumb]');
  const tabBtns = Array.from(section.querySelectorAll('[data-mech-tab]'));
  const panes = Array.from(section.querySelectorAll('[data-mech-pane]'));
  const specCard = section.querySelector('.mech-spec-card');

  const elBadge = section.querySelector('[data-mech-badge]');
  const elFile = section.querySelector('[data-mech-file]');
  const elTitle = section.querySelector('[data-mech-title]');
  const elDesc = section.querySelector('[data-mech-desc]');
  const elTermLabel = section.querySelector('[data-mech-term-label]');
  const elCode = section.querySelector('[data-mech-code]');
  const elPills = section.querySelector('[data-mech-pills]');
  const elLink = section.querySelector('[data-mech-link]');
  const elLinkText = section.querySelector('[data-mech-link-text]');

  const SPECS = IS_EN ? {
    preview: {
      badge: '3D Probe & Dream Action',
      file: 'grasp_and_dream_cell.py',
      title: '3D Grasp Probing, Clearance & Chain Preview',
      desc: 'Scores CoM-balanced 3D grasps under occlusion shadows, propagates downstream clearance, previews L1–L4 chains at zero motion cost, and cruises Corridor MoveTo RGB-D obstacle arches.',
      termLabel: 'grasp_and_dream_cell.py',
      code: `# 1. Embodiment-aware 3D grasp probe (CoM balance + occlusion shadow + 3mm voxel)
grasps = robo.find_grasps(target_id, pinch_lever=True, com_balance=True)
# 2. Offline L1–L4 chain preview (0 physical motion) + RGB-D corridor arch
reports = [robo.dream_moves(build_chain(g, dest)) for g in grasps[:6]]
best = min((r for r in reports if r.ik_ok and r.clearance_ok), key=lambda r: r.max_step_dq)
robo.move_to(pose=best.grasp_pose, corridor_arch=True, settle="lag_aware")`,
      pills: ['CoM 3D grasp probe', 'L1–L4 zero-motion preview', 'RGB-D corridor arch'],
      href: 'benchmarks-en.html?bench=robodojo&item=rd-plug-handoff',
      linkText: 'Plug Handoff Ablation',
    },
    contract: {
      badge: 'VLA-Coder Mixer',
      file: 'segmented_handoff.py',
      title: 'Tick-Level Stop Gates & Action Truncation',
      desc: 'Verifies carry evidence on every control tick; truncates uncommitted VLA steps upon confirmation so MoveTo takes over cleanly.',
      termLabel: 'segmented_handoff.py',
      code: `grasp = robo.vla(prompt=inst, segment={
    "target_id": obj_id, "arm": "left",
    "stop_when": "grasp_verified", "max_steps": 16,
})
if grasp.status == "completed" and grasp.data["handoff_ready"]:
    # Verified at tick 4 -> drop remaining 12 ticks, preserve gripper closure
    result = robo.move_to(arm="left", xyz=dest_xyz, segment={
        "target_id": obj_id, "stop_when": "target_reached",
    })`,
      pills: ['Hold ≥ 2 ticks', 'Lift ≥ 0.05 m', 'TCP tol 0.012 m'],
      href: 'benchmarks-en.html?bench=robodojo&item=rd-mugs-ablation',
      linkText: 'Hang Mugs Ablation',
    },
    trace: {
      badge: 'Verifiable Trace',
      file: 'receipt_trace.jsonl',
      title: 'Observation Firewall, Seat Check & Bounded Memory',
      desc: 'Isolates private simulator truth from public observations; enforces native action horizons, observable grip-seat & release checks, bounded episodic memory, and experience-tree rollback.',
      termLabel: 'receipt_trace.jsonl',
      code: `{"node":"1","tool":"probe_grasp","grip_seated":true,"com_margin_mm":14.2}
{"node":"1","tool":"move_to","status":"completed","corridor_arch":true,
 "release_verified":true,"horizon_left":248,"snapshot":"control-1-8"}

# Private sidecar stays sealed; bounded context keeps 3 full receipts + code state`,
      pills: ['Zero truth leakage', 'Grip seat & release check', 'Bounded memory & reuse'],
      href: 'benchmarks-en.html?bench=robodojo&item=rd-eggs-recovery',
      linkText: 'Egg Recovery Rollout',
    },
    evolve: {
      badge: 'Harness RL & Distill',
      file: 'evolution_protocol.py',
      title: 'Receipt-Driven RL & Trajectory Distillation',
      desc: 'Reinforces both systems using verifiable execution receipts and distills verified Coder corridors into VLA with online Coder fallback.',
      termLabel: 'evolution_protocol.py',
      code: `# 1. Harness RL: reinforce System 1 / System 2 from geometry & receipt signals
rl_vla   = HarnessRL(policy=vla, reward=["reachability", "clearance"])
rl_coder = HarnessRL(policy=coder, reward=["subgoal_done", "recovery"])

# 2. Cross-layer distillation: supervise VLA with verified Coder trajectories
verified = trace_store.filter(status="completed", pose_verified=True)
distill(teacher=verified, student=vla, fallback_on_perturb=coder)`,
      pills: ['Dual-system RL', 'Verified distillation', 'Coder fallback'],
      href: '#architecture',
      linkText: 'Back to Architecture',
    },
  } : {
    preview: {
      badge: '3D 探针 & Dream Action',
      file: 'grasp_and_dream_cell.py',
      title: '3D 抓取探针、走廊避障与候选链预演',
      desc: '结合本体指垫几何、质心短轴平衡与遮挡阴影筛选 3D 抓姿；零物理动作验算 L1–L4 动作链，并由 Corridor MoveTo 自动规划 RGB-D 走廊越障拱线。',
      termLabel: 'grasp_and_dream_cell.py',
      code: `# 1. 本体感知 3D 抓取探针（质心平衡 + 单视角遮挡阴影 + 3mm 体素净空）
grasps = robo.find_grasps(target_id, pinch_lever=True, com_balance=True)
# 2. 离线 L1–L4 动作链预演（0 物理动作）+ RGB-D 走廊自动越障拱线
reports = [robo.dream_moves(build_chain(g, dest)) for g in grasps[:6]]
best = min((r for r in reports if r.ik_ok and r.clearance_ok), key=lambda r: r.max_step_dq)
robo.move_to(pose=best.grasp_pose, corridor_arch=True, settle="lag_aware")`,
      pills: ['质心平衡 3D 抓取探针', 'L1–L4 零动作预演', 'RGB-D 走廊越障拱线'],
      href: 'benchmarks.html?bench=robodojo&item=rd-plug-handoff',
      linkText: '插头消融录像',
    },
    contract: {
      badge: 'VLA-Coder Mixer',
      file: 'segmented_handoff.py',
      title: '步级停止判据与动作截断',
      desc: '动作块按控制步逐帧核验持物证据；达标当步截断未执行余量，由 MoveTo 继承实测位姿与夹爪闭合度接管。',
      termLabel: 'segmented_handoff.py',
      code: `grasp = robo.vla(prompt=inst, segment={
    "target_id": obj_id, "arm": "left",
    "stop_when": "grasp_verified", "max_steps": 16,
})
if grasp.status == "completed" and grasp.data["handoff_ready"]:
    # 第 4 步确认抓稳 -> 丢弃剩余 12 步，恢复已确认夹爪闭合度
    result = robo.move_to(arm="left", xyz=dest_xyz, segment={
        "target_id": obj_id, "stop_when": "target_reached",
    })`,
      pills: ['持物稳定 ≥ 2 ticks', '表面抬升 ≥ 0.05 m', 'TCP 容差 0.012 m'],
      href: 'benchmarks.html?bench=robodojo&item=rd-mugs-ablation',
      linkText: '挂杯消融录像',
    },
    trace: {
      badge: 'Verifiable Trace',
      file: 'receipt_trace.jsonl',
      title: '观测隔离、持物释物核验与有界记忆',
      desc: '隔离仿真私有真值与公开观测，统一原生动作步限、可观测持物/释物核验、有界局内记忆与局内 Python 代码复用，支持经验树分支回溯。',
      termLabel: 'receipt_trace.jsonl',
      code: `{"node":"1","tool":"probe_grasp","grip_seated":true,"com_margin_mm":14.2}
{"node":"1","tool":"move_to","status":"completed","corridor_arch":true,
 "release_verified":true,"horizon_left":248,"snapshot":"control-1-8"}

# 终局前私有侧车恒为空；有界上下文保留 3 条完整回执与局内代码状态`,
      pills: ['私有真值隔离', '持物与释物核验', '有界记忆与代码复用'],
      href: 'benchmarks.html?bench=robodojo&item=rd-eggs-recovery',
      linkText: '鸡蛋纠错录像',
    },
    evolve: {
      badge: 'Harness RL & Distill',
      file: 'evolution_protocol.py',
      title: '回执强化学习与验证轨迹蒸馏',
      desc: '基于底座可达性与成败回执分别强化双系统，并将经物理验证的 Coder 空间轨迹蒸馏给 VLA，兼顾直执速度与扰动恢复。',
      termLabel: 'evolution_protocol.py',
      code: `# 1. Harness RL：基于几何与执行回执分别强化 System 1 / System 2
rl_vla   = HarnessRL(policy=vla, reward=["reachability", "clearance"])
rl_coder = HarnessRL(policy=coder, reward=["subgoal_done", "recovery"])

# 2. 跨层蒸馏：以物理验证通过的 Coder 空间轨迹监督 VLA
verified = trace_store.filter(status="completed", pose_verified=True)
distill(teacher=verified, student=vla, fallback_on_perturb=coder)`,
      pills: ['双系统独立 RL', '验证轨迹蒸馏', '扰动自动兜底'],
      href: '#architecture',
      linkText: '回看系统架构',
    },
  };

  const HASH_MAP = {
    '#hierarchical-dream-action': 'preview',
    '#vla-coder-mixer': 'contract',
    '#built': 'contract',
    '#mechanisms-trace': 'trace',
    '#mechanisms-evolve': 'evolve',
  };

  function moveThumb(activeBtn) {
    if (!tabsWrap || !thumb || !activeBtn || tabsWrap.offsetParent === null) return;
    const wrapRect = tabsWrap.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (!btnRect.width) return;
    tabsWrap.style.setProperty('--m-thumb-x', `${(btnRect.left - wrapRect.left).toFixed(1)}px`);
    tabsWrap.style.setProperty('--m-thumb-w', `${btnRect.width.toFixed(1)}px`);
    tabsWrap.style.setProperty('--m-thumb-op', '1');
  }

  function setTab(key, animate = true) {
    const spec = SPECS[key];
    if (!spec) return;
    section.dataset.mechActive = key;

    let activeBtn = null;
    tabBtns.forEach((btn) => {
      const match = btn.dataset.mechTab === key;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-selected', String(match));
      if (match) activeBtn = btn;
    });
    if (activeBtn) moveThumb(activeBtn);

    panes.forEach((pane) => {
      const match = pane.dataset.mechPane === key;
      pane.classList.toggle('is-active', match);
      pane.hidden = !match;
    });

    if (animate && specCard && !reducedMotion.matches) {
      specCard.classList.remove('is-switching');
      void specCard.offsetWidth;
      specCard.classList.add('is-switching');
    }

    setText(elBadge, spec.badge);
    setText(elFile, spec.file);
    setText(elTitle, spec.title);
    setText(elDesc, spec.desc);
    setText(elTermLabel, spec.termLabel);
    setText(elCode, spec.code);
    if (elPills) {
      elPills.innerHTML = spec.pills.map((p) => `<span>${p}</span>`).join('');
    }
    if (elLink) elLink.setAttribute('href', spec.href);
    setText(elLinkText, spec.linkText);
  }

  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => setTab(btn.dataset.mechTab, true));
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = tabBtns[(idx + (e.key === 'ArrowRight' ? 1 : tabBtns.length - 1)) % tabBtns.length];
      next.focus();
      setTab(next.dataset.mechTab, true);
    });
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    const mapped = HASH_MAP[link.getAttribute('href')];
    if (mapped) setTab(mapped, true);
  });

  window.addEventListener('hashchange', () => {
    const mapped = HASH_MAP[window.location.hash];
    if (mapped) setTab(mapped, false);
  });

  if ('ResizeObserver' in window && tabsWrap) {
    const ro = new ResizeObserver(() => {
      const current = tabsWrap.querySelector('.mech-tab-btn.is-active');
      if (current) moveThumb(current);
    });
    ro.observe(tabsWrap);
  }

  const initialTab = HASH_MAP[window.location.hash] || 'contract';
  requestAnimationFrame(() => setTab(initialTab, false));
}

function initResultsWorkbench() {
  const section = document.querySelector('[data-results-workbench]');
  if (!section) return;

  const tabsWrap = section.querySelector('[data-results-tabs]');
  const thumb = section.querySelector('[data-results-thumb]');
  const tabBtns = Array.from(section.querySelectorAll('[data-results-tab]'));
  const panes = Array.from(section.querySelectorAll('[data-results-pane]'));

  const HASH_MAP = {
    '#results-libero': 'libero',
    '#results-robodojo': 'robodojo',
    '#results-robolab': 'robolab',
  };

  function moveThumb(activeBtn) {
    if (!tabsWrap || !thumb || !activeBtn || tabsWrap.offsetParent === null) return;
    const wrapRect = tabsWrap.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (!btnRect.width) return;
    tabsWrap.style.setProperty('--thumb-x', `${(btnRect.left - wrapRect.left).toFixed(1)}px`);
    tabsWrap.style.setProperty('--thumb-w', `${btnRect.width.toFixed(1)}px`);
    tabsWrap.style.setProperty('--thumb-opacity', '1');
  }

  function setTab(key) {
    const valid = tabBtns.some((b) => b.dataset.resultsTab === key);
    if (!valid) return;
    section.dataset.resultsActive = key;

    let activeBtn = null;
    tabBtns.forEach((btn) => {
      const match = btn.dataset.resultsTab === key;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-selected', String(match));
      if (match) activeBtn = btn;
    });
    if (activeBtn) moveThumb(activeBtn);

    panes.forEach((pane) => {
      const match = pane.dataset.resultsPane === key;
      pane.classList.toggle('is-active', match);
      pane.hidden = !match;
    });
  }

  tabBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => setTab(btn.dataset.resultsTab));
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = tabBtns[(idx + (e.key === 'ArrowRight' ? 1 : tabBtns.length - 1)) % tabBtns.length];
      next.focus();
      setTab(next.dataset.resultsTab);
    });
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href^="#"]');
    if (!link) return;
    const mapped = HASH_MAP[link.getAttribute('href')];
    if (mapped) setTab(mapped);
  });

  window.addEventListener('hashchange', () => {
    const mapped = HASH_MAP[window.location.hash];
    if (mapped) setTab(mapped);
  });

  if ('ResizeObserver' in window && tabsWrap) {
    const ro = new ResizeObserver(() => {
      const current = tabsWrap.querySelector('.arch-mode-btn.is-active');
      if (current) moveThumb(current);
    });
    ro.observe(tabsWrap);
  }

  const initialTab = HASH_MAP[window.location.hash] || 'libero';
  requestAnimationFrame(() => setTab(initialTab));
}

function initLangSwitch() {
  const link = document.querySelector('[data-lang-switch]');
  if (!link) return;
  const baseHref = link.getAttribute('href') || '';
  link.addEventListener('click', () => {
    const hash = window.location.hash || '';
    if (hash) link.setAttribute('href', `${baseHref.split('#')[0]}${hash}`);
  });
}

function initBibtexCopy() {
  const btn = document.getElementById('bibtex-copy');
  const pre = document.getElementById('bibtex');
  if (!btn || !pre) return;
  btn.addEventListener('click', async () => {
    const raw = (pre.textContent || '').replace(btn.textContent || '', '').trim();
    try {
      await navigator.clipboard.writeText(raw);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = raw;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const prev = btn.textContent;
    btn.textContent = IS_EN ? 'Copied ✓' : '已复制 ✓';
    btn.classList.add('is-copied');
    setTimeout(() => {
      btn.textContent = prev;
      btn.classList.remove('is-copied');
    }, 1800);
  });
}

/* =========================================================
   Boot
   ========================================================= */
const handoffRoot = document.querySelector('[data-demo="handoff"]');
if (handoffRoot) {
  initHandoff(handoffRoot);
  handoffRoot.hidden = false;
}
initLangSwitch();
initNavigation();
initAppearanceSheet();
initSpecular();
initScrollReveal();
initHeroMosaic();
initArchitectureWorkbench({ setText, setRangePct, reducedMotion });
initMechanismsWorkbench();
initResultsWorkbench();
initInferenceScalingChart();
initRoboDojoScalingChart();
initBibtexCopy();
