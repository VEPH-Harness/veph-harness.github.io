/* =========================================================
   RoboDojo Success Rate vs. Episode Time Curve Chart
   Backed by site/data/robodojo-curves.json (EXP-0146, dataset_seed=1)
   Solid: cumulative success rate of episodes finished within t
   Dashed reference lines: published baseline final success rates
   ========================================================= */

const IS_EN = (document.documentElement.lang || '').toLowerCase().startsWith('en');

const REF_META = [
  { key: 'hexashell', cls: 'ref-hexashell', label: 'HexaShell*' },
  { key: 'knowin', cls: 'ref-knowin', label: 'KnowinAgent' },
  { key: 'base_astra', cls: 'ref-base', label: 'Base Astra' },
];

function fmtTimeTick(sec) {
  if (sec === 0) return '0';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = sec / 60;
  if (Math.abs(m - Math.round(m)) < 0.01) return `${Math.round(m)}m`;
  return `${m.toFixed(1)}m`;
}

function fmtMin(sec) {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '—';
  return `${(sec / 60).toFixed(1)}m`;
}

function fmtTimeLong(sec) {
  if (sec < 60) return IS_EN ? `${Math.round(sec)} s` : `${Math.round(sec)} 秒`;
  const m = sec / 60;
  const mStr = Math.abs(m - Math.round(m)) < 0.01 ? `${Math.round(m)}` : m.toFixed(1);
  return IS_EN ? `${mStr} min (${Math.round(sec)} s)` : `${mStr} 分钟 (${Math.round(sec)} s)`;
}

function fmtPct(v) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return `${Number(v).toFixed(1)}%`;
}

function crossingTime(times, rates, target) {
  if (target === null || target === undefined) return null;
  let prev = null;
  for (let i = 0; i < times.length; i += 1) {
    const r = rates[i];
    if (r === null || r === undefined) continue;
    if (r >= target) {
      if (!prev) return times[i];
      const [pt, pr] = prev;
      if (r === pr) return times[i];
      return pt + ((target - pr) / (r - pr)) * (times[i] - pt);
    }
    prev = [times[i], r];
  }
  return null;
}

export async function initRoboDojoScalingChart() {
  const root = document.querySelector('[data-dojo-scaling-panel]');
  if (!root) return;

  const svgHolder = root.querySelector('[data-dojo-scaling-svg]');
  const tooltip = root.querySelector('[data-dojo-scaling-tooltip]');
  const crossStrip = root.querySelector('[data-dojo-scaling-cross]');
  const scopeBtns = Array.from(root.querySelectorAll('[data-dojo-scaling-scope]'));
  const axisBtns = Array.from(root.querySelectorAll('[data-dojo-scaling-axis]'));
  const legendBtns = Array.from(root.querySelectorAll('[data-dojo-scaling-series]'));

  const kpiFinal = root.querySelector('[data-dojo-kpi-final]');
  const kpiFinalSub = root.querySelector('[data-dojo-kpi-final-sub]');
  const kpiMedian = root.querySelector('[data-dojo-kpi-median]');
  const kpiMedianSub = root.querySelector('[data-dojo-kpi-median-sub]');
  const kpi10m = root.querySelector('[data-dojo-kpi-10m]');
  const kpi10mSub = root.querySelector('[data-dojo-kpi-10m-sub]');
  const kpi30m = root.querySelector('[data-dojo-kpi-30m]');
  const kpi30mSub = root.querySelector('[data-dojo-kpi-30m-sub]');

  let data;
  try {
    const res = await fetch('data/robodojo-curves.json?v=20261224a');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.error('Failed to load RoboDojo curve data:', err);
    if (svgHolder) {
      svgHolder.innerHTML = `<div class="scaling-error">${IS_EN ? 'Unable to load success-time curve data.' : '无法加载成功率-耗时曲线数据。'}</div>`;
    }
    return;
  }

  const SERIES_META = [
    {
      key: 'active',
      label: IS_EN ? 'Active time' : '活跃耗时',
      endLabel: IS_EN ? 'Active' : '活跃',
      cls: 'series-active',
      dashed: false,
    },
    {
      key: 'gross',
      label: IS_EN ? 'Incl. cold start' : '含冷启耗时',
      endLabel: IS_EN ? 'Gross' : '冷启',
      cls: 'series-gross',
      dashed: false,
    },
  ];

  const times = data.times_s;
  const xMax = times[times.length - 1];
  const LOG_MIN = times[0];

  let activeScope = 'primary4';
  let activeAxis = 'log';
  const visibleSeries = new Set(['active', 'gross']);
  let refsVisible = true;

  function makeScales(W, H, PAD) {
    const PW = W - PAD.left - PAD.right;
    const PH = H - PAD.top - PAD.bottom;
    const xFor = (sec) => {
      if (activeAxis === 'log') {
        const clamped = Math.max(LOG_MIN, Math.min(xMax, sec));
        const t = (Math.log10(clamped) - Math.log10(LOG_MIN)) / (Math.log10(xMax) - Math.log10(LOG_MIN));
        return PAD.left + t * PW;
      }
      const clamped = Math.max(0, Math.min(xMax, sec));
      return PAD.left + (clamped / xMax) * PW;
    };
    const yFor = (pct) => PAD.top + PH - (Math.max(0, Math.min(100, pct)) / 100) * PH;
    return { PW, PH, xFor, yFor };
  }

  function buildPath(rates, xFor, yFor) {
    const pts = [];
    for (let i = 0; i < times.length; i += 1) {
      const r = rates[i];
      if (r === null || r === undefined) continue;
      pts.push([xFor(times[i]), yFor(r), times[i], r, i]);
    }
    if (!pts.length) return { d: '', areaD: '', pts };
    const d = pts.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const last = pts[pts.length - 1];
    const first = pts[0];
    const baseY = yFor(0).toFixed(1);
    const areaD = `${d} L${last[0].toFixed(1)},${baseY} L${first[0].toFixed(1)},${baseY} Z`;
    return { d, areaD, pts };
  }

  function ticksFor() {
    if (activeAxis === 'log') return [30, 60, 120, 300, 600, 1200, 1800, 3600, 6600];
    return [0, 900, 1800, 2700, 3600, 4500, 5400, 6600];
  }

  function updateKPIs(sc) {
    const a = sc.active;
    const g = sc.gross;
    const isPrimary = activeScope === 'primary4';

    if (kpiFinal) kpiFinal.textContent = fmtPct(a.final_pct);
    if (kpiFinalSub) {
      const countStr = `${sc.succ}/${sc.n}`;
      kpiFinalSub.textContent = isPrimary
        ? (IS_EN ? `${countStr} eps · 4-dim equal-weight macro` : `${countStr} 局 · 四维等权 Macro`)
        : (IS_EN ? `${countStr} episodes` : `${countStr} 局`);
    }

    if (kpiMedian) kpiMedian.textContent = fmtMin(a.median_succ_s);
    if (kpiMedianSub) {
      kpiMedianSub.textContent = IS_EN
        ? `active · gross ${fmtMin(g.median_succ_s)} · p90 ${fmtMin(a.p90_succ_s)}`
        : `活跃 · 含冷启 ${fmtMin(g.median_succ_s)} · p90 ${fmtMin(a.p90_succ_s)}`;
    }

    if (kpi10m) kpi10m.textContent = fmtPct(a.milestones['600'] && a.milestones['600'].pct);
    if (kpi10mSub) {
      kpi10mSub.textContent = IS_EN
        ? `active · incl. cold start ${fmtPct(g.milestones['600'] && g.milestones['600'].pct)}`
        : `活跃 · 含冷启 ${fmtPct(g.milestones['600'] && g.milestones['600'].pct)}`;
    }

    if (kpi30m) kpi30m.textContent = fmtPct(a.milestones['1800'] && a.milestones['1800'].pct);
    if (kpi30mSub) {
      kpi30mSub.textContent = IS_EN
        ? `active · incl. cold start ${fmtPct(g.milestones['1800'] && g.milestones['1800'].pct)}`
        : `活跃 · 含冷启 ${fmtPct(g.milestones['1800'] && g.milestones['1800'].pct)}`;
    }
  }

  function renderCrossStrip(sc) {
    if (!crossStrip) return;
    const chips = [];
    REF_META.forEach((ref) => {
      const target = sc.refs ? sc.refs[ref.key] : null;
      if (target === null || target === undefined) return;
      const cross = crossingTime(times, sc.active.rates, target);
      if (cross !== null) {
        chips.push(
          IS_EN
            ? `<span class="attr-stat-chip is-good"><strong>${fmtMin(cross)}</strong> active reaches ${ref.label} full SR ${fmtPct(target)}</span>`
            : `<span class="attr-stat-chip is-good"><strong>${fmtMin(cross)}</strong> 活跃达 ${ref.label} 全程 ${fmtPct(target)}</span>`
        );
      } else {
        chips.push(
          IS_EN
            ? `<span class="attr-stat-chip"><strong>${fmtPct(sc.active.final_pct)}</strong> final, below ${ref.label} ${fmtPct(target)}</span>`
            : `<span class="attr-stat-chip"><strong>${fmtPct(sc.active.final_pct)}</strong> 最终，未及 ${ref.label} ${fmtPct(target)}</span>`
        );
      }
    });
    if (!chips.length) {
      crossStrip.innerHTML = '';
      crossStrip.hidden = true;
      return;
    }
    crossStrip.hidden = false;
    crossStrip.innerHTML = `
      <span class="dojo-cross-label">${IS_EN ? 'Active-time milestones' : '活跃耗时达标节点'}</span>
      ${chips.join('')}
    `;
  }

  function renderSingle() {
    const sc = data.scopes[activeScope];
    if (!sc || !svgHolder) return;
    updateKPIs(sc);
    renderCrossStrip(sc);

    const W = 820;
    const H = 296;
    const PAD = { top: 22, right: 84, bottom: 42, left: 50 };
    const { PW, PH, xFor, yFor } = makeScales(W, H, PAD);
    const xTicks = ticksFor();
    const yTicks = [0, 20, 40, 60, 80, 100];

    const gridY = yTicks.map((y) => {
      const py = yFor(y).toFixed(1);
      return `
        <line class="sc-grid-h" x1="${PAD.left}" y1="${py}" x2="${W - PAD.right}" y2="${py}"/>
        <text class="sc-axis-label sc-y-label" x="${PAD.left - 10}" y="${(Number(py) + 3.5).toFixed(1)}" text-anchor="end">${y}%</text>
      `;
    }).join('');

    const gridX = xTicks.map((sec) => {
      const px = xFor(sec).toFixed(1);
      return `
        <line class="sc-grid-v" x1="${px}" y1="${PAD.top}" x2="${px}" y2="${PAD.top + PH}"/>
        <text class="sc-axis-label sc-x-label" x="${px}" y="${H - 18}" text-anchor="middle">${fmtTimeTick(sec)}</text>
      `;
    }).join('');

    const renderedSeries = SERIES_META.map((meta) => {
      const s = sc[meta.key];
      const built = buildPath(s.rates, xFor, yFor);
      return { meta, s, built };
    });

    const areasSvg = renderedSeries
      .filter((item) => visibleSeries.has(item.meta.key) && item.built.areaD)
      .map((item) => `<path class="sc-area ${item.meta.cls}" d="${item.built.areaD}"/>`)
      .join('');

    // Endpoint labels (series name + final SR), vertically separated on collision
    const endLabels = renderedSeries
      .filter((item) => visibleSeries.has(item.meta.key) && item.built.pts.length)
      .map((item) => {
        const last = item.built.pts[item.built.pts.length - 1];
        return {
          cls: item.meta.cls,
          x: last[0],
          y: last[1],
          text: `${item.meta.endLabel} ${fmtPct(item.s.final_pct)}`,
        };
      });

    endLabels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < endLabels.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        if (Math.abs(endLabels[i].x - endLabels[j].x) < 82 && Math.abs(endLabels[i].y - endLabels[j].y) < 17) {
          endLabels[i].y = Math.min(PAD.top + PH - 4, endLabels[j].y + 17);
        }
      }
    }

    // Rough text-box collision avoidance for baseline and crossing labels
    const estTextWidth = (txt, fs) => {
      let w = 0;
      for (const ch of txt) w += ch.charCodeAt(0) > 255 ? fs : fs * 0.58;
      return w;
    };
    const placedBoxes = [];
    const boxFor = (x, y, anchor, txt, fs) => {
      const w = estTextWidth(txt, fs);
      const x1 = anchor === 'start' ? x : anchor === 'end' ? x - w : x - w / 2;
      return { x1, x2: x1 + w, y1: y - fs, y2: y + 2 };
    };
    const hitsPlaced = (b) => placedBoxes.some((p) => !(b.x2 < p.x1 - 2 || b.x1 > p.x2 + 2 || b.y2 < p.y1 - 2 || b.y1 > p.y2 + 2));
    const inBounds = (b) => b.x1 >= 4 && b.x2 <= W - 4 && b.y1 >= 4 && b.y2 <= H - 26;
    const placeLabel = (txt, candidates, fs) => {
      for (const c of candidates) {
        const b = boxFor(c.x, c.y, c.anchor, txt, fs);
        if (!inBounds(b) || hitsPlaced(b)) continue;
        placedBoxes.push(b);
        return c;
      }
      return null;
    };

    endLabels.forEach((l) => {
      placedBoxes.push(boxFor(l.x + 8, l.y + 3.5, 'start', l.text, 10.5));
    });

    // Published baseline reference lines (final success rate)
    const refLines = [];
    const refDots = [];
    if (refsVisible) {
      REF_META.forEach((ref) => {
        const target = sc.refs ? sc.refs[ref.key] : null;
        if (target === null || target === undefined) return;
        const py = yFor(target);
        const refText = `${ref.label} ${fmtPct(target)}`;
        const refPos = placeLabel(refText, [
          { x: PAD.left + 6, y: py - 5, anchor: 'start' },
          { x: PAD.left + 6, y: py + 11, anchor: 'start' },
          { x: W - PAD.right - 4, y: py - 5, anchor: 'end' },
          { x: W - PAD.right - 4, y: py + 11, anchor: 'end' },
        ], 9.5);
        refLines.push(`
          <line class="sc-ref-line ${ref.cls}" x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${W - PAD.right}" y2="${py.toFixed(1)}"/>
          ${refPos ? `<text class="sc-ref-tag ${ref.cls}" x="${refPos.x.toFixed(1)}" y="${refPos.y.toFixed(1)}" text-anchor="${refPos.anchor}">${refText}</text>` : ''}
        `);
        if (visibleSeries.has('active')) {
          const cross = crossingTime(times, sc.active.rates, target);
          if (cross !== null) {
            const cx = xFor(cross);
            const crossText = fmtMin(cross);
            const crossPos = placeLabel(crossText, [
              { x: cx + 7, y: py - 6, anchor: 'start' },
              { x: cx - 7, y: py - 6, anchor: 'end' },
              { x: cx, y: py - 8, anchor: 'middle' },
              { x: cx + 7, y: py - 19, anchor: 'start' },
              { x: cx - 7, y: py - 19, anchor: 'end' },
              { x: cx + 7, y: py + 13, anchor: 'start' },
              { x: cx, y: py + 14, anchor: 'middle' },
            ], 9.5);
            refDots.push(`
              <circle class="sc-cross-dot ${ref.cls}" cx="${cx.toFixed(1)}" cy="${py.toFixed(1)}" r="3.6"/>
              ${crossPos ? `<text class="sc-cross-tag ${ref.cls}" x="${crossPos.x.toFixed(1)}" y="${crossPos.y.toFixed(1)}" text-anchor="${crossPos.anchor}">${crossText}</text>` : ''}
            `);
          }
        }
      });
    }

    const linesSvg = renderedSeries
      .filter((item) => visibleSeries.has(item.meta.key) && item.built.d)
      .map((item) => {
        const last = item.built.pts[item.built.pts.length - 1];
        return `
          <path class="sc-line ${item.meta.cls}" d="${item.built.d}"/>
          <circle class="sc-end-dot ${item.meta.cls}" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4.2"/>
        `;
      })
      .join('');

    const endLabelsSvg = endLabels
      .map((l) => `<text class="sc-end-label ${l.cls}" x="${(l.x + 8).toFixed(1)}" y="${(l.y + 3.5).toFixed(1)}">${l.text}</text>`)
      .join('');

    const xAxisTitle = IS_EN
      ? `Per-episode Time (${activeAxis === 'log' ? 'Log Scale' : 'Linear Scale'})`
      : `单局耗时（${activeAxis === 'log' ? '对数坐标' : '线性坐标'}）`;
    const yAxisTitle = IS_EN ? 'Cumulative Success Rate (%)' : '累计成功率 (%)';

    svgHolder.innerHTML = `
      <svg class="scaling-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${IS_EN ? 'RoboDojo cumulative success rate versus per-episode time curve' : 'RoboDojo 累计成功率与单局耗时关系曲线'}">
        <defs>
          <linearGradient id="dojoScGradActive" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" class="sc-stop-active" stop-opacity="0.22"/>
            <stop offset="100%" class="sc-stop-active" stop-opacity="0.01"/>
          </linearGradient>
          <linearGradient id="dojoScGradGross" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" class="sc-stop-gross" stop-opacity="0.16"/>
            <stop offset="100%" class="sc-stop-gross" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        <g class="sc-grid">${gridY}${gridX}</g>
        <line class="sc-axis-line" x1="${PAD.left}" y1="${PAD.top + PH}" x2="${W - PAD.right}" y2="${PAD.top + PH}"/>
        <line class="sc-axis-line" x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top + PH}"/>
        <g class="sc-areas">${areasSvg}</g>
        <g class="sc-refs">${refLines.join('')}</g>
        <g class="sc-lines">${linesSvg}</g>
        <g class="sc-cross-dots">${refDots.join('')}</g>
        <g class="sc-end-labels">${endLabelsSvg}</g>
        <text class="sc-axis-title" x="${(PAD.left + PW / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle">${xAxisTitle}</text>
        <text class="sc-axis-title" x="14" y="${(PAD.top + PH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 14 ${(PAD.top + PH / 2).toFixed(1)})">${yAxisTitle}</text>
        <g class="sc-hover-layer" data-hover-layer hidden>
          <line class="sc-crosshair" data-crosshair x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top + PH}"/>
          <g data-hover-dots></g>
        </g>
        <rect class="sc-hit-area" data-hit-area x="${PAD.left}" y="${PAD.top}" width="${PW}" height="${PH}" fill="transparent"/>
      </svg>
    `;

    bindHover(sc, W, H, PAD, xFor, yFor);
  }

  function bindHover(sc, W, H, PAD, xFor, yFor) {
    const svg = svgHolder.querySelector('svg');
    const hitArea = svg?.querySelector('[data-hit-area]');
    const hoverLayer = svg?.querySelector('[data-hover-layer]');
    const crosshair = svg?.querySelector('[data-crosshair]');
    const hoverDots = svg?.querySelector('[data-hover-dots]');
    if (!svg || !hitArea || !hoverLayer || !crosshair || !hoverDots || !tooltip) return;

    function hideHover() {
      hoverLayer.setAttribute('hidden', '');
      tooltip.hidden = true;
    }

    function showAtClientX(clientX) {
      const rect = svg.getBoundingClientRect();
      if (!rect.width) return;
      const xSvg = ((clientX - rect.left) / rect.width) * W;

      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < times.length; i += 1) {
        const dist = Math.abs(xFor(times[i]) - xSvg);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }

      const sec = times[bestIdx];
      const cx = xFor(sec);
      crosshair.setAttribute('x1', cx.toFixed(1));
      crosshair.setAttribute('x2', cx.toFixed(1));

      const dotParts = [];
      const rowParts = [];
      SERIES_META.forEach((meta) => {
        if (!visibleSeries.has(meta.key)) return;
        const s = sc[meta.key];
        const rate = s.rates[bestIdx];
        const count = s.counts[bestIdx];
        if (rate === null || rate === undefined) {
          rowParts.push(`
            <div class="sc-tip-row is-dim">
              <span class="sc-tip-swatch ${meta.cls}"></span>
              <span class="sc-tip-name">${meta.label}</span>
              <span class="sc-tip-val">—</span>
            </div>
          `);
          return;
        }
        const cy = yFor(rate);
        dotParts.push(`<circle class="sc-hover-dot ${meta.cls}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.6"/>`);
        const countText = IS_EN ? `${count} solved` : `${count} 成功局`;
        rowParts.push(`
          <div class="sc-tip-row">
            <span class="sc-tip-swatch ${meta.cls}"></span>
            <span class="sc-tip-name">${meta.label}</span>
            <span class="sc-tip-val"><strong>${fmtPct(rate)}</strong> <em>(${countText})</em></span>
          </div>
        `);
      });

      hoverDots.innerHTML = dotParts.join('');
      hoverLayer.removeAttribute('hidden');

      tooltip.innerHTML = `
        <div class="sc-tip-head">${IS_EN ? 'Per-episode time' : '单局耗时'} · <strong>${fmtTimeLong(sec)}</strong></div>
        <div class="sc-tip-rows">${rowParts.join('')}</div>
      `;
      tooltip.hidden = false;

      const holderRect = svgHolder.getBoundingClientRect();
      const pxX = (cx / W) * rect.width;
      const tipW = tooltip.offsetWidth || 225;
      const flipLeft = pxX + tipW + 22 > holderRect.width;
      const leftPx = flipLeft ? Math.max(8, pxX - tipW - 14) : Math.min(holderRect.width - tipW - 8, pxX + 14);
      tooltip.style.left = `${leftPx.toFixed(1)}px`;
      tooltip.style.top = '12px';
    }

    hitArea.addEventListener('pointermove', (e) => showAtClientX(e.clientX));
    hitArea.addEventListener('pointerdown', (e) => showAtClientX(e.clientX));
    hitArea.addEventListener('pointerleave', hideHover);
    svg.addEventListener('pointerleave', hideHover);
  }

  function render() {
    renderSingle();
  }

  scopeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeScope = btn.dataset.dojoScalingScope;
      scopeBtns.forEach((b) => {
        const m = b === btn;
        b.classList.toggle('is-active', m);
        b.setAttribute('aria-pressed', String(m));
      });
      render();
    });
  });

  axisBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeAxis = btn.dataset.dojoScalingAxis;
      axisBtns.forEach((b) => {
        const m = b === btn;
        b.classList.toggle('is-active', m);
        b.setAttribute('aria-pressed', String(m));
      });
      render();
    });
  });

  legendBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.dojoScalingSeries;
      if (key === 'refs') {
        refsVisible = !refsVisible;
        btn.classList.toggle('is-active', refsVisible);
        btn.setAttribute('aria-pressed', String(refsVisible));
        render();
        return;
      }
      if (visibleSeries.has(key)) {
        if (visibleSeries.size <= 1) return;
        visibleSeries.delete(key);
        btn.classList.remove('is-active');
        btn.setAttribute('aria-pressed', 'false');
      } else {
        visibleSeries.add(key);
        btn.classList.add('is-active');
        btn.setAttribute('aria-pressed', 'true');
      }
      render();
    });
  });

  render();
}
