/* =========================================================
   LIBERO-Pro Success Rate vs. Inference Time Curve Chart
   Backed by site/data/libero-pro-curves.json (all 8 suites incl. Long)
   Solid: with task spec · Dashed: w/o task spec
   ========================================================= */

const IS_EN = (document.documentElement.lang || '').toLowerCase().startsWith('en');

const SUITE_META = [
  { key: 'libero_spatial_task', title: 'Spatial · Task' },
  { key: 'libero_object_task',  title: 'Object · Task' },
  { key: 'libero_goal_task',    title: 'Goal · Task' },
  { key: 'libero_10_task',      title: 'Long (10) · Task' },
  { key: 'libero_spatial_swap', title: 'Spatial · Swap' },
  { key: 'libero_object_swap',  title: 'Object · Swap' },
  { key: 'libero_goal_swap',    title: 'Goal · Swap' },
  { key: 'libero_10_swap',      title: 'Long (10) · Swap' },
];

function fmtTimeTick(sec) {
  if (sec === 0) return '0';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = sec / 60;
  if (Math.abs(m - Math.round(m)) < 0.01) return `${Math.round(m)}m`;
  return `${m.toFixed(1)}m`;
}

function fmtMedMin(sec) {
  if (sec === null || sec === undefined) return '—';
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

export async function initInferenceScalingChart() {
  const root = document.querySelector('[data-scaling-panel]');
  if (!root) return;

  const singleStage = root.querySelector('[data-scaling-single-stage]');
  const gridStage = root.querySelector('[data-scaling-grid-stage]');
  const svgHolder = root.querySelector('[data-scaling-svg]');
  const tooltip = root.querySelector('[data-scaling-tooltip]');
  const scopeBtns = Array.from(root.querySelectorAll('[data-scaling-scope]'));
  const axisBtns = Array.from(root.querySelectorAll('[data-scaling-axis]'));
  const legendBtns = Array.from(root.querySelectorAll('[data-scaling-series]'));

  const kpiFinal = root.querySelector('[data-kpi-final]');
  const kpiFinalSub = root.querySelector('[data-kpi-final-sub]');
  const kpiMed = root.querySelector('[data-kpi-median]');
  const kpiMedSub = root.querySelector('[data-kpi-median-sub]');
  const kpi5m = root.querySelector('[data-kpi-5m]');
  const kpi5mSub = root.querySelector('[data-kpi-5m-sub]');
  const kpi10m = root.querySelector('[data-kpi-10m]');
  const kpi10mSub = root.querySelector('[data-kpi-10m-sub]');

  let data;
  try {
    const res = await fetch('data/libero-pro-curves.json?v=20261207j');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch (err) {
    console.error('Failed to load LIBERO-Pro curve data:', err);
    if (svgHolder) {
      svgHolder.innerHTML = `<div class="scaling-error">${IS_EN ? 'Unable to load inference-time curve data.' : '无法加载推理时间曲线数据。'}</div>`;
    }
    return;
  }

  const SERIES_META = [
    { key: 'vla',          label: 'vla',                   cls: 'series-vla',          dashed: false },
    { key: 'novla',        label: 'w/o vla',               cls: 'series-novla',        dashed: false },
    { key: 'vla_nospec',   label: 'vla (w/o task spec)',   cls: 'series-vla-nospec',   dashed: true },
    { key: 'novla_nospec', label: 'w/o vla (w/o task spec)', cls: 'series-novla-nospec', dashed: true },
  ];

  const times = data.times_s;
  let activeScope = 'all';
  let activeAxis = 'log';
  const visibleSeries = new Set(['vla', 'novla', 'vla_nospec', 'novla_nospec']);

  const LOG_MIN = 12;

  function makeScales(xMax, W, H, PAD) {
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

  function buildPath(rates, xMax, xFor, yFor) {
    const pts = [];
    for (let i = 0; i < times.length; i += 1) {
      const r = rates[i];
      if (r === null || r === undefined) continue;
      if (times[i] > xMax) continue;
      if (activeAxis === 'log' && times[i] < LOG_MIN) continue;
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

  function ticksFor(xMax, compact = false) {
    if (activeAxis === 'log') {
      if (xMax >= 7200) {
        return compact ? [12, 60, 180, 600, 1200, 3600, 7200] : [12, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200];
      }
      return compact ? [12, 60, 180, 600, 1800, 3600] : [12, 30, 60, 120, 180, 300, 600, 1200, 1800, 3600];
    }
    if (xMax >= 7200) {
      return compact ? [0, 1200, 2400, 3600, 5400, 7200] : [0, 600, 1200, 1800, 2400, 3600, 4800, 6000, 7200];
    }
    return compact ? [0, 600, 1200, 1800, 2400, 3600] : [0, 300, 600, 900, 1200, 1800, 2400, 3000, 3600];
  }

  function updateKPIs(sc) {
    const v = sc.vla;
    const nv = sc.novla;
    const vn = sc.vla_nospec;
    const nvn = sc.novla_nospec;

    if (kpiFinal) kpiFinal.textContent = `${v.final_pct.toFixed(1)}% / ${nv.final_pct.toFixed(1)}%`;
    if (kpiFinalSub) {
      kpiFinalSub.textContent = IS_EN
        ? `vla vs w/o vla (w/o spec: ${vn.final_pct.toFixed(1)}% / ${nvn.final_pct.toFixed(1)}%)`
        : `vla vs w/o vla (无 spec: ${vn.final_pct.toFixed(1)}% / ${nvn.final_pct.toFixed(1)}%)`;
    }

    if (kpiMed) kpiMed.textContent = `${fmtMedMin(v.median_succ_s)} / ${fmtMedMin(nv.median_succ_s)}`;
    if (kpiMedSub) {
      kpiMedSub.textContent = IS_EN
        ? `vla vs w/o vla median time (p90 ${fmtMedMin(v.p90_succ_s)} / ${fmtMedMin(nv.p90_succ_s)})`
        : `vla vs w/o vla 成功中位耗时 (p90 ${fmtMedMin(v.p90_succ_s)} / ${fmtMedMin(nv.p90_succ_s)})`;
    }

    if (kpi5m) kpi5m.textContent = `${v.milestones['300'].pct.toFixed(1)}% / ${nv.milestones['300'].pct.toFixed(1)}%`;
    if (kpi5mSub) {
      kpi5mSub.textContent = IS_EN
        ? `vla vs w/o vla @ 5 min (w/o spec: ${vn.milestones['300'].pct.toFixed(1)}% / ${nvn.milestones['300'].pct.toFixed(1)}%)`
        : `5 分钟成功率 (无 spec: ${vn.milestones['300'].pct.toFixed(1)}% / ${nvn.milestones['300'].pct.toFixed(1)}%)`;
    }

    if (kpi10m) kpi10m.textContent = `${v.milestones['600'].pct.toFixed(1)}% / ${nv.milestones['600'].pct.toFixed(1)}%`;
    if (kpi10mSub) {
      kpi10mSub.textContent = IS_EN
        ? `vla vs w/o vla @ 10 min (w/o spec: ${vn.milestones['600'].pct.toFixed(1)}% / ${nvn.milestones['600'].pct.toFixed(1)}%)`
        : `10 分钟成功率 (无 spec: ${vn.milestones['600'].pct.toFixed(1)}% / ${nvn.milestones['600'].pct.toFixed(1)}%)`;
    }
  }

  function renderGrid() {
    if (!gridStage) return;
    updateKPIs(data.scopes.all);
    const W = 310;
    const H = 176;
    const PAD = { top: 14, right: 16, bottom: 26, left: 34 };

    gridStage.innerHTML = SUITE_META.map((item) => {
      const sc = data.suites[item.key];
      const xMax = sc.x_max_s;
      const { PW, PH, xFor, yFor } = makeScales(xMax, W, H, PAD);
      const xTicks = ticksFor(xMax, true);
      const yTicks = [0, 50, 100];

      const gridY = yTicks.map((y) => {
        const py = yFor(y).toFixed(1);
        return `
          <line class="sc-grid-h" x1="${PAD.left}" y1="${py}" x2="${W - PAD.right}" y2="${py}"/>
          <text class="sc-mini-label" x="${PAD.left - 6}" y="${(Number(py) + 3).toFixed(1)}" text-anchor="end">${y}%</text>
        `;
      }).join('');

      const gridX = xTicks.map((sec) => {
        const px = xFor(sec).toFixed(1);
        return `
          <line class="sc-grid-v" x1="${px}" y1="${PAD.top}" x2="${px}" y2="${PAD.top + PH}"/>
          <text class="sc-mini-label" x="${px}" y="${H - 8}" text-anchor="middle">${fmtTimeTick(sec)}</text>
        `;
      }).join('');

      const lines = SERIES_META.filter((m) => visibleSeries.has(m.key)).map((m) => {
        const s = sc[m.key];
        const built = buildPath(s.rates, xMax, xFor, yFor);
        if (!built.d) return '';
        const last = built.pts[built.pts.length - 1];
        return `
          <path class="sc-line is-mini ${m.cls}${m.dashed ? ' is-dashed' : ''}" d="${built.d}"/>
          <circle class="sc-end-dot ${m.cls}" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="${m.dashed ? 2.6 : 3.2}"/>
        `;
      }).join('');

      return `
        <div class="scaling-mini-card">
          <div class="scaling-mini-head">
            <span class="scaling-mini-title">${item.title}</span>
            <span class="scaling-mini-stats">
              <em class="is-vla">vla ${Math.round(sc.vla.final_pct)}%</em>
              <em class="is-novla">w/o ${Math.round(sc.novla.final_pct)}%</em>
            </span>
          </div>
          <svg class="scaling-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${item.title}">
            <g class="sc-grid">${gridY}${gridX}</g>
            <line class="sc-axis-line" x1="${PAD.left}" y1="${PAD.top + PH}" x2="${W - PAD.right}" y2="${PAD.top + PH}"/>
            <line class="sc-axis-line" x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top + PH}"/>
            ${lines}
          </svg>
        </div>
      `;
    }).join('');
  }

  function renderSingle() {
    const sc = data.scopes[activeScope];
    if (!sc || !svgHolder) return;
    updateKPIs(sc);

    const W = 820;
    const H = 296;
    const PAD = { top: 20, right: 64, bottom: 42, left: 50 };
    const xMax = sc.x_max_s;
    const { PW, PH, xFor, yFor } = makeScales(xMax, W, H, PAD);
    const xTicks = ticksFor(xMax, false);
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
      const built = buildPath(s.rates, xMax, xFor, yFor);
      return { meta, s, built };
    });

    const areasSvg = renderedSeries
      .filter((item) => !item.meta.dashed && visibleSeries.has(item.meta.key) && item.built.areaD)
      .map((item) => `<path class="sc-area ${item.meta.cls}" d="${item.built.areaD}"/>`)
      .join('');

    const linesSvg = renderedSeries
      .filter((item) => visibleSeries.has(item.meta.key) && item.built.d)
      .map((item) => {
        const last = item.built.pts[item.built.pts.length - 1];
        return `
          <path class="sc-line ${item.meta.cls}${item.meta.dashed ? ' is-dashed' : ''}" d="${item.built.d}"/>
          <circle class="sc-end-dot ${item.meta.cls}" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="${item.meta.dashed ? 3.5 : 4.4}"/>
        `;
      }).join('');

    // Group endpoint labels by x-proximity so they never collide
    const endLabels = renderedSeries
      .filter((item) => visibleSeries.has(item.meta.key) && item.built.pts.length)
      .map((item) => {
        const last = item.built.pts[item.built.pts.length - 1];
        return {
          cls: item.meta.cls,
          dashed: item.meta.dashed,
          x: last[0],
          y: last[1],
          text: `${item.s.final_pct.toFixed(1)}%`,
        };
      });

    // Separate vertically any labels within 45px horizontally
    endLabels.sort((a, b) => a.y - b.y);
    for (let i = 1; i < endLabels.length; i += 1) {
      for (let j = 0; j < i; j += 1) {
        if (Math.abs(endLabels[i].x - endLabels[j].x) < 46 && Math.abs(endLabels[i].y - endLabels[j].y) < 14) {
          endLabels[i].y = Math.min(PAD.top + PH - 4, endLabels[j].y + 14);
        }
      }
    }

    const endLabelsSvg = endLabels
      .map((l) => {
        // If a solid curve ends before the right edge (e.g. vla at 60m or 20m while novla continues),
        // place its label cleanly above the endpoint dot so it never crosses the continuing curve.
        const endsEarly = !l.dashed && l.x < PAD.left + PW - 18;
        if (endsEarly) {
          return `<text class="sc-end-label ${l.cls}" x="${l.x.toFixed(1)}" y="${Math.max(PAD.top + 8, l.y - 9).toFixed(1)}" text-anchor="middle">${l.text}</text>`;
        }
        return `<text class="sc-end-label ${l.cls}${l.dashed ? ' is-base' : ''}" x="${(l.x + 8).toFixed(1)}" y="${(l.y + 3.5).toFixed(1)}">${l.text}</text>`;
      })
      .join('');

    const xAxisTitle = IS_EN
      ? `Inference Wall Time (${activeAxis === 'log' ? 'Log Scale' : 'Linear Scale'})`
      : `单局推理时间（${activeAxis === 'log' ? '对数坐标' : '线性坐标'}）`;
    const yAxisTitle = IS_EN ? 'Cumulative Success Rate (%)' : '累计成功率 (%)';

    svgHolder.innerHTML = `
      <svg class="scaling-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${IS_EN ? 'Success rate versus inference time curve for LIBERO-Pro' : 'LIBERO-Pro 成功率与推理时间关系曲线'}">
        <defs>
          <linearGradient id="scGradVla" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--indigo)" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="var(--indigo)" stop-opacity="0.01"/>
          </linearGradient>
          <linearGradient id="scGradNovla" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--teal)" stop-opacity="0.18"/>
            <stop offset="100%" stop-color="var(--teal)" stop-opacity="0.01"/>
          </linearGradient>
        </defs>
        <g class="sc-grid">${gridY}${gridX}</g>
        <line class="sc-axis-line" x1="${PAD.left}" y1="${PAD.top + PH}" x2="${W - PAD.right}" y2="${PAD.top + PH}"/>
        <line class="sc-axis-line" x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top + PH}"/>
        <g class="sc-areas">${areasSvg}</g>
        <g class="sc-lines">${linesSvg}</g>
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

    bindHover(sc, xMax, W, H, PAD, xFor, yFor);
  }

  function bindHover(sc, xMax, W, H, PAD, xFor, yFor) {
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
        if (times[i] > xMax) continue;
        if (activeAxis === 'log' && times[i] < LOG_MIN) continue;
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
              <span class="sc-tip-swatch ${meta.cls}${meta.dashed ? ' is-dashed' : ''}"></span>
              <span class="sc-tip-name">${meta.label}</span>
              <span class="sc-tip-val">—</span>
            </div>
          `);
          return;
        }
        const cy = yFor(rate);
        dotParts.push(`<circle class="sc-hover-dot ${meta.cls}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${meta.dashed ? 4.2 : 4.8}"/>`);
        rowParts.push(`
          <div class="sc-tip-row">
            <span class="sc-tip-swatch ${meta.cls}${meta.dashed ? ' is-dashed' : ''}"></span>
            <span class="sc-tip-name">${meta.label}</span>
            <span class="sc-tip-val"><strong>${fmtPct(rate)}</strong> <em>(${count}/${s.n})</em></span>
          </div>
        `);
      });

      hoverDots.innerHTML = dotParts.join('');
      hoverLayer.removeAttribute('hidden');

      tooltip.innerHTML = `
        <div class="sc-tip-head">${IS_EN ? 'Inference Time' : '推理时间'} · <strong>${fmtTimeLong(sec)}</strong></div>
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
    if (activeScope === 'grid') {
      if (singleStage) singleStage.hidden = true;
      if (gridStage) gridStage.hidden = false;
      renderGrid();
    } else {
      if (gridStage) gridStage.hidden = true;
      if (singleStage) singleStage.hidden = false;
      renderSingle();
    }
  }

  scopeBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeScope = btn.dataset.scalingScope;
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
      activeAxis = btn.dataset.scalingAxis;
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
      const key = btn.dataset.scalingSeries;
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
