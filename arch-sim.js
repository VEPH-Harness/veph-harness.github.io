const SIM_ICONS = {
  play: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M4.2 3.1a1 1 0 0 1 1.5-.86l7.5 4.9a1 1 0 0 1 0 1.72l-7.5 4.9A1 1 0 0 1 4.2 12.9V3.1Z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.8" width="3.2" height="10.4" rx="1.2"/><rect x="9.3" y="2.8" width="3.2" height="10.4" rx="1.2"/></svg>',
};

/* =========================================================
   3D Math, Perspective Camera & 4-DOF Tabletop Robot IK
   ========================================================= */
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
const ease = (t) => {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
};

const vec3 = (x, y, z) => ({ x, y, z });
const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const norm3 = (v) => {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
};

function quadBezier3(p0, p1, p2, t) {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    z: u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
  };
}

// World coordinates (meters): +X right, +Y depth away from camera, +Z up
const BASE = vec3(-0.30, 0.04, 0.0);
const SHOULDER = vec3(-0.30, 0.04, 0.145);
const L1 = 0.34;
const L2 = 0.32;
const WRIST_DROP = 0.088;

const PICK = vec3(-0.07, 0.02, 0.036);
const PLACE = vec3(0.28, 0.02, 0.036);
const HOME_EEF = vec3(-0.08, 0.02, 0.25);
const OBS_X = 0.105;
const OBS_Y = 0.02;

const KEY_LIGHT = norm3(vec3(-0.45, -0.55, 0.85));

function solve3DIK(eefTarget) {
  // Wrist sits vertically above EEF tip
  const wTarget = vec3(eefTarget.x, eefTarget.y, eefTarget.z + WRIST_DROP);
  const dx = wTarget.x - SHOULDER.x;
  const dy = wTarget.y - SHOULDER.y;
  const dz = wTarget.z - SHOULDER.z;

  const q0 = Math.atan2(dy, dx);
  const rRaw = Math.hypot(dx, dy);
  const dRaw = Math.hypot(rRaw, dz);
  const d = clamp(dRaw, Math.abs(L1 - L2) + 0.02, L1 + L2 - 0.008);
  const scale = dRaw > 1e-5 ? d / dRaw : 1;
  const r = rRaw * scale;
  const z = dz * scale;

  const baseElev = Math.atan2(z, r);
  const cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const alpha = Math.acos(cosA);
  const q1 = baseElev + alpha; // Elbow-up

  const er = L1 * Math.cos(q1);
  const ez = L1 * Math.sin(q1);
  const elbow = vec3(
    SHOULDER.x + Math.cos(q0) * er,
    SHOULDER.y + Math.sin(q0) * er,
    SHOULDER.z + ez,
  );
  const wrist = vec3(
    SHOULDER.x + Math.cos(q0) * r,
    SHOULDER.y + Math.sin(q0) * r,
    SHOULDER.z + z,
  );
  const q2 = Math.atan2(z - ez, r - er) - q1;
  const eef = vec3(wrist.x, wrist.y, wrist.z - WRIST_DROP);

  return {
    shoulder: SHOULDER,
    elbow,
    wrist,
    eef,
    q0Deg: Math.round((q0 * 180) / Math.PI),
    q1Deg: Math.round((q1 * 180) / Math.PI),
    q2Deg: Math.round((q2 * 180) / Math.PI),
  };
}

function makeCamera(yaw, pitch, dist, target, width, height) {
  const cosP = Math.cos(pitch);
  const pos = vec3(
    target.x + dist * Math.sin(yaw) * cosP,
    target.y - dist * Math.cos(yaw) * cosP,
    target.z + dist * Math.sin(pitch),
  );
  const forward = norm3(sub3(target, pos));
  const worldUp = vec3(0, 0, 1);
  const right = norm3(cross3(forward, worldUp));
  const up = cross3(right, forward);
  const focal = Math.min(width, height) * 1.62;

  return {
    pos,
    forward,
    right,
    up,
    project(p) {
      const rel = sub3(p, pos);
      const depth = dot3(rel, forward);
      const safeD = Math.max(0.12, depth);
      const scale = focal / safeD;
      return {
        sx: width * 0.5 + dot3(rel, right) * scale,
        sy: height * 0.54 - dot3(rel, up) * scale,
        depth,
        scale,
      };
    },
  };
}

/* =========================================================
   3D Studio Drawing Primitives (Phong Cylinders, Shadows, Prisms)
   ========================================================= */
function drawPoly(ctx, pts, fill, stroke, lineWidth = 1) {
  if (pts.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function drawGroundEllipse(ctx, cam, center, rx, ry, fill, stroke, lineWidth = 1, dash = []) {
  const segs = 28;
  ctx.beginPath();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const p = cam.project(vec3(center.x + Math.cos(a) * rx, center.y + Math.sin(a) * ry, center.z));
    if (i === 0) ctx.moveTo(p.sx, p.sy);
    else ctx.lineTo(p.sx, p.sy);
  }
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.save();
    ctx.setLineDash(dash);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
    ctx.restore();
  }
}

function drawShadedCapsule(ctx, pA, pB, rA, rB, palette, alpha = 1) {
  const dx = pB.sx - pA.sx;
  const dy = pB.sy - pA.sy;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  ctx.save();
  ctx.globalAlpha = alpha;

  const grad = ctx.createLinearGradient(
    pA.sx + nx * rA, pA.sy + ny * rA,
    pA.sx - nx * rA, pA.sy - ny * rA,
  );
  grad.addColorStop(0, palette.hi);
  grad.addColorStop(0.28, palette.spec);
  grad.addColorStop(0.62, palette.mid);
  grad.addColorStop(1, palette.dark);

  // Tapered capsule body
  ctx.beginPath();
  ctx.moveTo(pA.sx + nx * rA, pA.sy + ny * rA);
  ctx.lineTo(pB.sx + nx * rB, pB.sy + ny * rB);
  ctx.arc(pB.sx, pB.sy, rB, Math.atan2(ny, nx), Math.atan2(-ny, -nx), true);
  ctx.lineTo(pA.sx - nx * rA, pA.sy - ny * rA);
  ctx.arc(pA.sx, pA.sy, rA, Math.atan2(-ny, -nx), Math.atan2(ny, nx), true);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = palette.rim;
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

function drawJointSphere(ctx, pt, r, ledColor, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const grad = ctx.createRadialGradient(pt.sx - r * 0.32, pt.sy - r * 0.35, r * 0.12, pt.sx, pt.sy, r);
  grad.addColorStop(0, '#64748b');
  grad.addColorStop(0.45, '#1e293b');
  grad.addColorStop(1, '#090e1a');
  ctx.beginPath();
  ctx.arc(pt.sx, pt.sy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  // Glowing LED collar accent
  ctx.beginPath();
  ctx.arc(pt.sx, pt.sy, r * 0.68, 0, Math.PI * 2);
  ctx.strokeStyle = ledColor;
  ctx.lineWidth = Math.max(1.4, r * 0.15);
  ctx.stroke();

  // Crisp specular glint
  ctx.beginPath();
  ctx.arc(pt.sx - r * 0.28, pt.sy - r * 0.3, r * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.62)';
  ctx.fill();
  ctx.restore();
}

function draw3DBox(ctx, cam, cx, cy, z0, w, d, h, colorBase, edgeColor, alpha = 0.85) {
  const hx = w * 0.5;
  const hy = d * 0.5;
  const verts = [
    vec3(cx - hx, cy - hy, z0),
    vec3(cx + hx, cy - hy, z0),
    vec3(cx + hx, cy + hy, z0),
    vec3(cx - hx, cy + hy, z0),
    vec3(cx - hx, cy - hy, z0 + h),
    vec3(cx + hx, cy - hy, z0 + h),
    vec3(cx + hx, cy + hy, z0 + h),
    vec3(cx - hx, cy + hy, z0 + h),
  ];
  const proj = verts.map((v) => cam.project(v));
  const faces = [
    { idx: [4, 5, 6, 7], n: vec3(0, 0, 1), shade: 1.18 },
    { idx: [0, 1, 5, 4], n: vec3(0, -1, 0), shade: 0.94 },
    { idx: [1, 2, 6, 5], n: vec3(1, 0, 0), shade: 0.78 },
    { idx: [2, 3, 7, 6], n: vec3(0, 1, 0), shade: 0.72 },
    { idx: [3, 0, 4, 7], n: vec3(-1, 0, 0), shade: 0.96 },
  ];

  // Sort visible faces back-to-front
  const sorted = faces
    .map((f) => {
      const center = f.idx.reduce((acc, i) => ({
        x: acc.x + verts[i].x / 4,
        y: acc.y + verts[i].y / 4,
        z: acc.z + verts[i].z / 4,
      }), vec3(0, 0, 0));
      const viewDir = sub3(cam.pos, center);
      const facing = dot3(f.n, viewDir);
      const depth = f.idx.reduce((s, i) => s + proj[i].depth, 0) / 4;
      const light = clamp(0.45 + 0.55 * Math.max(0, dot3(f.n, KEY_LIGHT)), 0.4, 1.15) * f.shade;
      return { ...f, facing, depth, light };
    })
    .filter((f) => f.facing > -0.02)
    .sort((a, b) => b.depth - a.depth);

  ctx.save();
  for (const f of sorted) {
    const r = Math.min(255, Math.round(colorBase[0] * f.light));
    const g = Math.min(255, Math.round(colorBase[1] * f.light));
    const b = Math.min(255, Math.round(colorBase[2] * f.light));
    drawPoly(ctx, f.idx.map((i) => proj[i]), `rgba(${r},${g},${b},${alpha})`, edgeColor, 1.15);
  }
  ctx.restore();
}

function draw3DMug(ctx, cam, center, radius = 0.032, height = 0.072) {
  const bot = vec3(center.x, center.y, center.z - height * 0.5);
  const top = vec3(center.x, center.y, center.z + height * 0.5);
  const pBot = cam.project(bot);
  const pTop = cam.project(top);
  const rPx = radius * pTop.scale;

  // Handle (curved 3D loop on +X side)
  const hTop = cam.project(vec3(center.x + radius * 0.9, center.y, top.z - 0.014));
  const hMid = cam.project(vec3(center.x + radius * 1.95, center.y, center.z));
  const hBot = cam.project(vec3(center.x + radius * 0.9, center.y, bot.z + 0.014));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(hTop.sx, hTop.sy);
  ctx.quadraticCurveTo(hMid.sx, hMid.sy, hBot.sx, hBot.sy);
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = Math.max(2.6, rPx * 0.24);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // Cylinder body shaded with ceramic gradient
  const grad = ctx.createLinearGradient(pTop.sx - rPx, pTop.sy, pTop.sx + rPx, pTop.sy);
  grad.addColorStop(0, '#b45309');
  grad.addColorStop(0.28, '#fbbf24');
  grad.addColorStop(0.52, '#fef3c7');
  grad.addColorStop(0.8, '#d97706');
  grad.addColorStop(1, '#78350f');

  const ellipseRatio = clamp(Math.abs((pBot.sy - pTop.sy) / (height * pTop.scale)) * 0.42 + 0.28, 0.24, 0.55);
  const ry = rPx * ellipseRatio;

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(pBot.sx, pBot.sy, rPx, ry, 0, 0, Math.PI);
  ctx.lineTo(pTop.sx - rPx, pTop.sy);
  ctx.ellipse(pTop.sx, pTop.sy, rPx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(254, 243, 199, 0.45)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Top rim & dark inner cavity
  ctx.beginPath();
  ctx.ellipse(pTop.sx, pTop.sy, rPx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fde68a';
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(pTop.sx, pTop.sy, rPx * 0.78, ry * 0.74, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#3b2416';
  ctx.fill();
  ctx.restore();
}

function draw3DPath(ctx, cam, points, color, width = 2.4, dash = [], beadT = -1) {
  if (points.length < 2) return;
  const proj = points.map((p) => cam.project(p));
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(proj[0].sx, proj[0].sy);
  for (let i = 1; i < proj.length; i++) ctx.lineTo(proj[i].sx, proj[i].sy);
  ctx.setLineDash(dash);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.stroke();
  ctx.restore();

  if (beadT >= 0) {
    const idxF = clamp(beadT, 0, 1) * (proj.length - 1);
    const i0 = Math.floor(idxF);
    const i1 = Math.min(proj.length - 1, i0 + 1);
    const f = idxF - i0;
    const bx = lerp(proj[i0].sx, proj[i1].sx, f);
    const by = lerp(proj[i0].sy, proj[i1].sy, f);
    ctx.save();
    ctx.beginPath();
    ctx.arc(bx, by, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.restore();
  }
}

function draw3DArm(ctx, cam, ik, jawGap, { ledColor = '#38bdf8', ghost = false, ghostColor = '#34d399' } = {}) {
  const pBase = cam.project(BASE);
  const pShoulder = cam.project(ik.shoulder);
  const pElbow = cam.project(ik.elbow);
  const pWrist = cam.project(ik.wrist);
  const pEef = cam.project(ik.eef);

  const linkPalette = ghost
    ? { hi: ghostColor, spec: '#ffffff', mid: ghostColor, dark: ghostColor, rim: ghostColor }
    : { hi: '#ffffff', spec: '#f8fafc', mid: '#cbd5e1', dark: '#64748b', rim: 'rgba(255,255,255,0.45)' };
  const alpha = ghost ? 0.34 : 1;

  if (!ghost) {
    // Base pedestal cylinder
    const pedPalette = { hi: '#64748b', spec: '#94a3b8', mid: '#334155', dark: '#0f172a', rim: 'rgba(148,186,255,0.28)' };
    drawShadedCapsule(ctx, pBase, pShoulder, 0.042 * pBase.scale, 0.032 * pShoulder.scale, pedPalette, 1);
  }

  // Sort upper & lower arm segments by camera depth
  const segs = [
    {
      depth: (pShoulder.depth + pElbow.depth) * 0.5,
      draw: () => drawShadedCapsule(ctx, pShoulder, pElbow, 0.025 * pShoulder.scale, 0.021 * pElbow.scale, linkPalette, alpha),
    },
    {
      depth: (pElbow.depth + pWrist.depth) * 0.5,
      draw: () => drawShadedCapsule(ctx, pElbow, pWrist, 0.02 * pElbow.scale, 0.016 * pWrist.scale, linkPalette, alpha),
    },
    {
      depth: (pWrist.depth + pEef.depth) * 0.5 - 0.01,
      draw: () => {
        const wPal = ghost
          ? linkPalette
          : { hi: '#475569', spec: '#64748b', mid: '#1e293b', dark: '#090e1a', rim: 'rgba(148,186,255,0.35)' };
        const pMid = cam.project(vec3(ik.wrist.x, ik.wrist.y, ik.wrist.z - WRIST_DROP * 0.52));
        drawShadedCapsule(ctx, pWrist, pMid, 0.016 * pWrist.scale, 0.018 * pMid.scale, wPal, alpha);

        // Parallel gripper bar & dual fingers
        const halfW = clamp(jawGap, 0.012, 0.044);
        const fingerTopZ = ik.wrist.z - WRIST_DROP * 0.55;
        const fingerBotZ = ik.eef.z - 0.012;
        const pBarL = cam.project(vec3(ik.wrist.x - halfW - 0.008, ik.wrist.y, fingerTopZ));
        const pBarR = cam.project(vec3(ik.wrist.x + halfW + 0.008, ik.wrist.y, fingerTopZ));
        const pTipL = cam.project(vec3(ik.wrist.x - halfW, ik.wrist.y, fingerBotZ));
        const pTipR = cam.project(vec3(ik.wrist.x + halfW, ik.wrist.y, fingerBotZ));
        const pTopL = cam.project(vec3(ik.wrist.x - halfW, ik.wrist.y, fingerTopZ));
        const pTopR = cam.project(vec3(ik.wrist.x + halfW, ik.wrist.y, fingerTopZ));

        drawShadedCapsule(ctx, pBarL, pBarR, 0.009 * pMid.scale, 0.009 * pMid.scale, wPal, alpha);
        drawShadedCapsule(ctx, pTopL, pTipL, 0.0065 * pMid.scale, 0.0055 * pTipL.scale, linkPalette, alpha);
        drawShadedCapsule(ctx, pTopR, pTipR, 0.0065 * pMid.scale, 0.0055 * pTipR.scale, linkPalette, alpha);
      },
    },
  ];

  segs.sort((a, b) => b.depth - a.depth);
  segs.forEach((s) => s.draw());

  if (!ghost) {
    drawJointSphere(ctx, pShoulder, 0.027 * pShoulder.scale, ledColor, 1);
    drawJointSphere(ctx, pElbow, 0.024 * pElbow.scale, ledColor, 1);
    drawJointSphere(ctx, pWrist, 0.018 * pWrist.scale, ledColor, 1);
  }
}

function drawCalloutPill(ctx, cam, worldPos, text, style = 'pass') {
  const p = cam.project(worldPos);
  ctx.save();
  ctx.font = '650 11.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif';
  const tw = ctx.measureText(text).width;
  const padX = 11;
  const boxW = tw + padX * 2;
  const boxH = 24;
  const x = clamp(p.sx - boxW * 0.5, 10, ctx.canvas.clientWidth - boxW - 10);
  const y = clamp(p.sy - boxH * 0.5, 34, ctx.canvas.clientHeight - boxH - 36);

  const colors = style === 'block'
    ? { bg: 'rgba(153, 27, 27, 0.84)', border: '#ff6961', fg: '#fee2e2' }
    : style === 'blue'
      ? { bg: 'rgba(15, 45, 98, 0.86)', border: '#60a5fa', fg: '#dbeafe' }
      : { bg: 'rgba(6, 78, 59, 0.86)', border: '#34d399', fg: '#d1fae5' };

  ctx.beginPath();
  ctx.roundRect(x, y, boxW, boxH, 12);
  ctx.fillStyle = colors.bg;
  ctx.fill();
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = colors.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + boxW * 0.5, y + boxH * 0.5 + 0.5);
  ctx.restore();
}

/* =========================================================
   Main Interactive Architecture Workbench Controller
   ========================================================= */
export function initArchitectureWorkbench({ setText, setRangePct, reducedMotion }) {
  const section = document.querySelector('[data-arch-workbench]');
  if (!section) return;

  const tabsWrap = section.querySelector('[data-arch-tabs]');
  const thumb = section.querySelector('[data-arch-thumb]');
  const modeButtons = Array.from(section.querySelectorAll('[data-arch-mode-btn]'));
  const nodeButtons = Array.from(section.querySelectorAll('[data-arch-node]'));
  const modeBadge = section.querySelector('[data-arch-mode-badge]');
  const inspector = section.querySelector('[data-arch-inspector]');

  const elBadge = section.querySelector('[data-inspector-badge]');
  const elTitle = section.querySelector('[data-inspector-title]');
  const elSummary = section.querySelector('[data-inspector-summary]');
  const elSteps = section.querySelector('[data-inspector-steps]');
  const elVerify = section.querySelector('[data-contract-verify]');
  const elOut = section.querySelector('[data-contract-out]');
  const elLink = section.querySelector('[data-inspector-link]');
  const elLinkText = section.querySelector('[data-inspector-link-text]');

  const elSyncPill = section.querySelector('[data-inspector-sync]');
  const elSyncLabel = section.querySelector('[data-sync-label]');
  const elSimEyebrow = section.querySelector('[data-sim-eyebrow]');
  const elSimVariants = section.querySelector('[data-sim-variants]');
  const elViewport = section.querySelector('[data-sim-viewport]');
  const canvas = section.querySelector('[data-sim-stage]');
  const elResetCam = section.querySelector('[data-sim-reset-cam]');
  const elSimHud = section.querySelector('[data-sim-hud-badge]');
  const elSimPlay = section.querySelector('[data-sim-play]');
  const elSimPlayIcon = elSimPlay?.querySelector('.sim-play-icon');
  const elSimRange = section.querySelector('[data-sim-range]');
  const elSimPhase = section.querySelector('[data-sim-phase]');
  const elTelEef = section.querySelector('[data-tel-eef]');
  const elTelQ = section.querySelector('[data-tel-q]');
  const elTelReceipt = section.querySelector('[data-tel-receipt]');
  const elTelWrap = section.querySelector('[data-tel-receipt-wrap]');

  if (!canvas || !(canvas instanceof HTMLCanvasElement)) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const IS_EN = (document.documentElement.lang || '').toLowerCase().startsWith('en');

  const NODE_NAMES = IS_EN ? {
    brain: 'Planner',
    coder: 'Coder · System 2',
    vla: 'VLA · System 1',
    mixer: 'Mixer Gate',
    harness: 'Harness Base',
    rsi: 'RSI Loop',
  } : {
    brain: '大脑层 Planner',
    coder: 'Coder · System 2',
    vla: 'VLA · System 1',
    mixer: 'Mixer 门控',
    harness: 'Harness 底座',
    rsi: 'RSI 自演进',
  };

  const SCENARIOS = IS_EN ? {
    mixer: {
      modeBadge: 'Gated Handoff',
      eyebrow: 'Tabletop Obstacle Transfer',
      variants: ['Gated Cut', 'Slip Blocked'],
      hud: ['16-step VLA chunk → verified at tick 4 → MoveTo takes over', 'Missing lift evidence (handoff_ready=false) → transfer blocked'],
      badge: 'VLA-Coder Mixer',
      title: 'Tick-Level Evidence Gate & Truncation',
      summary: 'Checks lift and gripper closure on every tick; discards uncommitted VLA steps on confirmation and hands off to MoveTo.',
      steps: [
        { text: 'Dispatch segmented code cell', node: 'brain', phase: '01 · Dispatch', at: 8 },
        { text: 'VLA closes contact, samples lift', node: 'vla', phase: '02 · Contact', at: 34 },
        { text: 'Truncate tail <code>discarded:12</code>', node: 'mixer', phase: '03 · Handoff', at: 55 },
        { text: 'Preserve grip, MoveTo clears obstacle', node: 'coder', phase: '04 · Transfer', at: 82 },
      ],
      verify: 'Eliminates blind transfers and VLA tail overshoot',
      output: 'Verified gripper command, handoff snapshot, and full trace',
      href: 'benchmarks-en.html?bench=robodojo&item=rd-mugs-ablation',
      linkText: 'Hang Mugs Ablation',
    },
    handoff: {
      modeBadge: 'Subgoal Handoff',
      eyebrow: 'High-Obstacle Clearance Preview',
      variants: ['Clearance Propagated', 'Local Grasp Only'],
      hud: ['Zero-motion preview rejects A1 → locks collision-free grasp & waypoint B1', 'Missing downstream clearance → collision guard halts & replans'],
      badge: 'Subgoal Handoff',
      title: 'Downstream Clearance & Zero-Motion Preview',
      summary: 'Previews full-chain reachability with zero physical motion and propagates downstream insertion clearance into the grasp subgoal.',
      steps: [
        { text: 'Preview selects B1 & forwards constraint', node: 'coder', phase: '01 · Preview', at: 14 },
        { text: 'VLA executes compliant grasp', node: 'vla', phase: '02 · Grasp', at: 40 },
        { text: 'Verify carry offset & B1 clearance', node: 'mixer', phase: '03 · Verify', at: 62 },
        { text: 'Follow previewed waypoint with min Δq', node: 'coder', phase: '04 · Place', at: 86 },
      ],
      verify: 'Eliminates dead-end grasps before touching the scene',
      output: 'Clearance-feasible grasp constraint, waypoint chain, and receipts',
      href: 'benchmarks-en.html?bench=robodojo&item=rd-plug-handoff',
      linkText: 'Plug Handoff Ablation',
    },
    rsi: {
      modeBadge: 'RSI Distillation',
      eyebrow: 'Distilled Corridor & Perturbation Fallback',
      variants: ['Direct VLA (0 Plans)', 'Inject Perturbation'],
      hud: ['0 Coder calls · VLA completes along distilled corridor', 'Obstacle shift detected → escalates to Coder bypass'],
      badge: 'RSI Distillation',
      title: 'Verified Distillation & Perturbation Fallback',
      summary: 'Distills physically verified Coder trajectories into VLA for low-latency execution while escalating to Coder under perturbations.',
      steps: [
        { text: 'Archive verified obstacle-clearing traces', node: 'harness', phase: '01 · Archive', at: 12 },
        { text: 'Distill verified corridors into VLA', node: 'rsi', phase: '02 · Distill', at: 32 },
        { text: 'Direct VLA rollout (Coder fallback on shift)', node: 'vla', phase: '03 · Execute', at: 64 },
        { text: 'Promote recovery traces into experience tree', node: 'brain', phase: '04 · Evolve', at: 90 },
      ],
      verify: 'Combines System 1 latency with System 2 recovery ceiling',
      output: 'Stronger direct VLA policies, Coder fallback, and planner traces',
      href: '#mechanisms-evolve',
      linkText: 'View Evolution',
    },
  } : {
    mixer: {
      modeBadge: '步级门控交接',
      eyebrow: '桌面越障搬运',
      variants: ['有门控截断', '抓空拦截'],
      hud: ['VLA 预测 16 步 → 第 4 步达标截断 → MoveTo 接管', '无抬升证据 (handoff_ready=false) → 零搬运动作拦截'],
      badge: 'VLA-Coder Mixer',
      title: '步级证据门控与动作截断',
      summary: '逐帧核对目标抬升与夹爪闭合；达标当步截断 VLA 剩余动作块，由 MoveTo 保持夹持力接管越障。',
      steps: [
        { text: '下发同单元分段执行代码', node: 'brain', phase: '01 · 代码下发', at: 8 },
        { text: 'VLA 接触闭合，逐帧采样抬升', node: 'vla', phase: '02 · 接触采样', at: 34 },
        { text: '达标截断余量动作 <code>discarded:12</code>', node: 'mixer', phase: '03 · 截断交接', at: 55 },
        { text: '继承夹爪开度，MoveTo 越障落位', node: 'coder', phase: '04 · 继承搬运', at: 82 },
      ],
      verify: '消除未抓稳强行搬运与尾段动作过冲',
      output: '已确认夹爪命令、交接节点快照与完整执行轨迹',
      href: 'benchmarks.html?bench=robodojo&item=rd-mugs-ablation',
      linkText: '挂杯消融录像',
    },
    handoff: {
      modeBadge: '后继净空前传',
      eyebrow: '高障净空预检',
      variants: ['前传净空约束', '仅顾局部抓取'],
      hud: ['0 物理动作淘汰碰撞链 A1 → 锁定可交接抓姿与航点 B1', '缺少后继净空约束 → 搬运段触发防碰撞急停重算'],
      badge: 'Subgoal Handoff',
      title: '后继净空前传与零动作预演',
      summary: '执行前零动作预演整链可达性，将后继插孔或越障净空前置写入当前抓姿约束。',
      steps: [
        { text: '零动作预演筛选 B1 并前传约束', node: 'coder', phase: '01 · 预演前传', at: 14 },
        { text: 'VLA 按可交接姿态完成闭合抓取', node: 'vla', phase: '02 · 合规抓取', at: 40 },
        { text: '复核持物偏移与 B1 走廊净空', node: 'mixer', phase: '03 · 净空复核', at: 62 },
        { text: '沿预演航点小关节变化越障落位', node: 'coder', phase: '04 · 航点落位', at: 86 },
      ],
      verify: '零物理试错提前排除后继净空冲突',
      output: '满足后继净空的抓姿约束、预演航点链与实测回执',
      href: 'benchmarks.html?bench=robodojo&item=rd-plug-handoff',
      linkText: '插头净空录像',
    },
    rsi: {
      modeBadge: '蒸馏直执与兜底',
      eyebrow: '走廊直执与扰动恢复',
      variants: ['蒸馏直执 (0 规划)', '注入桌面扰动'],
      hud: ['Coder 调用 0 次 · VLA 沿已验证走廊自主完成', '检测障碍突变 → 即时切回 Coder 重算绕行航点'],
      badge: 'RSI Distillation',
      title: '验证轨迹蒸馏与扰动兜底',
      summary: '用物理验证通过的 Coder 规划轨迹蒸馏 VLA，常规子任务直执提速，遇扰动自动切回 Coder 重算。',
      steps: [
        { text: '留存带实测回执的成功越障轨迹', node: 'harness', phase: '01 · 证据归档', at: 12 },
        { text: '监督蒸馏空间走廊至 VLA 策略', node: 'rsi', phase: '02 · 轨迹蒸馏', at: 32 },
        { text: 'VLA 免规划直执（扰动切回 Coder）', node: 'vla', phase: '03 · 直执/兜底', at: 64 },
        { text: '新恢复样本写入经验树持续演化', node: 'brain', phase: '04 · 经验晋升', at: 90 },
      ],
      verify: '兼顾 System 1 低延迟执行与 System 2 强恢复上限',
      output: '更强的 VLA 自主规划、Coder 扰动恢复与具身大脑样本',
      href: '#mechanisms-evolve',
      linkText: '查看策略演进',
    },
  };

  const NODE_OVERRIDES = IS_EN ? {
    brain: {
      mode: 'mixer',
      stepIdx: 0,
      badge: '01 · Planner',
      title: 'Bounded-Memory Code Orchestration',
      summary: 'Writes and reuses stateful Python cells from indexed public frames and receipts, enforcing placement review when subgoals stall.',
      verify: 'Strict simulator truth isolation with bounded context & within-episode reuse',
      output: 'Next-stage subgoal constraints, reusable helpers, and interleaved cells',
      href: '#vla-coder-mixer',
      linkText: 'View Handoff Contract',
    },
    coder: {
      mode: 'handoff',
      stepIdx: 0,
      badge: 'System 2 · Coder',
      title: '3D Grasp Probing, Corridor Arch & Chain Preview',
      summary: 'Scores CoM-balanced 3D grasps under single-view occlusion shadows, previews L1–L4 kinematic chains via dream_moves, and cruises MoveTo v3 RGB-D obstacle arches.',
      verify: 'Replaces physical trial-and-error with deterministic RGB-D geometry & IK checks',
      output: 'CoM-balanced grasp poses, collision-free arch corridors, and settled motions',
      href: '#hierarchical-dream-action',
      linkText: 'View Preview',
    },
    vla: {
      mode: 'mixer',
      stepIdx: 1,
      badge: 'System 1 · VLA',
      title: 'Step-Budgeted Multi-View Contact Policy',
      summary: 'Executes high-frequency visual contact under step and stop-gate guards while absorbing distilled spatial trajectories.',
      verify: 'Preserves contact adaptability within explicit geometric bounds',
      output: 'Closed-loop contact segments and verified gripper closure',
      href: 'benchmarks-en.html?bench=robodojo&item=rd-mugs-ablation',
      linkText: 'Hang Mugs Ablation',
    },
    harness: {
      mode: 'mixer',
      stepIdx: 2,
      badge: '03 · Harness',
      title: 'Native Horizon Guard, Seat Check & Experience Tree',
      summary: 'Enforces native action horizons, bimanual locks, and observable grip-seat & release checks per tick, archiving receipts and snapshots.',
      verify: 'Turns opaque policy calls into verifiable, truncatable, horizon-safe primitives',
      output: 'Structured receipts, grip/release verifications, and replayable traces',
      href: '#mechanisms-trace',
      linkText: 'View Trace Layer',
    },
  } : {
    brain: {
      mode: 'mixer',
      stepIdx: 0,
      badge: '01 · Planner',
      title: '公开证据与有界记忆分段编排',
      summary: '基于带编号公开帧与有界局内记忆编写并复用 Python 代码单元，异常或落位偏差时自动触发复核重算。',
      verify: '严格隔离仿真私有真值，兼顾上下文上限与局内函数复用',
      output: '下一阶段子目标约束、可复用局内函数与交叉编排指令',
      href: '#vla-coder-mixer',
      linkText: '查看分段交接',
    },
    coder: {
      mode: 'handoff',
      stepIdx: 0,
      badge: 'System 2 · Coder',
      title: '3D 抓取探针、走廊避障与候选链预演',
      summary: '结合质心短轴平衡与遮挡阴影筛选 3D 抓取，经 dream_moves 零动作验算 L1–L4 链条，并由 MoveTo v3 自动规划 RGB-D 走廊越障拱线。',
      verify: '以公开深度几何与运动学预演替代物理试错，单靠纯代码即可达到高零样本成功率',
      output: '质心平衡抓姿、无碰撞走廊拱线与滞后感知稳态收敛轨迹',
      href: '#hierarchical-dream-action',
      linkText: '查看分层预演',
    },
    vla: {
      mode: 'mixer',
      stepIdx: 1,
      badge: 'System 1 · VLA',
      title: '步预算守卫下的多视角接触策略',
      summary: '在步预算与停止判据守卫下完成高频接触操作，吸收蒸馏轨迹后持续扩展自主边界。',
      verify: '保留高频视觉接触适应性，同时锁定长程几何边界',
      output: '局部视觉闭环轨迹与已确认的夹爪保持状态',
      href: 'benchmarks.html?bench=robodojo&item=rd-mugs-ablation',
      linkText: '挂杯消融录像',
    },
    harness: {
      mode: 'mixer',
      stepIdx: 2,
      badge: '03 · Harness',
      title: '原生步限守卫、持物核验与经验树',
      summary: '每步核对原生动作上限、双臂所有权与可观测持物/释物反馈，将回执与快照沉淀为可回溯经验树。',
      verify: '将黑盒策略调用转化为可核验、可截断、受步限保护的受控原语',
      output: '结构化执行回执、持物释物验证与完整回放轨迹',
      href: '#mechanisms-trace',
      linkText: '查看证据底座',
    },
  };

  // Interactive 3D Orbit Camera State
  const DEFAULT_CAM = { yaw: -0.30, pitch: 0.44 };
  let camYaw = DEFAULT_CAM.yaw;
  let camPitch = DEFAULT_CAM.pitch;
  let targetYaw = DEFAULT_CAM.yaw;
  let targetPitch = DEFAULT_CAM.pitch;
  let dragging = false;
  let dragLastX = 0;
  let dragLastY = 0;

  let currentMode = 'mixer';
  let currentNode = 'mixer';
  let variant = 0;
  let progress = 0;
  let isPlaying = !reducedMotion.matches;
  let inViewport = false;
  let rafId = null;
  let lastTs = 0;
  let activeStepIdx = -1;
  let viewW = 480;
  let viewH = 300;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    viewW = rect.width;
    viewH = rect.height;
    const bw = Math.round(viewW * dpr);
    const bh = Math.round(viewH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function setReceipt(text, status = 'info') {
    setText(elTelReceipt, text);
    if (elTelWrap) elTelWrap.dataset.status = status;
  }

  function highlightStep(idx, nodeKey) {
    const scenario = SCENARIOS[currentMode];
    if (!scenario) return;
    const step = scenario.steps[idx];
    const targetNode = nodeKey || step?.node || currentNode;
    if (idx !== activeStepIdx) {
      activeStepIdx = idx;
      if (elSteps) {
        elSteps.querySelectorAll('.step-btn').forEach((btn, i) => {
          btn.classList.toggle('is-current-step', i === idx);
        });
      }
    }
    nodeButtons.forEach((btn) => {
      btn.classList.toggle('is-playback-active', btn.dataset.archNode === targetNode);
    });
    if (elSimPhase && step) setText(elSimPhase, step.phase);
    if (elSyncPill) elSyncPill.classList.toggle('is-live', isPlaying);
    if (elSyncLabel) {
      setText(elSyncLabel, `${NODE_NAMES[targetNode] || targetNode}`);
    }
  }

  function computeSceneState(p) {
    const pickTop = vec3(PICK.x, PICK.y, 0.082);
    const placeTop = vec3(PLACE.x, PLACE.y, 0.082);
    const highWp = vec3(OBS_X, OBS_Y, 0.36);
    const lowWp = vec3(OBS_X, OBS_Y, 0.19);
    const midWp = vec3(OBS_X, OBS_Y, 0.25);

    const state = {
      eef: vec3(HOME_EEF.x, HOME_EEF.y, HOME_EEF.z),
      jaw: 0.036,
      mug: vec3(PICK.x, PICK.y, PICK.z),
      obsHeight: 0.145,
      obsColor: [239, 98, 98],
      obsEdge: 'rgba(254, 165, 165, 0.72)',
      ledColor: '#38bdf8',
      visionCone: false,
      ghostIk: null,
      ghostOk: true,
      paths: [],
      waypoint: null,
      collision: null,
      callout: null,
      stepIdx: 0,
      activeNode: 'brain',
      receipt: 'ready',
      receiptStatus: 'info',
    };

    const sampleArc = (a, b, c, n = 24) => Array.from({ length: n + 1 }, (_, i) => quadBezier3(a, b, c, i / n));

    if (currentMode === 'mixer') {
      const failGrasp = variant === 1;
      state.obsHeight = 0.145;
      state.ledColor = '#3898ff';

      if (p < 20) {
        const t = ease(p / 20);
        state.eef = vec3(lerp(HOME_EEF.x, PICK.x, t), lerp(HOME_EEF.y, PICK.y, t), lerp(HOME_EEF.z, 0.19, t));
        state.paths.push({ pts: sampleArc(pickTop, highWp, placeTop), color: 'rgba(96,165,250,0.75)', dash: [6, 5], bead: t });
        state.receipt = 'dispatch: VLA_pick → MoveTo';
        state.stepIdx = 0;
        state.activeNode = 'brain';
      } else if (p < 48) {
        const t = ease((p - 20) / 28);
        const wobble = Math.sin(t * Math.PI * 5) * (1 - t) * 0.014;
        state.eef = vec3(
          PICK.x + wobble + (failGrasp ? t * 0.045 : 0),
          PICK.y + Math.cos(t * Math.PI * 4) * (1 - t) * 0.008,
          lerp(0.19, 0.056, t),
        );
        state.jaw = t > 0.7 ? lerp(0.036, failGrasp ? 0.013 : 0.025, (t - 0.7) / 0.3) : 0.036;
        state.visionCone = true;
        state.ledColor = '#38bdf8';
        state.receipt = failGrasp ? 'vla_pick: slip_detected' : 'vla_pick: visual_servo';
        state.stepIdx = 1;
        state.activeNode = 'vla';
      } else if (p < 64) {
        const t = ease((p - 48) / 16);
        state.eef = vec3(PICK.x + (failGrasp ? 0.045 : 0), PICK.y, lerp(0.056, 0.11, t));
        state.jaw = failGrasp ? 0.013 : 0.025;
        if (!failGrasp) {
          state.mug = vec3(state.eef.x, state.eef.y, state.eef.z - 0.018);
          state.ledColor = '#34d399';
          state.callout = { pos: vec3(PICK.x + 0.04, PICK.y, 0.28), text: IS_EN ? 'tick 4 verified · 12 dropped' : 'tick 4 达标 · 截断剩余 12 步', style: 'pass' };
          state.receipt = 'ticks: 4 · discarded: 12 · ready';
          state.receiptStatus = 'pass';
        } else {
          state.ledColor = '#ff453a';
          state.collision = vec3(state.eef.x, state.eef.y, state.eef.z - 0.01);
          state.callout = { pos: vec3(PICK.x + 0.06, PICK.y, 0.27), text: IS_EN ? 'missing_evidence: lift · blocked' : 'missing_evidence: lift · 拒接管', style: 'block' };
          state.receipt = 'ready: false · carry_ticks: 0';
          state.receiptStatus = 'block';
        }
        state.stepIdx = 2;
        state.activeNode = 'mixer';
      } else {
        const t = ease((p - 64) / 36);
        if (!failGrasp) {
          const arc = quadBezier3(vec3(PICK.x, PICK.y, 0.11), highWp, vec3(PLACE.x, PLACE.y, 0.064), Math.min(1, t * 1.16));
          state.eef = arc;
          const release = t > 0.86;
          state.jaw = release ? lerp(0.025, 0.04, (t - 0.86) / 0.14) : 0.025;
          state.mug = release ? vec3(PLACE.x, PLACE.y, PLACE.z) : vec3(arc.x, arc.y, arc.z - 0.018);
          state.paths.push({ pts: sampleArc(vec3(PICK.x, PICK.y, 0.11), highWp, vec3(PLACE.x, PLACE.y, 0.064)), color: '#60a5fa', dash: [6, 4], bead: t });
          state.ledColor = '#60a5fa';
          if (release) state.callout = { pos: vec3(PLACE.x - 0.04, PLACE.y, 0.26), text: IS_EN ? 'MoveTo complete · trace saved' : 'MoveTo 越障完成 · 轨迹已存', style: 'pass' };
          state.receipt = release ? 'move_to: done · verified' : 'move_to: clearing obstacle';
          state.receiptStatus = 'pass';
          state.stepIdx = 3;
          state.activeNode = 'coder';
        } else {
          state.eef = vec3(lerp(PICK.x + 0.045, HOME_EEF.x, t), PICK.y, lerp(0.11, HOME_EEF.z, t));
          state.jaw = 0.036;
          state.ledColor = '#f87171';
          state.callout = { pos: vec3(0.02, 0.02, 0.30), text: IS_EN ? 'Receipt → Planner replan' : '回传失败回执 → 大脑层重规划', style: 'block' };
          state.receipt = 'receipt → Brain: replan_grasp';
          state.receiptStatus = 'block';
          state.stepIdx = 3;
          state.activeNode = 'brain';
        }
      }
      return state;
    }

    if (currentMode === 'handoff') {
      const withPreview = variant === 0;
      state.obsHeight = 0.205;
      state.ledColor = '#0ea5e9';

      const badArc = sampleArc(vec3(PICK.x, PICK.y, 0.095), vec3(OBS_X, OBS_Y, 0.14), placeTop);
      const goodArc = sampleArc(vec3(PICK.x, PICK.y, 0.095), vec3(OBS_X, OBS_Y, 0.37), placeTop);

      if (withPreview) {
        if (p < 28) {
          // Step 1: Coder previews A1 (reject) -> B1 (pass) and forwards grasp constraint to VLA
          state.eef = vec3(HOME_EEF.x, HOME_EEF.y, 0.22);
          state.jaw = 0.04;
          if (p < 13) {
            const t = ease(p / 13);
            const gPt = quadBezier3(vec3(PICK.x, PICK.y, 0.095), vec3(OBS_X, OBS_Y, 0.14), placeTop, Math.min(0.54, t * 0.6));
            state.ghostIk = solve3DIK(gPt);
            state.ghostOk = false;
            state.paths.push({ pts: badArc, color: '#f87171', dash: [5, 5], bead: Math.min(0.54, t * 0.6) });
            state.collision = vec3(OBS_X - 0.03, OBS_Y, 0.145);
            state.callout = { pos: vec3(OBS_X, OBS_Y, 0.31), text: IS_EN ? 'Preview rejects low-clearance A1' : 'Coder 预演淘汰低净空链 A1', style: 'block' };
            state.receipt = 'dream_moves A1: REJECT';
            state.receiptStatus = 'block';
          } else {
            const t = ease((p - 13) / 15);
            const gPt = quadBezier3(vec3(PICK.x, PICK.y, 0.095), vec3(OBS_X, OBS_Y, 0.37), placeTop, t);
            state.ghostIk = solve3DIK(gPt);
            state.ghostOk = true;
            state.paths.push({ pts: badArc, color: 'rgba(248,113,113,0.35)', dash: [4, 5], bead: -1 });
            state.paths.push({ pts: goodArc, color: '#34d399', dash: [6, 4], bead: t });
            state.waypoint = vec3(OBS_X, OBS_Y, 0.305);
            state.callout = { pos: vec3(OBS_X, OBS_Y, 0.37), text: IS_EN ? 'Select B1 · forward grasp spec' : '预演选出 B1 · 向 VLA 下发抓姿约束', style: 'pass' };
            state.receipt = 'handoff_spec → VLA: top_grasp';
            state.receiptStatus = 'pass';
          }
          state.stepIdx = 0;
          state.activeNode = 'coder';
        } else if (p < 54) {
          // Step 2: VLA executes visual closed-loop grasp obeying Subgoal Handoff constraint
          const t = ease((p - 28) / 26);
          state.eef = vec3(
            lerp(HOME_EEF.x, PICK.x, Math.min(1, t * 1.25)),
            PICK.y,
            lerp(0.22, 0.058, t),
          );
          state.jaw = t > 0.75 ? lerp(0.04, 0.025, (t - 0.75) / 0.25) : 0.04;
          state.visionCone = true;
          state.ledColor = '#818cf8';
          state.paths.push({ pts: goodArc, color: 'rgba(52,211,153,0.45)', dash: [6, 4], bead: -1 });
          state.waypoint = vec3(OBS_X, OBS_Y, 0.305);
          state.callout = { pos: vec3(PICK.x + 0.02, PICK.y, 0.26), text: IS_EN ? 'VLA grasps under handoff spec' : 'VLA 按后继约束完成视觉抓取', style: 'blue' };
          state.receipt = 'vla_grasp: handoff_pose ok';
          state.stepIdx = 1;
          state.activeNode = 'vla';
        } else if (p < 70) {
          // Step 3: Mixer verifies grasp + B1 corridor compatibility
          const t = ease((p - 54) / 16);
          const liftZ = lerp(0.058, 0.098, t);
          state.eef = vec3(PICK.x, PICK.y, liftZ);
          state.jaw = 0.025;
          state.mug = vec3(PICK.x, PICK.y, liftZ - 0.02);
          state.paths.push({ pts: goodArc, color: '#34d399', dash: [6, 4], bead: 0.06 });
          state.waypoint = vec3(OBS_X, OBS_Y, 0.305);
          state.ledColor = '#34d399';
          state.callout = { pos: vec3(PICK.x + 0.05, PICK.y, 0.28), text: IS_EN ? 'Mixer verified · hand off to Coder' : 'Mixer 复核通过 · 交接 Coder', style: 'pass' };
          state.receipt = 'mixer_gate: pass → Coder B1';
          state.receiptStatus = 'pass';
          state.stepIdx = 2;
          state.activeNode = 'mixer';
        } else {
          // Step 4: Coder carries mug cleanly along previewed B1 corridor
          const t = ease((p - 70) / 30);
          const pt = quadBezier3(vec3(PICK.x, PICK.y, 0.098), vec3(OBS_X, OBS_Y, 0.37), vec3(PLACE.x, PLACE.y, 0.064), Math.min(1, t * 1.12));
          state.eef = pt;
          const release = t > 0.88;
          state.jaw = release ? lerp(0.025, 0.04, (t - 0.88) / 0.12) : 0.025;
          state.mug = release ? vec3(PLACE.x, PLACE.y, PLACE.z) : vec3(pt.x, pt.y, pt.z - 0.018);
          state.paths.push({ pts: goodArc, color: '#38bdf8', dash: [6, 4], bead: Math.min(1, t * 1.12) });
          state.waypoint = vec3(OBS_X, OBS_Y, 0.305);
          state.ledColor = '#38bdf8';
          if (release) state.callout = { pos: vec3(PLACE.x - 0.04, PLACE.y, 0.27), text: IS_EN ? 'Cleared & placed · trace logged' : '协同越障安放完成 · 轨迹留存', style: 'pass' };
          state.receipt = release ? 'handoff_chain: verified' : 'coder_exec: B1 waypoint';
          state.receiptStatus = 'pass';
          state.stepIdx = 3;
          state.activeNode = 'coder';
        }
      } else {
        // Variant 1: Without upstream preview constraint -> downstream collision intercepted
        if (p < 40) {
          const t = ease(p / 40);
          state.eef = vec3(lerp(HOME_EEF.x, PICK.x, Math.min(1, t * 1.2)), PICK.y, lerp(0.22, 0.058, t));
          state.jaw = t > 0.75 ? 0.025 : 0.04;
          state.visionCone = true;
          state.ledColor = '#818cf8';
          state.callout = { pos: vec3(PICK.x + 0.02, PICK.y, 0.26), text: IS_EN ? 'No preview · local grasp only' : '未做后继预演 · VLA 仅顾局部抓取', style: 'blue' };
          state.receipt = 'vla_grasp: no_downstream_spec';
          state.stepIdx = 1;
          state.activeNode = 'vla';
        } else if (p < 72) {
          const t = ease((p - 40) / 32);
          const pt = quadBezier3(vec3(PICK.x, PICK.y, 0.085), vec3(OBS_X, OBS_Y, 0.14), placeTop, Math.min(0.46, t * 0.5));
          state.eef = pt;
          state.jaw = 0.025;
          state.mug = vec3(pt.x, pt.y, pt.z - 0.018);
          state.paths.push({ pts: badArc, color: '#f87171', dash: [5, 5], bead: Math.min(0.46, t * 0.5) });
          state.collision = vec3(OBS_X - 0.03, OBS_Y, 0.145);
          state.ledColor = '#ff453a';
          state.callout = { pos: vec3(OBS_X, OBS_Y, 0.31), text: IS_EN ? 'Clearance conflict · Harness halt' : '后继净空冲突 · Harness 紧急拦截', style: 'block' };
          state.receipt = 'clearance_guard: BLOCKED';
          state.receiptStatus = 'block';
          state.stepIdx = 2;
          state.activeNode = 'mixer';
        } else {
          const t = ease((p - 72) / 28);
          const curStart = quadBezier3(vec3(PICK.x, PICK.y, 0.085), vec3(OBS_X, OBS_Y, 0.14), placeTop, 0.46);
          state.eef = vec3(lerp(curStart.x, PICK.x, t), PICK.y, lerp(curStart.z, 0.14, t));
          state.jaw = 0.025;
          state.mug = vec3(state.eef.x, state.eef.y, state.eef.z - 0.018);
          state.ghostIk = solve3DIK(quadBezier3(vec3(PICK.x, PICK.y, 0.14), vec3(OBS_X, OBS_Y, 0.37), placeTop, t));
          state.ghostOk = true;
          state.paths.push({ pts: goodArc, color: '#34d399', dash: [6, 4], bead: t });
          state.waypoint = vec3(OBS_X, OBS_Y, 0.305);
          state.ledColor = '#0ea5e9';
          state.callout = { pos: vec3(OBS_X, OBS_Y, 0.36), text: IS_EN ? 'Fallback → Coder L2 preview' : '回退触发 Coder L2 预演重算', style: 'blue' };
          state.receipt = 'replan → Coder L2 waypoint';
          state.receiptStatus = 'pass';
          state.stepIdx = 3;
          state.activeNode = 'coder';
        }
      }
      return state;
    }

    // Mode 3: RSI Recursive Self-Improvement
    const disturbed = variant === 1;
    const perturbAlpha = disturbed ? clamp((p - 40) / 8, 0, 1) : 0;
    state.obsHeight = lerp(0.095, 0.215, perturbAlpha);
    state.obsColor = perturbAlpha > 0.2 ? [249, 115, 22] : [100, 140, 210];
    state.obsEdge = perturbAlpha > 0.2 ? 'rgba(253, 186, 116, 0.85)' : 'rgba(147, 197, 253, 0.65)';
    state.ledColor = '#10b981';
    state.eef = vec3(PICK.x, PICK.y, 0.095);
    state.jaw = 0.025;
    state.mug = vec3(PICK.x, PICK.y, 0.075);

    const distilledArc = sampleArc(vec3(PICK.x, PICK.y, 0.095), midWp, vec3(PLACE.x, PLACE.y, 0.064));

    if (p < 22) {
      state.paths.push({ pts: distilledArc, color: '#34d399', dash: [], bead: p / 22 });
      state.callout = { pos: vec3(OBS_X, OBS_Y, 0.28), text: IS_EN ? 'Archive verified trajectory' : '归档已验证空间轨迹', style: 'pass' };
      state.receipt = 'archive: verified_coder_traj';
      state.receiptStatus = 'rsi';
      state.stepIdx = 0;
      state.activeNode = 'harness';
    } else if (p < 42) {
      state.paths.push({ pts: distilledArc, color: '#34d399', dash: [8, 4], bead: (p - 22) / 20 });
      state.callout = { pos: vec3(OBS_X, OBS_Y, 0.30), text: IS_EN ? 'RSI distill → VLA policy' : 'RSI 蒸馏回流 → VLA 策略', style: 'pass' };
      state.receipt = 'RSI: distill(Coder → VLA)';
      state.receiptStatus = 'rsi';
      state.stepIdx = 1;
      state.activeNode = 'rsi';
    } else if (p < 84) {
      const t = ease((p - 42) / 42);
      if (!disturbed) {
        const pt = quadBezier3(vec3(PICK.x, PICK.y, 0.095), midWp, vec3(PLACE.x, PLACE.y, 0.064), t);
        state.eef = pt;
        state.mug = vec3(pt.x, pt.y, pt.z - 0.018);
        state.visionCone = true;
        state.paths.push({ pts: distilledArc, color: '#34d399', dash: [], bead: t });
        state.callout = { pos: vec3(OBS_X, OBS_Y, 0.29), text: IS_EN ? 'Direct VLA along learned corridor' : 'VLA 沿蒸馏走廊直接完成', style: 'pass' };
        state.receipt = 'vla_direct: ok · coder_calls: 0';
        state.receiptStatus = 'rsi';
        state.stepIdx = 2;
        state.activeNode = 'vla';
      } else if (t < 0.34) {
        const sub = t / 0.34;
        const pt = quadBezier3(vec3(PICK.x, PICK.y, 0.095), midWp, vec3(PLACE.x, PLACE.y, 0.064), sub * 0.34);
        state.eef = pt;
        state.mug = vec3(pt.x, pt.y, pt.z - 0.018);
        state.paths.push({ pts: distilledArc, color: 'rgba(248,113,113,0.75)', dash: [4, 4], bead: -1 });
        state.collision = vec3(OBS_X - 0.03, OBS_Y, 0.175);
        state.ledColor = '#f59e0b';
        state.callout = { pos: vec3(OBS_X, OBS_Y, 0.33), text: IS_EN ? 'Perturbation → escalate Coder' : '检测桌面扰动 → 升级 Coder 兜底', style: 'block' };
        state.receipt = 'perturbation → escalate Coder';
        state.receiptStatus = 'block';
        state.stepIdx = 2;
        state.activeNode = 'coder';
      } else {
        const sub = (t - 0.34) / 0.66;
        const splitPt = quadBezier3(vec3(PICK.x, PICK.y, 0.095), midWp, vec3(PLACE.x, PLACE.y, 0.064), 0.34);
        const recoveryWp = vec3(OBS_X + 0.02, OBS_Y, 0.39);
        const recArc = sampleArc(splitPt, recoveryWp, vec3(PLACE.x, PLACE.y, 0.064));
        const pt = quadBezier3(splitPt, recoveryWp, vec3(PLACE.x, PLACE.y, 0.064), sub);
        state.eef = pt;
        state.mug = vec3(pt.x, pt.y, pt.z - 0.018);
        state.paths.push({ pts: recArc, color: '#60a5fa', dash: [6, 4], bead: sub });
        state.waypoint = vec3(OBS_X + 0.02, OBS_Y, 0.33);
        state.ledColor = '#60a5fa';
        state.callout = { pos: vec3(OBS_X + 0.02, OBS_Y, 0.39), text: IS_EN ? 'Coder bypass recovers cleanly' : 'Coder 避障恢复 · 保持成功率', style: 'blue' };
        state.receipt = 'coder_recovery: L2_bypass ok';
        state.receiptStatus = 'pass';
        state.stepIdx = 2;
        state.activeNode = 'coder';
      }
    } else {
      const t = ease((p - 84) / 16);
      state.eef = vec3(PLACE.x, PLACE.y, lerp(0.064, 0.15, t));
      state.jaw = lerp(0.025, 0.04, t);
      state.mug = vec3(PLACE.x, PLACE.y, PLACE.z);
      state.callout = { pos: vec3(PLACE.x - 0.06, PLACE.y, 0.28), text: IS_EN ? (disturbed ? 'Recovery trace → RSI loop' : 'Completed · evidence logged') : (disturbed ? '恢复轨迹回流 → 大脑与执行层' : '完成并回流新验证证据'), style: 'pass' };
      state.receipt = disturbed ? 'recovery_traj → RSI_loop' : 'evidence → RSI_loop';
      state.receiptStatus = 'rsi';
      state.stepIdx = 3;
      state.activeNode = 'brain';
    }

    return state;
  }

  function render3DScene(state) {
    resizeCanvas();
    const w = viewW;
    const h = viewH;

    // Smooth camera orbit spring
    camYaw += (targetYaw - camYaw) * 0.18;
    camPitch += (targetPitch - camPitch) * 0.18;

    const cam = makeCamera(camYaw, camPitch, 1.28, vec3(0.02, 0.02, 0.16), w, h);

    // 1. Classic MuJoCo Studio Atmospheric Sky
    const sky = ctx.createRadialGradient(w * 0.42, h * 0.08, 12, w * 0.5, h * 0.45, Math.max(w, h) * 0.85);
    sky.addColorStop(0, '#273d63');
    sky.addColorStop(0.5, '#15223a');
    sky.addColorStop(1, '#0b1220');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 2. MuJoCo Perspective Checkered Studio Floor (z = -0.05)
    const floorZ = -0.048;
    const tileS = 0.22;
    for (let gx = -4; gx <= 4; gx++) {
      for (let gy = -2; gy <= 4; gy++) {
        const x0 = gx * tileS;
        const y0 = gy * tileS;
        const distFade = clamp(1 - Math.hypot(x0, y0 - 0.1) * 0.58, 0.08, 0.9);
        const lightTile = (gx + gy) % 2 === 0;
        const fill = lightTile
          ? `rgba(116, 152, 206, ${(0.16 * distFade).toFixed(3)})`
          : `rgba(28, 44, 74, ${(0.28 * distFade).toFixed(3)})`;
        const corners = [
          cam.project(vec3(x0, y0, floorZ)),
          cam.project(vec3(x0 + tileS, y0, floorZ)),
          cam.project(vec3(x0 + tileS, y0 + tileS, floorZ)),
          cam.project(vec3(x0, y0 + tileS, floorZ)),
        ];
        drawPoly(ctx, corners, fill);
      }
    }

    // 3. Elevated Sculpted Manipulation Table (MuJoCo / RoboDojo Hybrid Matte Slate-Wood)
    draw3DBox(ctx, cam, 0.0, 0.02, -0.042, 0.90, 0.46, 0.042, [46, 62, 92], 'rgba(173, 203, 255, 0.28)', 0.96);

    // Subtle tabletop calibration grid lines
    ctx.save();
    ctx.strokeStyle = 'rgba(180, 212, 255, 0.09)';
    ctx.lineWidth = 0.8;
    for (let x = -0.36; x <= 0.361; x += 0.12) {
      const a = cam.project(vec3(x, -0.19, 0.001));
      const b = cam.project(vec3(x, 0.23, 0.001));
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    for (let y = -0.14; y <= 0.181; y += 0.08) {
      const a = cam.project(vec3(-0.42, y, 0.001));
      const b = cam.project(vec3(0.42, y, 0.001));
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Target Pedestal Reticle on Table
    drawGroundEllipse(ctx, cam, vec3(PLACE.x, PLACE.y, 0.002), 0.056, 0.056, 'rgba(56, 189, 248, 0.14)', 'rgba(96, 165, 250, 0.72)', 1.3, [4, 3]);
    drawGroundEllipse(ctx, cam, vec3(PLACE.x, PLACE.y, 0.002), 0.032, 0.032, 'rgba(56, 189, 248, 0.18)', 'rgba(147, 197, 253, 0.85)', 1.1);

    // 5. Soft Ground Contact Shadows on Tabletop (z = 0.002)
    const ik = solve3DIK(state.eef);
    drawGroundEllipse(ctx, cam, vec3(BASE.x, BASE.y, 0.002), 0.068, 0.062, 'rgba(5, 10, 22, 0.56)');
    drawGroundEllipse(ctx, cam, vec3(OBS_X, OBS_Y, 0.002), 0.064, 0.092, 'rgba(5, 10, 22, 0.42)');
    const mugLift = Math.max(0, state.mug.z - 0.036);
    const mugShadowR = 0.036 + mugLift * 0.07;
    const mugShadowA = clamp(0.5 - mugLift * 1.1, 0.14, 0.5);
    drawGroundEllipse(ctx, cam, vec3(state.mug.x, state.mug.y, 0.002), mugShadowR, mugShadowR * 0.9, `rgba(5, 10, 22, ${mugShadowA.toFixed(2)})`);

    // Projected robot arm silhouette shadow on tabletop
    const sB = cam.project(vec3(BASE.x, BASE.y, 0.002));
    const sE = cam.project(vec3(ik.elbow.x, ik.elbow.y, 0.002));
    const sW = cam.project(vec3(ik.wrist.x, ik.wrist.y, 0.002));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sB.sx, sB.sy);
    ctx.lineTo(sE.sx, sE.sy);
    ctx.lineTo(sW.sx, sW.sy);
    ctx.strokeStyle = 'rgba(5, 10, 22, 0.28)';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();

    // 6. Planned / Ghost Trajectory Ribbons
    for (const path of state.paths) {
      draw3DPath(ctx, cam, path.pts, path.color, 2.3, path.dash, path.bead);
    }

    // 7. Depth-Sorted 3D Objects (Obstacle, Mug, Ghost Arm, Vision Frustum, Real Arm)
    const renderables = [
      {
        depth: cam.project(vec3(OBS_X, OBS_Y, state.obsHeight * 0.5)).depth,
        draw: () => draw3DBox(ctx, cam, OBS_X, OBS_Y, 0.002, 0.082, 0.14, state.obsHeight, state.obsColor, state.obsEdge, 0.72),
      },
      {
        depth: cam.project(state.mug).depth,
        draw: () => draw3DMug(ctx, cam, state.mug),
      },
      {
        depth: cam.project(ik.elbow).depth - 0.04,
        draw: () => draw3DArm(ctx, cam, ik, state.jaw, { ledColor: state.ledColor }),
      },
    ];

    if (state.ghostIk) {
      renderables.push({
        depth: cam.project(state.ghostIk.elbow).depth + 0.02,
        draw: () => draw3DArm(ctx, cam, state.ghostIk, 0.026, { ghost: true, ghostColor: state.ghostOk ? '#34d399' : '#f87171' }),
      });
    }

    if (state.visionCone) {
      renderables.push({
        depth: cam.project(ik.eef).depth - 0.02,
        draw: () => {
          const apex = cam.project(vec3(ik.wrist.x, ik.wrist.y, ik.wrist.z - 0.02));
          const spread = 0.068;
          const basePts = [
            cam.project(vec3(ik.eef.x - spread, ik.eef.y - spread, 0.003)),
            cam.project(vec3(ik.eef.x + spread, ik.eef.y - spread, 0.003)),
            cam.project(vec3(ik.eef.x + spread, ik.eef.y + spread, 0.003)),
            cam.project(vec3(ik.eef.x - spread, ik.eef.y + spread, 0.003)),
          ];
          ctx.save();
          for (let i = 0; i < 4; i++) {
            drawPoly(ctx, [apex, basePts[i], basePts[(i + 1) % 4]], 'rgba(56, 189, 248, 0.11)', 'rgba(125, 211, 252, 0.35)', 0.9);
          }
          ctx.restore();
        },
      });
    }

    renderables.sort((a, b) => b.depth - a.depth);
    renderables.forEach((item) => item.draw());

    // 8. 3D Waypoint Orb & Collision Shockwave Ring
    if (state.waypoint) {
      const wp = cam.project(state.waypoint);
      ctx.save();
      ctx.beginPath();
      ctx.arc(wp.sx, wp.sy, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.28)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(wp.sx, wp.sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#34d399';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (state.collision) {
      const cp = cam.project(state.collision);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cp.sx, cp.sy, 14, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 69, 58, 0.22)';
      ctx.strokeStyle = '#ff6961';
      ctx.lineWidth = 1.8;
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cp.sx - 6, cp.sy - 6);
      ctx.lineTo(cp.sx + 6, cp.sy + 6);
      ctx.moveTo(cp.sx + 6, cp.sy - 6);
      ctx.lineTo(cp.sx - 6, cp.sy + 6);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // 9. Floating 3D Status Callout Pill
    if (state.callout) {
      drawCalloutPill(ctx, cam, state.callout.pos, state.callout.text, state.callout.style);
    }

    // 10. Live Telemetry Update
    setText(elTelEef, `(${ik.eef.x.toFixed(2)}, ${ik.eef.y.toFixed(2)}, ${ik.eef.z.toFixed(2)})`);
    setText(elTelQ, `q₀ ${ik.q0Deg}° · q₁ ${ik.q1Deg}° · q₂ ${ik.q2Deg}°`);
    setReceipt(state.receipt, state.receiptStatus);
  }

  function renderFrame(p) {
    progress = clamp(p, 0, 100);
    if (elSimRange) {
      elSimRange.value = progress.toFixed(1);
      setRangePct(elSimRange, progress, 100);
    }
    const state = computeSceneState(progress);
    render3DScene(state);
    highlightStep(state.stepIdx, state.activeNode);
  }

  function syncPlayBtn() {
    if (!elSimPlay) return;
    elSimPlay.setAttribute('aria-label', IS_EN ? (isPlaying ? 'Pause simulation' : 'Play simulation') : (isPlaying ? '暂停交互仿真' : '播放交互仿真'));
    if (elSimPlayIcon) elSimPlayIcon.innerHTML = isPlaying ? SIM_ICONS.pause : SIM_ICONS.play;
  }

  function stopLoop() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
    lastTs = 0;
  }

  function startLoop() {
    const camMoving = Math.abs(targetYaw - camYaw) > 0.002 || Math.abs(targetPitch - camPitch) > 0.002;
    const shouldAnimate = inViewport && !document.hidden && ((isPlaying && !reducedMotion.matches) || camMoving || dragging);
    if (rafId !== null || !shouldAnimate) return;

    const tick = (now) => {
      if (!inViewport || document.hidden) {
        stopLoop();
        return;
      }
      if (!lastTs) lastTs = now;
      const dt = Math.min(50, now - lastTs);
      lastTs = now;
      if (isPlaying && !reducedMotion.matches) {
        progress = (progress + dt * 0.0115) % 100;
      }
      renderFrame(progress);
      const stillMoving = Math.abs(targetYaw - camYaw) > 0.002 || Math.abs(targetPitch - camPitch) > 0.002;
      if ((isPlaying && !reducedMotion.matches) || stillMoving || dragging) {
        rafId = requestAnimationFrame(tick);
      } else {
        stopLoop();
      }
    };
    rafId = requestAnimationFrame(tick);
  }

  function moveThumb(activeBtn) {
    if (!tabsWrap || !thumb || !activeBtn || tabsWrap.offsetParent === null) return;
    const wrapRect = tabsWrap.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    if (!btnRect.width) return;
    tabsWrap.style.setProperty('--thumb-x', `${(btnRect.left - wrapRect.left).toFixed(1)}px`);
    tabsWrap.style.setProperty('--thumb-w', `${btnRect.width.toFixed(1)}px`);
    tabsWrap.style.setProperty('--thumb-opacity', '1');
  }

  function renderPanelCopy(nodeKey, animate = true) {
    const scenario = SCENARIOS[currentMode];
    const override = NODE_OVERRIDES[nodeKey];
    const copy = override || scenario;
    currentNode = nodeKey;

    nodeButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.archNode === nodeKey));
    });

    if (animate && inspector && !reducedMotion.matches) {
      inspector.classList.remove('is-switching');
      void inspector.offsetWidth;
      inspector.classList.add('is-switching');
    }

    setText(elBadge, copy.badge);
    setText(elTitle, copy.title);
    setText(elSummary, copy.summary);
    setText(elVerify, copy.verify);
    setText(elOut, copy.output);
    if (elLink) elLink.setAttribute('href', copy.href);
    setText(elLinkText, copy.linkText);

    setText(elSimEyebrow, scenario.eyebrow);
    setText(elSimHud, scenario.hud[variant]);

    if (elSimVariants) {
      elSimVariants.innerHTML = scenario.variants
        .map((label, i) => `<button type="button" class="media-switch-btn${i === variant ? ' is-active' : ''}" data-sim-variant="${i}" aria-pressed="${i === variant}">${label}</button>`)
        .join('');
    }

    if (elSteps) {
      elSteps.innerHTML = scenario.steps
        .map((step, i) => `<li><button type="button" class="step-btn${i === activeStepIdx ? ' is-current-step' : ''}" data-step-index="${i}" data-step-node="${step.node}"><span class="step-num">${i + 1}</span><span>${step.text}</span></button></li>`)
        .join('');
    }
  }

  function setMode(mode, { nodeKey = null, startAt = 0, animate = true } = {}) {
    const scenario = SCENARIOS[mode];
    if (!scenario) return;
    currentMode = mode;
    variant = 0;
    activeStepIdx = -1;
    section.dataset.archMode = mode;
    if (modeBadge) setText(modeBadge, scenario.modeBadge);

    let activeBtn = null;
    modeButtons.forEach((btn) => {
      const match = btn.dataset.archModeBtn === mode;
      btn.classList.toggle('is-active', match);
      btn.setAttribute('aria-selected', String(match));
      if (match) activeBtn = btn;
    });
    if (activeBtn) moveThumb(activeBtn);

    renderPanelCopy(nodeKey || mode, animate);
    renderFrame(startAt);
    startLoop();
  }

  // Orbit drag handlers on 3D Canvas
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
    if (elViewport) elViewport.classList.add('is-dragging');
    startLoop();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - dragLastX;
    const dy = e.clientY - dragLastY;
    dragLastX = e.clientX;
    dragLastY = e.clientY;
    targetYaw = clamp(targetYaw + dx * 0.0085, -1.18, 0.78);
    targetPitch = clamp(targetPitch + dy * 0.0065, 0.16, 0.92);
    startLoop();
  });
  const endDrag = () => {
    dragging = false;
    if (elViewport) elViewport.classList.remove('is-dragging');
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  if (elResetCam) {
    elResetCam.addEventListener('click', () => {
      targetYaw = DEFAULT_CAM.yaw;
      targetPitch = DEFAULT_CAM.pitch;
      startLoop();
    });
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.archModeBtn, { startAt: 0, animate: true }));
  });

  nodeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const node = btn.dataset.archNode;
      if (node === 'mixer' || node === 'rsi') {
        setMode(node, { nodeKey: node, startAt: 0, animate: true });
      } else if (NODE_OVERRIDES[node]) {
        const ov = NODE_OVERRIDES[node];
        const targetAt = SCENARIOS[ov.mode].steps[ov.stepIdx]?.at ?? 0;
        if (currentMode !== ov.mode) {
          setMode(ov.mode, { nodeKey: node, startAt: targetAt, animate: true });
        } else {
          renderPanelCopy(node, true);
          renderFrame(targetAt);
        }
      }
    });
  });

  if (elSimVariants) {
    elSimVariants.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sim-variant]');
      if (!btn) return;
      variant = Number(btn.dataset.simVariant);
      const scenario = SCENARIOS[currentMode];
      setText(elSimHud, scenario.hud[variant]);
      elSimVariants.querySelectorAll('[data-sim-variant]').forEach((b, i) => {
        const active = i === variant;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      renderFrame(0);
      if (!isPlaying && !reducedMotion.matches) {
        isPlaying = true;
        syncPlayBtn();
      }
      startLoop();
    });
  }

  if (elSimPlay) {
    elSimPlay.addEventListener('click', () => {
      isPlaying = !isPlaying;
      syncPlayBtn();
      if (isPlaying) startLoop();
      else {
        stopLoop();
        renderFrame(progress);
      }
    });
  }

  if (elSimRange) {
    elSimRange.addEventListener('input', () => {
      isPlaying = false;
      syncPlayBtn();
      stopLoop();
      renderFrame(Number(elSimRange.value));
    });
  }

  if (elSteps) {
    elSteps.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-step-index]');
      if (!btn) return;
      const idx = Number(btn.dataset.stepIndex);
      const step = SCENARIOS[currentMode]?.steps[idx];
      if (!step) return;
      isPlaying = false;
      syncPlayBtn();
      stopLoop();
      renderFrame(step.at);
    });
  }

  if ('ResizeObserver' in window) {
    const ro = new ResizeObserver(() => {
      const active = tabsWrap?.querySelector('.arch-mode-btn.is-active');
      if (active) moveThumb(active);
      renderFrame(progress);
    });
    if (tabsWrap) ro.observe(tabsWrap);
    ro.observe(canvas);
  }

  if ('IntersectionObserver' in window) {
    const obs = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      if (inViewport) startLoop();
      else stopLoop();
    }, { threshold: 0.12 });
    obs.observe(section);
  } else {
    inViewport = true;
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  syncPlayBtn();
  requestAnimationFrame(() => setMode(currentMode, { startAt: reducedMotion.matches ? 55 : 0, animate: false }));
}
