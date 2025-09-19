// Rescue TangSeng - WeChat Mini Game (no external engine)
console.log('[game] start');

const sys = wx.getSystemInfoSync();
const DPR = sys.pixelRatio || 1;
const W = sys.windowWidth;
const H = sys.windowHeight;

const canvas = wx.createCanvas();
canvas.width = Math.floor(W * DPR);
canvas.height = Math.floor(H * DPR);
const ctx = canvas.getContext('2d');
ctx.scale(DPR, DPR);

// 图片加载（微信/浏览器兼容）
function createImageCompat() {
  try {
    if (typeof wx !== 'undefined' && wx.createImage) return wx.createImage();
  } catch (_) {}
  if (typeof Image !== 'undefined') return new Image();
  return null;
}
function loadImageToCache(src, cache) {
  if (!src) return Promise.resolve(null);
  if (!cache) cache = new Map();
  if (cache.has(src)) {
    const img = cache.get(src);
    if (img && img.width) return Promise.resolve(img);
  }
  return new Promise((resolve) => {
    const img = createImageCompat();
    if (!img) return resolve(null);
    img.onload = () => { cache.set(src, img); resolve(img); };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
// 头像预加载（独立缓存）
const AVATAR_CACHE = new Map();
const AVATAR_PENDING = new Set();
function requestAvatar(src) {
  if (!src) return;
  if (AVATAR_CACHE.has(src) || AVATAR_PENDING.has(src)) return;
  AVATAR_PENDING.add(src);
  loadImageToCache(src, AVATAR_CACHE)
    .catch(() => {})
    .finally(() => { AVATAR_PENDING.delete(src); });
}

// 新增：通用图标缓存与出口图标路径、加载去重集合
const ICON_CACHE = new Map();
const ICON_PENDING = new Set();
const EXIT_ICON_SRC = 'images/icons/chukou.svg';
const HEAL_ICON_SRC = 'images/icons/fountain-water-home-park-splash-decoration.svg';
function requestIcon(src) {
  if (!src) return;
  if (ICON_CACHE.has(src) || ICON_PENDING.has(src)) return;
  ICON_PENDING.add(src);
  loadImageToCache(src, ICON_CACHE)
    .catch(() => {})
    .finally(() => { ICON_PENDING.delete(src); });
}

function wrapTextByWidth(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const ch of String(text || '')) {
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth) {
      if (line) lines.push(line);
      line = ch;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// 在出口矩形内部绘制“出口”SVG图标（未加载时回退到简易矢量）
function drawExitGlyph(ctx, rect) {
  // 计算基准小球直径（场上所有球最小半径的两倍）
  const minR = Math.min(...state.balls.map(b => b.r));
  const baseDiameter = Math.max(1, minR * 2); // 兜底避免 0
  // 目标边长：两倍于小球直径
  let s = baseDiameter * 2;
  // 不超过出口区域尺寸，留 10% 边距
  s = Math.min(s, rect.w * 0.9, rect.h * 0.9);

  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;

  // 优先绘制 SVG 图标；未就绪时回退到简易矢量图形
  const img = ICON_CACHE.get(EXIT_ICON_SRC);
  if (img) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, cx - s / 2, cy - s / 2, s, s);
    ctx.restore();
    return;
  } else if (!ICON_PENDING.has(EXIT_ICON_SRC)) {
    ICON_PENDING.add(EXIT_ICON_SRC);
    loadImageToCache(EXIT_ICON_SRC, ICON_CACHE)
      .catch(() => {})
      .finally(() => { ICON_PENDING.delete(EXIT_ICON_SRC); });
  }

  // 回退：简易“门+箭头”矢量图形（按 s 缩放）
  const doorW = s * 0.55;
  const doorH = s * 0.8;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeRect(-doorW / 2, -doorH / 2, doorW, doorH);
  ctx.beginPath();
  const ax0 = -doorW * 0.05;
  const ay0 = 0;
  const ar = s * 0.18;
  ctx.moveTo(ax0, ay0);
  ctx.lineTo(ax0 + ar, ay0 - ar);
  ctx.moveTo(ax0, ay0);
  ctx.lineTo(ax0 + ar, ay0 + ar);
  ctx.moveTo(ax0, ay0);
  ctx.lineTo(ax0 + ar * 1.85, ay0);
  ctx.stroke();
  ctx.restore();
}

// 新增：在场地右侧中间绘制一个永远可见的“出口”徽标（使用 SVG，旁边有文字）
function drawExitBadgeAtRight(ctx) {
  const r = 18;
  const cx = ARENA.x + ARENA.w - r - 8;
  const cy = ARENA.y + ARENA.h / 2;

  ctx.save();
  // 背景圆
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 中心图标（SVG），未加载时回退为箭头
  const img = ICON_CACHE.get(EXIT_ICON_SRC);
  if (img && (img.width || img.naturalWidth)) {
    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    const size = r * 1.6;
    const scale = Math.min(size / iw, size / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    requestIcon(EXIT_ICON_SRC);
    // 回退：向左箭头（指向场地内部）
    ctx.beginPath();
    ctx.moveTo(cx + r * 0.4, cy);
    ctx.lineTo(cx - r * 0.3, cy);
    ctx.lineTo(cx - r * 0.1, cy - r * 0.2);
    ctx.moveTo(cx - r * 0.3, cy);
    ctx.lineTo(cx - r * 0.1, cy + r * 0.2);
    ctx.stroke();
  }

  // 旁边“出口”文字提示（放在圆左侧，避免贴边）
  ctx.fillStyle = '#ffffff';
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('出口', cx - r - 6, cy);
  ctx.restore();
}

function startDialogue(items, onComplete) {
  const d = state.dialog;
  d.active = true;
  d.idx = 0;
  d.items = Array.isArray(items) ? items.slice() : [];
  d.onComplete = (typeof onComplete === 'function') ? onComplete : null; // 新增：结束回调
  d.choiceRects = null; // 新增：当前对白项的选项按钮区域
  if (!d.imgCache) d.imgCache = new Map();
  // 预加载头像
  (async () => {
    for (const it of d.items) {
      if (it && it.avatarSrc) {
        try { await loadImageToCache(it.avatarSrc, d.imgCache); } catch (_) {}
      }
    }
  })();
}

function advanceDialogue() {
  const d = state.dialog;
  if (!d.active) return;
  d.idx = (d.idx || 0) + 1;
  if (d.idx >= d.items.length) {
    d.active = false;
    d.idx = 0;
    const cb = d.onComplete;       // 新增：触发完成回调
    d.onComplete = null;
    if (typeof cb === 'function') cb();
  }
}

function drawDialogue() {
  const d = state.dialog;
  if (!d || !d.active) return;
  const item = d.items[d.idx];
  if (!item) return;

  // 半透明整屏遮罩
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(0, 0, W, H);

  // 底部对话框
  const margin = 12;
  const panelX = margin;
  const panelW = W - margin * 2;
  const panelH = Math.max(130, Math.min(220, H * 0.28));
  const panelY = H - panelH - margin;

  drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 12);
  ctx.fillStyle = 'rgba(15, 18, 26, 0.88)';
  ctx.fill();
  // 上侧高光
  const grad = ctx.createLinearGradient(0, panelY, 0, panelY + 16);
  grad.addColorStop(0, 'rgba(255,255,255,0.10)');
  grad.addColorStop(1, 'rgba(255,255,255,0.00)');
  ctx.fillStyle = grad;
  ctx.fillRect(panelX + 2, panelY + 2, panelW - 4, 16);
  // 外描边
  ctx.strokeStyle = '#4ea1ff66';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 圆形头像（半嵌入面板）
  const side = (item.side === 'right') ? 'right' : 'left';
  const img = d.imgCache && item.avatarSrc ? d.imgCache.get(item.avatarSrc) : null;

  // 头像直径与位置：圆心在面板顶边 => 一半在面板内、一半在外
  const avD = Math.min(Math.max(panelH * 1.05, 96), Math.min(200, H * 0.42));
  const avR = avD / 2;
  const pad = 16;
  const cx = (side === 'left')
    ? (panelX + pad + avR)
    : (panelX + panelW - pad - avR);
  const cy = panelY;

  // 头像绘制（cover 裁剪）
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, avR, 0, Math.PI * 2);
  ctx.clip();
  if (img && (img.width || img.naturalWidth)) {
    const iw = img.width || img.naturalWidth;
    const ih = img.height || img.naturalHeight;
    const scale = Math.max(avD / iw, avD / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = cx - dw / 2;
    const dy = cy - dh / 2;

    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 6;
    ctx.drawImage(img, dx, dy, dw, dh);
  } else {
    ctx.fillStyle = '#2b3a55';
    ctx.fillRect(cx - avR, cy - avR, avD, avD);
    ctx.fillStyle = '#9fb4d9';
    ctx.font = '18px sans-serif';
    const initials = (item.name ? String(item.name)[0] : '?');
    const tw = ctx.measureText(initials).width;
    ctx.fillText(initials, cx - tw / 2, cy + 6);
  }
  ctx.restore();

  // 头像描边（在遮罩上方）
  ctx.beginPath();
  ctx.arc(cx, cy, avR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // 面板内文本区域 + 选项（放在面板内部底部一栏）
  const textPad = 16;
  const reserved = avD + 12;
  const leftInset = (side === 'left') ? reserved : 0;
  const rightInset = (side === 'right') ? reserved : 0;

  const textX = panelX + textPad + leftInset;
  const textMaxW = panelW - textPad * 2 - leftInset - rightInset;
  const textY = panelY + textPad;

  // 是否存在选项；若有，为选项预留高度
  const hasChoices = Array.isArray(item.choices) && item.choices.length > 0;
  const choicesH = hasChoices ? 42 : 0;           // 面板内按钮区高度
  const choicesGapTop = hasChoices ? 8 : 0;       // 正文与按钮区之间的间距

  // 名称
  ctx.fillStyle = '#ffffff';
  ctx.font = '18px sans-serif';
  const name = String(item.name || '');
  ctx.fillText(name, textX, textY + 18);

  // 多行正文（扣掉按钮区高度）
  ctx.fillStyle = COLORS.text || '#d9e2ef';
  ctx.font = '15px sans-serif';
  const lineHeight = 22;
  const usableH = panelH - textPad * 2 - 28 - (choicesH + choicesGapTop);
  const maxLines = Math.max(0, Math.floor(usableH / lineHeight));
  const lines = wrapTextByWidth(ctx, String(item.text || ''), textMaxW);
  for (let i = 0; i < Math.min(maxLines, lines.length); i++) {
    ctx.fillText(lines[i], textX, textY + 40 + i * lineHeight);
  }

  // 底部：继续提示 或 选项
  d.choiceRects = null;
  if (!hasChoices) {
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#9fb4d9';
    const hint = '点击继续 ▶';
    const hw = ctx.measureText(hint).width;
    ctx.fillText(hint, panelX + panelW - textPad - hw, panelY + panelH - textPad);
  } else {
    const areaX = textX;
    const areaW = textMaxW;
    const areaY = panelY + panelH - textPad - choicesH;

    // 计算按钮尺寸并水平居中排布
    ctx.font = '15px sans-serif';
    const gap = 12;
    const btns = item.choices.map(c => {
      const tw = ctx.measureText(String(c.text || '')).width;
      return { w: Math.max(80, tw + 28), h: 34, text: String(c.text || '') };
    });
    const totalW = btns.reduce((s, b) => s + b.w, 0) + gap * (btns.length - 1);
    let x = Math.max(areaX, areaX + (areaW - totalW) / 2);
    const y = areaY + (choicesH - 34) / 2;

    d.choiceRects = [];
    btns.forEach((b, i) => {
      // 背板
      drawRoundedRect(ctx, x, y, b.w, b.h, 8);
      ctx.fillStyle = '#2a4a6b';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#69b1ff88';
      ctx.stroke();
      // 文本
      ctx.fillStyle = '#eaf4ff';
      const tw = ctx.measureText(b.text).width;
      ctx.fillText(b.text, x + (b.w - tw) / 2, y + b.h / 2 + 5);

      d.choiceRects.push({ x, y, w: b.w, h: b.h, index: i });
      x += b.w + gap;
    });

    // 左下角“请选择”小提示（在面板内）
    ctx.font = '12px sans-serif';
    ctx.fillStyle = '#9fb4d9';
    ctx.fillText('请选择', areaX, panelY + panelH - 6);
  }

  ctx.restore();
}


// 帧循环
const now = () => Date.now();
let raf = globalThis.requestAnimationFrame || (fn => setTimeout(fn, 16));
let caf = globalThis.cancelAnimationFrame || (id => clearTimeout(id));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const len = (x, y) => Math.hypot(x, y);

// 颜色与样式
const COLORS = {
  bg: '#0F3D3A',
  border: '#5c6f91',
  player: ['#ffd166', '#06d6a0', '#118ab2'], // 悟空、八戒、沙僧
  tangseng: '#A0522D',
  enemy: ['#ef476f', '#f78c6b', '#c44536', '#dd6e42'],
  hpGreen: '#35D07F',
  hpBack: '#333333',
  healWell: 'rgba(255,255,255,0.30)',    // 更偏白的半透明填充（白多灰少）
  healWellStroke: '#ffffff',              // 纯白描边，提升通透感
  goal: 'rgba(255,255,255,0.12)',
  goalStroke: '#ffffff',
  select: '#ffee88',
  dragLine: '#ffee88',
  uiButton: '#1f3b5b',
  uiButtonText: '#ffffff',
  text: '#d9e2ef'
};

// 对话 UI 参数
const DIALOG_UI = {
  overlapPx: 56,
  portraitMaxHeightRatio: 0.96,
  reserveMin: 160,
  reserveMaxFrac: 0.36
};

// 物理参数
const PHYS = {
  wallBounce: 0.9,
  friction: 0.992,
  stopSpeed: 8e-3,
  collisionRestitution: 0.98,
  maxPull: 140,      // 拖拽最大长度（像素）
  powerK: 1.5,       // 力量转换系数（原先较小，现调大到 2.5）
  damageK: 2.5,       // 伤害与相对速度的换算系数（可调）
  minDamage: 1,
  pairHitCooldownMs: 220, // 同一对碰撞的伤害冷却（避免重复结算）
  healPerSec: 8
};

// 神器系统常量
const ARTIFACTS = {
  radius: 8,              // 神器半径（球体半径的一半）
  hitThreshold: 3,        // 被攻击3次后释放神器
  reflectDamageMultiplier: 1.5,  // 反弹伤害倍数
  lightningRange: 2.5,    // 闪电范围（2.5个标准球直径）
  lightningDamage: 25,    // 闪电伤害
  releaseSpeed: 120,      // 神器释放弹射速度
  types: {
    IMMUNITY: 'immunity',    // 免疫反弹神器
    LIGHTNING: 'lightning'   // 闪电AOE神器
  },
  colors: {
    immunity: '#FFD700',     // 金色 - 免疫神器
    lightning: '#9370DB'     // 紫色 - 闪电神器
  }
};

// 神器实体类
class Artifact {
  constructor(type, x, y) {
    this.id = nextId++;
    this.type = type;
    this.x = x;
    this.y = y;
    this.r = ARTIFACTS.radius;
    this.collected = false;
    this.vx = 0;
    this.vy = 0;
    this.pulseTime = 0;
  }
  
  draw(ctx) {
    if (this.collected) return;
    
    // 脉冲效果
    const pulse = 1 + 0.3 * Math.sin(this.pulseTime * 8);
    const glowRadius = this.r * pulse;
    
    ctx.save();
    
    // 外圈光晕
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(this.x, this.y, glowRadius, 0, Math.PI * 2);
    ctx.fillStyle = ARTIFACTS.colors[this.type];
    ctx.fill();
    
    // 核心神器
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.r, 0, Math.PI * 2);
    ctx.fillStyle = ARTIFACTS.colors[this.type];
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    
    // 神器图标
    ctx.fillStyle = '#000000';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    const icon = this.type === ARTIFACTS.types.IMMUNITY ? '⚡' : '⛈';
    ctx.fillText(icon, this.x, this.y + 1);
    
    ctx.restore();
  }
  
  update(dt) {
    if (this.collected) return;
    
    this.pulseTime += dt;
    
    this.x += this.vx * dt * 60;
    this.y += this.vy * dt * 60;
    
    // 摩擦力
    this.vx *= PHYS.friction;
    this.vy *= PHYS.friction;
    
    // 边界反弹
    const l = ARENA.x + this.r, r = ARENA.x + ARENA.w - this.r;
    const t = ARENA.y + this.r, d = ARENA.y + ARENA.h - this.r;
    
    if (this.x < l) { this.x = l; this.vx = -this.vx * PHYS.wallBounce; }
    else if (this.x > r) { this.x = r; this.vx = -this.vx * PHYS.wallBounce; }
    
    if (this.y < t) { this.y = t; this.vy = -this.vy * PHYS.wallBounce; }
    else if (this.y > d) { this.y = d; this.vy = -this.vy * PHYS.wallBounce; }
  }
  
  checkPickup(ball) {
    if (this.collected || !ball.alive) return false;
    
    const dist = Math.hypot(this.x - ball.x, this.y - ball.y);
    return dist <= this.r + ball.r;
  }
}

const RULES = {
  enemyCountFactorMin: 1.5, // 敌人数最小倍数
  enemyCountFactorMax: 3.0, // 敌人数最大倍数
  enemyRetaliateRatio: 0.5,  // 敌人具备反击属性的比例
  // 新增：随通关次数（clears）增长
  enemyCountFactorMinPerClear: 0.12,
  enemyCountFactorMaxPerClear: 0.18,
  enemyRetaliateRatioPerClear: 0.06,
  // 上限（避免增长过快）
  enemyCountFactorMaxCap: 4.0,
  enemyRetaliateRatioCap: 0.95,
  // 妖洞出生与巡逻参数（扩大范围）
  enemyCaveRadiusTiles: 5,       // 出生采样半径（原3 -> 5）
  enemyCavePatrolRadiusTiles: 6, // “归属妖洞”巡逻半径（更大）
  enemySpawnMinSpacing: 34,     // 出生点之间最小间距（像素）
  enemyCaveSpawnAttempts: 400   // 采样尝试次数上限
};
// 场景元素
const ARENA = {
  x: 16, y: 16, w: W - 32, h: H - 32
};

// 相机配置（缩放越大，看得越“近”）
const CAMERA = {
  zoomDefault: 1.35,  // 初始显示局部：1.0=原样，>1 放大（调低）
  zoomDuringAction: 1.5, // 球在动时可稍微更近一点（调低）
  zoomMin: 1.0,
  zoomMax: 2.2,
  followLerp: 0.20,   // 跟随插值强度（0.05~0.3可调）
  holdMs: 900,        // 新增：相机对焦保持时间（毫秒）
  zoomGlobal: 1.0     // 新增：对话期间的全局视图缩放
};

// 新增：请菩萨设置
const PRAY = {
  range: 200,          // 搜索“附近”的最大距离（像素）
  oncePerTurn: true    // 每回合只允许使用一次
};

// 地图细分倍率（>1 表示把每个格子切成 k×k 个小格）
const MAP_SUBDIV = 2;

// 目标区域（把唐僧送到这里即胜利）
const GOAL = {
  x: ARENA.x + ARENA.w - 120,
  y: ARENA.y + ARENA.h - 80,
  w: 100,
  h: 60
};

function goalRect() {
  // 如果地图在 resetGame 中写入了 state.goalRect，则优先使用
  return state.goalRect || GOAL;
}

// 地图字符到地形定义
const TERRAIN = {
  '.': { name: 'road',    color: '#0F3D3A', friction: 0.992 }, // 道路 深蓝绿
  'g': { name: 'grass',   color: '#155E59', friction: 0.990 }, // 草地 稍亮
  'f': { name: 'forest',  color: '#104C48', friction: 0.988 }, // 森林 深一阶
  'm': { name: 'mountain',color: '#1F5E67', friction: 0.986 }, // 山地 偏青蓝
  's': { name: 'shallow', color: '#2BB4B8', friction: 0.985 }, // 浅水 高亮青绿
  'd': { name: 'deep',    color: '#0F6E72', friction: 0.975 }, // 深水 中深青绿
  'y': { name: 'cave',    color: '#000000', friction: 0.965 }, // 妖洞 仍保持黑色以突出
  'w': { name: 'wall',    color: '#1B4F54', friction: 0.992 }, // 墙体 青绿石色
  // 新增机关地形
  'L': { name: 'lava',    color: '#cc3333', friction: 0.985 }, // 地刺熔岩 危险红色
  'O': { name: 'gate',    color: '#8B4513', friction: 0.992 }, // 机关门 棕色（关闭状态）
  'S': { name: 'switch',  color: '#FFD700', friction: 0.992 }, // 开关 金色
  'R': { name: 'rotate',  color: '#8A2BE2', friction: 0.992 }  // 转盘门 紫色
};

// 地图解析：返回网格与出生点
function parseLevelFromText(text) {
  const lines = text.trim().split(/\r?\n/).filter(l => l.trim().length > 0);
  const rows = lines.length;
  const cols = Math.max(...lines.map(l => l.length));
  const grid = [];
  const spawns = { players: [], enemies: [], tang: null, wells: [], goalCells: [] };
  for (let r = 0; r < rows; r++) {
    const row = [];
    const line = lines[r].padEnd(cols, '.');
    for (let c = 0; c < cols; c++) {
      const ch = line[c];
      switch (ch) {
        case '1': spawns.players[0] = { r, c }; row.push('.'); break;
        case '2': spawns.players[1] = { r, c }; row.push('.'); break;
        case '3': spawns.players[2] = { r, c }; row.push('.'); break;
        case 'E': spawns.enemies.push({ r, c }); row.push('.'); break;
        case 'T': spawns.tang = { r, c }; row.push('.'); break;
        case 'H': spawns.wells.push({ r, c }); row.push('.'); break;
        case 'G': spawns.goalCells.push({ r, c }); row.push('.'); break; // 新增：目标区小区域
        default: row.push(TERRAIN[ch] ? ch : '.'); break;
      }
    }
    grid.push(row);
  }
  return { grid, rows, cols, spawns };
}

// 细分关卡网格：把每个瓦片放大为 k×k，并将出生点/目标等同步放大
function upscaleLevel(level, k) {
  if (!k || k <= 1) return level;
  const { grid, rows, cols, spawns } = level;
  const newRows = rows * k;
  const newCols = cols * k;
  const newGrid = Array.from({ length: newRows }, () => Array(newCols).fill('.'));

  // 按块复制每个瓦片到 k×k 小格
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = grid[r][c];
      for (let dr = 0; dr < k; dr++) {
        for (let dc = 0; dc < k; dc++) {
          newGrid[r * k + dr][c * k + dc] = ch;
        }
      }
    }
  }

  // 出生点放在对应放大块的中心
  const centerOf = (rc) => rc ? { r: rc.r * k + Math.floor(k / 2), c: rc.c * k + Math.floor(k / 2) } : null;

  const newSpawns = {
    players: (spawns.players || []).map(centerOf),
    enemies: (spawns.enemies || []).map(centerOf),
    tang: centerOf(spawns.tang),
    wells: (spawns.wells || []).map(centerOf),
    goalCells: []
  };

  // 出口区域完整细分（每个 G 变成 k×k 个 G）
  for (const rc of (spawns.goalCells || [])) {
    for (let dr = 0; dr < k; dr++) {
      for (let dc = 0; dc < k; dc++) {
        newSpawns.goalCells.push({ r: rc.r * k + dr, c: rc.c * k + dc });
      }
    }
  }

  return { grid: newGrid, rows: newRows, cols: newCols, spawns: newSpawns };
}

// 将瓦片坐标转换为像素中心点
function tileCenter(rc) {
  const x = ARENA.x + (rc.c + 0.5) * state.tileW;
  const y = ARENA.y + (rc.r + 0.5) * state.tileH;
  return { x, y };
}

// 随机生成治疗井（默认2个）：在右半场、非墙/妖洞处，井之间保留间距，并尽量避开出口区
function generateRandomHealWells(n = 2) {
  const wells = [];
  if (!state.terrainGrid || !state.rows || !state.cols) return wells;

  // 收集右半场可放置的候选格
  const candidates = [];
  const cStart = Math.max(1, Math.floor(state.cols * 0.55));
  const cEnd = Math.max(cStart + 1, state.cols - 2);
  for (let r = 1; r < state.rows - 1; r++) {
    for (let c = cStart; c < cEnd; c++) {
      const ch = state.terrainGrid[r][c];
      if (ch === 'w' || ch === 'y') continue; // 避开墙和妖洞
      candidates.push({ r, c });
    }
  }
  // 打乱候选
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const minDist = 54; // 井间最小距离（像素）
  const R = 22;       // 井半径
  const goal = state.goalRect || null;

  const pointInRect = (x, y, rect) => {
    return rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  };

  for (const rc of candidates) {
    const p = tileCenter(rc);
    // 尽量不落在出口区里
    if (pointInRect(p.x, p.y, goal)) continue;

    // 与已选井保持间距
    let ok = true;
    for (const w of wells) {
      if (Math.hypot(w.x - p.x, w.y - p.y) < minDist) { ok = false; break; }
    }
    if (!ok) continue;

    wells.push({ x: p.x, y: p.y, r: R });
    if (wells.length >= n) break;
  }
  return wells;
}

// 查询某个像素位置对应的地形字符
function terrainCodeAt(x, y) {
  if (!state.terrainGrid) return '.';
  const c = Math.floor((x - ARENA.x) / state.tileW);
  const r = Math.floor((y - ARENA.y) / state.tileH);
  if (r < 0 || c < 0 || r >= state.rows || c >= state.cols) return '.';
  return state.terrainGrid[r][c];
}

// 根据球与地形返回有效摩擦（乘子越接近1越滑）
function terrainFrictionFor(ball, x, y) {
  const ch = terrainCodeAt(x, y);
  const base = (TERRAIN[ch]?.friction) ?? PHYS.friction;

  // 妖洞：我方高摩擦（更粘），敌方不受影响（用全局默认摩擦）
  if (ch === 'y') {
    if (ball.team === 'enemy') {
      return PHYS.friction;
    }
    // 我方（玩家+唐僧）在妖洞更粘：取地形与阈值的较小值
    return Math.min(base, 0.965);
  }

  // 角色特性：八戒水路、悟空山地更滑
  if (ball.name?.includes('八戒') && (ch === 's' || ch === 'd')) {
    return Math.max(base, 0.996);
  }
  if (ball.name?.includes('悟空') && ch === 'm') {
    return Math.max(base, 0.996);
  }
  return base;
}

// 尝试从 URL 加载文本地图；失败则不抛错
async function loadLevelFromUrl(url) {
  try {
    const isHttp = (typeof window !== 'undefined'
      && window.location
      && /^https?:/.test(window.location.protocol));
    if (!isHttp) {
      // 非 http/https（例如 file://）下，直接跳过外部地图加载
      return false;
    }
    if (typeof window !== 'undefined' && window.fetch) {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error('http ' + res.status);
      const txt = await res.text();
      let lvl = parseLevelFromText(txt);
      // 新增：按 MAP_SUBDIV 细分地图
      lvl = upscaleLevel(lvl, MAP_SUBDIV);
      state.terrainGrid = lvl.grid;
      state.rows = lvl.rows;
      state.cols = lvl.cols;
      state.tileW = (ARENA.w) / state.cols;
      state.tileH = (ARENA.h) / state.rows;
      state.spawns = lvl.spawns;
      return true;
    }
  } catch (e) {
    console.warn('[map] load failed:', e);
  }
  return false;
}

// 内置演示地图（当外部文件不可用时使用）
const DEMO_MAP = `
....yy..........
.1..gyff....m..E
.....gyf..mmmmm.
..g..gyf..m..H..
..g....f..m.....
..s..2..f.m..E..
..s....d..m..H..
..s..3..d.m.....
..s..y...d..T.GG
................
`;
// 补血井（多个，靠近妖怪阵营，仅容纳一颗珠子）
const HEAL_WELLS = [
  { x: ARENA.x + ARENA.w - 160, y: ARENA.y + 140, r: 22 },
  { x: ARENA.x + ARENA.w - 100, y: ARENA.y + 220, r: 22 },
  { x: ARENA.x + ARENA.w - 220, y: ARENA.y + 200, r: 22 }
];

// 在球内绘制头像（若有），否则回退到文字
function drawBallAvatar(ctx, b) {
  const src = b.avatarSrc;
  if (!src) return;
  const img = AVATAR_CACHE.get(src);
  if (!img) { requestAvatar(src); return; }

  const iw = img.width || img.naturalWidth || 0;
  const ih = img.height || img.naturalHeight || 0;
  if (!iw || !ih) return;

  // cover 方案：按球直径稍大一点贴图，居中裁切
  const size = b.r * 1.8;
  const scale = Math.max(size / iw, size / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const dx = b.x - dw / 2;
  const dy = b.y - dh / 2;

  ctx.save();
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
  ctx.clip();
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

// 实体 - 球
let nextId = 1;
class Ball {
  constructor(opts) {
    this.id = nextId++;
    this.name = opts.name || '球';
    this.team = opts.team; // 'player' | 'enemy' | 'tangseng'
    this.selectable = !!opts.selectable;
    this.retaliate = !!opts.retaliate; // 敌方是否反击
    this.color = opts.color || '#aaa';
    this.avatarSrc = opts.avatarSrc || null;
    this.r = opts.r || 16;
    this.m = opts.m || this.r * this.r * 0.02;

    this.maxHp = opts.maxHp ?? 100;
    this.hp = opts.hp ?? this.maxHp;

    this.x = opts.x; this.y = opts.y;
    this.vx = 0; this.vy = 0;
    this.alive = true;
    this.movedThisTurn = false; // 新增：本回合是否已主动移动
    this.caveHome = opts.caveHome || null; // 归属妖洞（若为敌人）

    // 新增：神器属性
    this.artifactType = null;       // ARTIFACTS.types.IMMUNITY | ARTIFACTS.types.LIGHTNING | null
    this.artifactActive = false;    // 是否激活
    this.artifactHits = 0;          // 被攻击计数（达到阈值后释放）
  }
  isMoving() {
    return Math.hypot(this.vx, this.vy) > PHYS.stopSpeed;
  }
  applyImpulse(ix, iy) {
    this.vx += ix / this.m;
    this.vy += iy / this.m;
  }
  heal(dt) {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + PHYS.healPerSec * dt);
  }
  damage(dmg) {
    if (!this.alive) return;
    this.hp -= dmg;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      // 新增：死亡特效（鬼魂）
      state.effects && state.effects.push({
        type: 'ghost',
        x: this.x,
        y: this.y,
        r: this.r,
        t0: now(),
        life: 600 // 毫秒，持续时间
      });
    }
  }
}

// 游戏状态
const state = {
  balls: [],
  artifacts: [],         // 神器数组
  currentTurn: 'player', // 'player' | 'ai' | 'end'
  turnCount: 0,          // 新增：累计回合数（每次开始 player 或 ai 回合 +1）
  clears: 0,             // 新增：已通关次数（胜利后 +1，用于提升难度）
  // 新增：机关状态追踪
  mechanisms: {
    gates: new Map(),     // 机关门状态 Map<位置key, {open: boolean}>
    switches: new Map(),  // 开关状态 Map<位置key, {activated: boolean}>
    rotateDoors: new Map() // 转盘门状态 Map<位置key, {open: boolean, lastToggle: number}>
  },
  dragging: false,
  dragBall: null,
  dragStart: { x: 0, y: 0 },
  dragPos: { x: 0, y: 0 },
  lastTime: now(),
  inAction: false, // 有球在动时，为 true
  pairHitAt: new Map(), // 碰撞冷却
  buttonEnd: { x: ARENA.x + ARENA.w - 120, y: ARENA.y + 20, w: 100, h: 40 },
  // 新增：“请菩萨”按钮与回合内使用标志
  buttonPray: { x: ARENA.x + ARENA.w - 240, y: ARENA.y + 20, w: 100, h: 40 },
  prayUsedGame: false,
  msg: '',
  waitAIShot: false,
  tangLocked: true, // 新增：唐僧初始被关着
  // 地图/地形
  terrainGrid: null,
  rows: 0,
  cols: 0,
  tileW: 32,
  tileH: 32,
  healWells: [],
  spawns: null,
  dialog: {           // 对话插件状态
    active: false,
    items: [],        // { name, text, avatarSrc, side?, choices?: {text, next?: items[]}[] }[]
    idx: 0,
    imgCache: new Map(),
    onComplete: null, // 对话完成回调
    choiceRects: null // 当前对白项的选项按钮区域，用于命中检测
  },
  camera: {
    // 相机初始居中于场地，缩放为默认值（加夹取）
    x: ARENA.x + ARENA.w / 2,
    y: ARENA.y + ARENA.h / 2,
    zoom: Math.max(CAMERA.zoomMin, Math.min(CAMERA.zoomMax, CAMERA.zoomDefault))
  },
  // 新增：相机对焦保持
  cameraFocus: null,
  // 新增：临时特效容器
  effects: [],

  // 新增：关卡信息与覆盖层（初始值）
  levelInfo: {
    name: '黄凤岭',
    next: '请提供下一关名'
  },
  overlay: {
    levelIntro: true,  // 进入第一关时显示开始页
    levelClear: false  // 通关后显示通关页
  }
};

// 初始化布局
function resetGame() {
  nextId = 1;
  state.balls = [];
  state.pairHitAt.clear();
  state.msg = '';
  state.tangLocked = true;
  state.waitAIShot = false;
  state.effects = [];
  state.prayUsedGame = false; // 新增：每局开始时重置“请菩萨”使用次数

  // 新增：重置机关状态
  state.mechanisms.gates.clear();
  state.mechanisms.switches.clear();
  state.mechanisms.rotateDoors.clear();

  // 如果没有地图，尝试加载内置 DEMO_MAP
  if (!state.terrainGrid) {
    const lvl = parseLevelFromText(DEMO_MAP);
    state.terrainGrid = lvl.grid;
    state.rows = lvl.rows;
    state.cols = lvl.cols;
    state.tileW = (ARENA.w) / state.cols;
    state.tileH = (ARENA.h) / state.rows;
    state.spawns = lvl.spawns;
  }

  // 基于地图中的 G 单元格计算“出口”矩形（若无 G，保持默认 GOAL）
  state.goalRect = null;
  if (state.spawns?.goalCells?.length) {
    let minR = Infinity, minC = Infinity, maxR = -1, maxC = -1;
    for (const rc of state.spawns.goalCells) {
      if (rc.r < minR) minR = rc.r;
      if (rc.c < minC) minC = rc.c;
      if (rc.r > maxR) maxR = rc.r;
      if (rc.c > maxC) maxC = rc.c;
    }
    const x0 = ARENA.x + minC * state.tileW;
    const y0 = ARENA.y + minR * state.tileH;
    const w = (maxC - minC + 1) * state.tileW;
    const h = (maxR - minR + 1) * state.tileH;

    // 让出口矩形在对应格子内略微内缩，避免贴边难以入内
    const shrink = 0.12;
    state.goalRect = {
      x: x0 + w * shrink,
      y: y0 + h * shrink,
      w: w * (1 - 2 * shrink),
      h: h * (1 - 2 * shrink)
    };
  }

  // 玩家三人（1,2,3）或默认左侧阵列
  const P0 = { x: ARENA.x + 80, y: ARENA.y + ARENA.h - 140 };
  const spacing = 46;
  const playerData = [
    { name: '悟空', color: COLORS.player[0], r: 18, maxHp: 100, avatarSrc: 'images/icons/icon-test.svg' },
    { name: '八戒', color: COLORS.player[1], r: 20, maxHp: 120, avatarSrc: 'images/icons/-boar-.svg' },
    { name: '沙僧', color: COLORS.player[2], r: 18, maxHp: 110, avatarSrc: 'images/icons/bald-man-face-with-beard-and-sunglasses.svg' }
  ];
  playerData.forEach((pd, i) => {
    let pos;
    if (state.spawns?.players?.[i]) {
      const c = tileCenter(state.spawns.players[i]);
      pos = { x: c.x, y: c.y };
    } else {
      pos = { x: P0.x + i * spacing, y: P0.y + (i % 2) * spacing * 0.6 };
    }
    state.balls.push(new Ball({
      ...pd,
      team: 'player',
      selectable: true,
      x: pos.x, y: pos.y
    }));
  });

  // 唐僧：T 或默认右上
  let tsPos = { x: ARENA.x + ARENA.w - 140, y: ARENA.y + 100 };
  if (state.spawns?.tang) tsPos = tileCenter(state.spawns.tang);
  const ts = new Ball({
    name: '唐僧',
    team: 'tangseng',
    selectable: false,
    color: COLORS.tangseng,
    r: 16, maxHp: 120,
    x: tsPos.x, y: tsPos.y,
    avatarSrc: 'images/icons/gufeng_guzhuang_tangseng.svg'
  });
  state.balls.push(ts);

  // 设定治疗井（使用预设列表）
  state.healWells = HEAL_WELLS.map(x => ({ ...x }));

  // 新增：初始化神器（免疫、闪电）在安全位置
  state.artifacts = [];
  state.artifacts.push(new Artifact(ARTIFACTS.types.IMMUNITY, ARENA.x + 140, ARENA.y + 140));
  state.artifacts.push(new Artifact(ARTIFACTS.types.LIGHTNING, ARENA.x + ARENA.w - 220, ARENA.y + ARENA.h - 140));

  // 敌人数量：一般为我方的 1.5~3 倍；若地图 E 点更多，则至少等于地图数量
  const playerCount = state.balls.filter(b => b.team === 'player').length;
  
  // 新增：难度随通关次数增长
  const clears = state.clears || 0;
  let minF = RULES.enemyCountFactorMin + clears * RULES.enemyCountFactorMinPerClear;
  let maxF = RULES.enemyCountFactorMax + clears * RULES.enemyCountFactorMaxPerClear;
  const capF = (RULES.enemyCountFactorMaxCap ?? Infinity);
  minF = Math.min(minF, capF);
  maxF = Math.min(maxF, capF);
  if (maxF <= minF) maxF = minF + 0.1; // 保证范围有效
  
  const factor = minF + Math.random() * (maxF - minF);
  let desiredCount = Math.round(playerCount * factor);
  const mapEnemySpawns = state.spawns?.enemies || [];
  if (mapEnemySpawns.length > desiredCount) desiredCount = mapEnemySpawns.length;

  // 敌人出生点生成：优先妖洞(y)内采样，其次地图E点，最后右半场兜底
  const enemySpawnPositions = [];
  const minSpacing = RULES.enemySpawnMinSpacing ?? 34;
  const attemptsMax = RULES.enemyCaveSpawnAttempts ?? 400;

  // 收集妖洞(y)单元格
  const yCells = [];
  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      if (state.terrainGrid[r][c] === 'y') yCells.push({ r, c });
    }
  }

  const G = goalRect();

  // 1) 优先在妖洞区域随机采样
  if (yCells.length > 0) {
    let attempts = 0;
    while (enemySpawnPositions.length < desiredCount && attempts < attemptsMax) {
      attempts++;
      const cell = yCells[Math.floor(Math.random() * yCells.length)];
      const x0 = ARENA.x + cell.c * state.tileW;
      const y0 = ARENA.y + cell.r * state.tileH;
      // 在该瓦片内随机一个点
      const pos = {
        x: x0 + Math.random() * state.tileW,
        y: y0 + Math.random() * state.tileH
      };
      // 不落在目标区，且与已有出生点保持最小间距
      if (inRect(pos.x, pos.y, G)) continue;
      const ok = enemySpawnPositions.every(p => Math.hypot(p.x - pos.x, p.y - pos.y) >= minSpacing);
      if (ok) enemySpawnPositions.push(pos);
    }
  }

  // 2) 其次使用地图 E 的指定位置填充
  if (enemySpawnPositions.length < desiredCount && mapEnemySpawns.length > 0) {
    for (const rc of mapEnemySpawns) {
      const pos = tileCenter(rc);
      if (inRect(pos.x, pos.y, G)) continue;
      const ok = enemySpawnPositions.every(p => Math.hypot(p.x - pos.x, p.y - pos.y) >= minSpacing);
      if (ok) {
        enemySpawnPositions.push(pos);
        if (enemySpawnPositions.length >= desiredCount) break;
      }
    }
  }

  // 3) 兜底：在右半场随机分布，尽量分散
  if (enemySpawnPositions.length < desiredCount) {
    let attempts = 0;
    while (enemySpawnPositions.length < desiredCount && attempts < attemptsMax) {
      attempts++;
      const x = ARENA.x + ARENA.w * (0.55 + Math.random() * 0.45);
      const y = ARENA.y + 40 + Math.random() * (ARENA.h - 80);
      const pos = { x, y };
      if (inRect(pos.x, pos.y, G)) continue;
      const ok = enemySpawnPositions.every(p => Math.hypot(p.x - pos.x, p.y - pos.y) >= minSpacing);
      if (ok) enemySpawnPositions.push(pos);
    }
  }

  // 生成敌人（反击比例随 clears 增长），并绑定“妖洞归属区域”
  const retaliateRatioCap = RULES.enemyRetaliateRatioCap ?? 0.95;
  const retaliateRatio = Math.min(
    RULES.enemyRetaliateRatio + clears * RULES.enemyRetaliateRatioPerClear,
    retaliateRatioCap
  );

  // 预扫描：E 的像素中心以及“归属巡逻半径”
  const caveCentersFromE = (state.spawns?.enemies || []).map(rc => tileCenter(rc));
  const patrolRadiusPx = (RULES.enemyCavePatrolRadiusTiles ?? RULES.enemyCaveRadiusTiles) * state.tileW;
  const nearestCenter = (centers, pos) => {
    if (!centers || centers.length === 0) return null;
    let best = null, bd = Infinity;
    for (const c of centers) {
      const cx = c.x ?? (ARENA.x + (c.c + 0.5) * state.tileW);
      const cy = c.y ?? (ARENA.y + (c.r + 0.5) * state.tileH);
      const d = Math.hypot(cx - pos.x, cy - pos.y);
      if (d < bd) { bd = d; best = { x: cx, y: cy }; }
    }
    return best;
  };

  for (let i = 0; i < desiredCount; i++) {
    const pos = enemySpawnPositions[i];

    // 计算该敌人的“归属妖洞”中心：优先最近的 y 地形，其次最近的 E，最后无
    const yCenters = yCells.map(rc => tileCenter(rc));
    const homeCenter = nearestCenter(yCenters, pos) || nearestCenter(caveCentersFromE, pos) || null;
    const caveHome = homeCenter ? { x: homeCenter.x, y: homeCenter.y, r: patrolRadiusPx } : null;

    const retaliate = (Math.random() < retaliateRatio);
    state.balls.push(new Ball({
      name: `妖${i + 1}`,
      team: 'enemy',
      selectable: false,
      retaliate,
      color: COLORS.enemy[i % COLORS.enemy.length],
      r: 18,
      maxHp: retaliate ? 100 : 60,
      x: pos.x,
      y: pos.y,
      caveHome, // 绑定妖洞归属区域
      avatarSrc: retaliate ? 'images/icons/a-1f479.svg' : 'images/icons/mohangkuMOOOK-emo.svg'
    }));
  }

  // 预加载所有头像（异步，首帧未加载会回退到文字）
  const uniqueSrcs = Array.from(new Set(state.balls.map(b => b.avatarSrc).filter(Boolean)));
  uniqueSrcs.forEach(requestAvatar);

  // 注意：一定要在所有 state.balls.push(...) 完成后再开启玩家回合
  startTurn('player');
}

// 工具：判定是否在矩形内
function inRect(x, y, r) {
  return (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
}

// 工具：判定是否在圆内
function inCircle(x, y, c) {
  return Math.hypot(x - c.x, y - c.y) <= c.r;
}

// 物理：边界反弹
function wallBounce(b) {
  const l = ARENA.x + b.r, r = ARENA.x + ARENA.w - b.r;
  const t = ARENA.y + b.r, d = ARENA.y + ARENA.h - b.r;

  if (b.x < l) { b.x = l; b.vx = -b.vx * PHYS.wallBounce; }
  else if (b.x > r) { b.x = r; b.vx = -b.vx * PHYS.wallBounce; }

  if (b.y < t) { b.y = t; b.vy = -b.vy * PHYS.wallBounce; }
  else if (b.y > d) { b.y = d; b.vy = -b.vy * PHYS.wallBounce; }
}

// 球与“墙(w)”瓦片的碰撞分离与速度修正
function collideBallWithSolidTiles(b) {
  if (!state.terrainGrid) return;

  const r = b.r;
  const minCol = Math.max(0, Math.floor((b.x - r - ARENA.x) / state.tileW));
  const maxCol = Math.min(state.cols - 1, Math.floor((b.x + r - ARENA.x) / state.tileW));
  const minRow = Math.max(0, Math.floor((b.y - r - ARENA.y) / state.tileH));
  const maxRow = Math.min(state.rows - 1, Math.floor((b.y + r - ARENA.y) / state.tileH));

  // 对可能重叠的固体瓦片（墙/关闭的机关门/关闭的转盘门）逐一分离（可多次小步修正，降低穿透）
  for (let pass = 0; pass < 2; pass++) {
    let corrected = false;
    for (let rr = minRow; rr <= maxRow; rr++) {
      for (let cc = minCol; cc <= maxCol; cc++) {
        const ch = state.terrainGrid[rr][cc];

        // 判定该瓦片是否为“固体”（墙 or 关闭的门/转盘门）
        let solid = false;
        if (ch === 'w') {
          solid = true;
        } else if (ch === 'O') {
          const key = `${rr},${cc}`;
          const gateState = (state.mechanisms && state.mechanisms.gates) ? state.mechanisms.gates.get(key) : null;
          solid = !(gateState && gateState.open);
        } else if (ch === 'R') {
          const key = `${rr},${cc}`;
          const doorState = (state.mechanisms && state.mechanisms.rotateDoors) ? state.mechanisms.rotateDoors.get(key) : null;
          solid = !(doorState && doorState.open);
        }
        if (!solid) continue;

        const rx = ARENA.x + cc * state.tileW;
        const ry = ARENA.y + rr * state.tileH;
        const rw = state.tileW;
        const rh = state.tileH;

        // 计算圆-矩形最近点
        const nx = Math.max(rx, Math.min(b.x, rx + rw));
        const ny = Math.max(ry, Math.min(b.y, ry + rh));
        let dx = b.x - nx;
        let dy = b.y - ny;
        let dist2 = dx * dx + dy * dy;
        const r2 = r * r;

        if (dist2 >= r2) {
          // 特例：若圆心在矩形内部，最近点等于圆心，dx=dy=0
          if (!(b.x > rx && b.x < rx + rw && b.y > ry && b.y < ry + rh)) continue;
          // 圆心在矩形内部：沿最近边推出去
          const left = b.x - rx;
          const right = (rx + rw) - b.x;
          const top = b.y - ry;
          const bottom = (ry + rh) - b.y;

          const minOverlap = Math.min(left, right, top, bottom);
          let nxn = 0, nyn = 0, push = 0;
          if (minOverlap === left) { nxn = -1; nyn = 0; push = r + left; }
          else if (minOverlap === right) { nxn = 1; nyn = 0; push = r + right; }
          else if (minOverlap === top) { nxn = 0; nyn = -1; push = r + top; }
          else { nxn = 0; nyn = 1; push = r + bottom; }

          b.x += nxn * push;
          b.y += nyn * push;

          // 去除法线方向上的速度分量（不反弹，避免颤动）
          const vn = b.vx * nxn + b.vy * nyn;
          if (vn < 0) {
            b.vx -= vn * nxn;
            b.vy -= vn * nyn;
          }
          corrected = true;
        } else {
          // 角/边重叠：沿法线推出去
          const dist = Math.sqrt(dist2) || 1e-6;
          const nxn = dx / dist;
          const nyn = dy / dist;
          const push = r - dist;

          b.x += nxn * push;
          b.y += nyn * push;

          const vn = b.vx * nxn + b.vy * nyn;
          if (vn < 0) {
            b.vx -= vn * nxn;
            b.vy -= vn * nyn;
          }
          corrected = true;
        }
      }
    }
    if (!corrected) break;
  }
}

// 物理：圆圆碰撞 + 分离 + 速度更新（近似弹性）
function resolveCollision(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = a.r + b.r;
  if (dist <= 0 || dist >= minDist) return null;

  // 分离
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = minDist - dist;
  const totalM = a.m + b.m;
  const moveA = overlap * (b.m / totalM);
  const moveB = overlap * (a.m / totalM);

  a.x -= nx * moveA;
  a.y -= ny * moveA;
  b.x += nx * moveB;
  b.y += ny * moveB;

  // 相对速度
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const relVelAlongNormal = rvx * nx + rvy * ny;
  if (relVelAlongNormal > 0) return { 
    relSpeed: Math.abs(relVelAlongNormal),
    nx: nx,
    ny: ny 
  };

  // 弹性碰撞（法向分量交换）
  const e = PHYS.collisionRestitution;
  const j = -(1 + e) * relVelAlongNormal / (1 / a.m + 1 / b.m);

  const ix = j * nx;
  const iy = j * ny;

  a.vx -= ix / a.m;
  a.vy -= iy / a.m;
  b.vx += ix / b.m;
  b.vy += iy / b.m;

  return { 
    relSpeed: Math.abs(relVelAlongNormal),
    nx: nx,
    ny: ny 
  };
}

// 碰撞伤害（同阵营不掉血；敌方有反击属性会反伤）
function applyHitDamage(a, b, relSpeed, col) {
  if (!a.alive || !b.alive) return;

  const sameTeam = (a.team === b.team) || (a.team === 'player' && b.team === 'tangseng') || (a.team === 'tangseng' && b.team === 'player');
  if (sameTeam) return;

  const dmg = Math.max(PHYS.minDamage, Math.round(relSpeed * PHYS.damageK));

  // a撞b 与 b撞a 同时触发一次：用配对冷却避免重复
  const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
  const t = now();
  const last = state.pairHitAt.get(key) || 0;
  if (t - last < PHYS.pairHitCooldownMs) return;
  state.pairHitAt.set(key, t);

  // 工具函数：释放神器（掉落并弹射）
  function releaseArtifactFrom(defender, fromAttacker) {
    const ttype = defender.artifactType;
    if (!ttype) return;
    defender.artifactActive = false;
    defender.artifactType = null;
    defender.artifactHits = 0;
    const drop = new Artifact(ttype, defender.x, defender.y);
    // 弹射方向：从攻击者指向防守者（若无攻击者或 col，可用位置差向量）
    let nx = 0, ny = -1; // 兜底一个方向
    if (col && typeof col.nx === 'number' && typeof col.ny === 'number') {
      nx = col.nx; ny = col.ny;
    } else if (fromAttacker) {
      const dx = defender.x - fromAttacker.x;
      const dy = defender.y - fromAttacker.y;
      const len = Math.hypot(dx, dy) || 1;
      nx = dx / len; ny = dy / len;
    }
    drop.vx = nx * ARTIFACTS.releaseSpeed;
    drop.vy = ny * ARTIFACTS.releaseSpeed;
    state.artifacts.push(drop);
  }

  // 依据“当前回合”决定主伤害方向
  const isAllied = (x) => (x.team === 'player' || x.team === 'tangseng');
  const isEnemy = (x) => x.team === 'enemy';

  if (state.currentTurn === 'player' || state.currentTurn === 'ai') {
    const attackerIsPlayer = (state.currentTurn === 'player');

    const attacker = (attackerIsPlayer
      ? (isAllied(a) ? a : (isAllied(b) ? b : null))
      : (isEnemy(a) ? a : (isEnemy(b) ? b : null)));

    const defender = (attackerIsPlayer
      ? (isEnemy(a) ? a : (isEnemy(b) ? b : null))
      : (isAllied(a) ? a : (isAllied(b) ? b : null)));

    if (!attacker || !defender) return;

    // 单次对唐僧伤害上限（锁定时更低）
    let dmgEff = dmg;
    if (defender.team === 'tangseng') {
      const cap = state.tangLocked ? 18 : 35;
      dmgEff = Math.min(dmgEff, cap);
    }

    // 新增：神器处理（只在“防守方”承伤时触发）
    let skipDefenderDamage = false;

    if (defender.artifactActive && defender.artifactType) {
      // 计数（被攻击次数）
      defender.artifactHits = (defender.artifactHits || 0) + 1;

      if (defender.artifactType === ARTIFACTS.types.IMMUNITY) {
        // 免疫伤害与反弹
        skipDefenderDamage = true;
        const reflect = Math.round(dmgEff * ARTIFACTS.reflectDamageMultiplier);
        attacker.damage(Math.max(PHYS.minDamage, reflect));
      }

      // 达到阈值，释放神器（掉落为场景物体）
      if (defender.artifactHits >= ARTIFACTS.hitThreshold) {
        releaseArtifactFrom(defender, attacker);
      }
    }

    // 正常承伤（若未被免疫）
    if (!skipDefenderDamage) {
      defender.damage(dmgEff);
    }

    // 敌方有反击时，攻击方再承受一半反伤（保留原有规则）
    if (defender.team === 'enemy' && defender.retaliate) {
      attacker.damage(Math.floor(dmgEff / 2));
    }
    return;
  }

  // 回退：若处于非“player/ai”状态
  const speedA = Math.hypot(a.vx, a.vy);
  const speedB = Math.hypot(b.vx, b.vy);
  const attacker = (speedA >= speedB) ? a : b;
  const defender = (attacker === a) ? b : a;

  let dmgEff = dmg;
  if (defender.team === 'tangseng') {
    const cap = state.tangLocked ? 18 : 35;
    dmgEff = Math.min(dmgEff, cap);
  }

  // 新增：神器处理（回退分支同样适用）
  let skipDefenderDamage = false;

  if (defender.artifactActive && defender.artifactType) {
    defender.artifactHits = (defender.artifactHits || 0) + 1;

    if (defender.artifactType === ARTIFACTS.types.IMMUNITY) {
      skipDefenderDamage = true;
      const reflect = Math.round(dmgEff * ARTIFACTS.reflectDamageMultiplier);
      attacker.damage(Math.max(PHYS.minDamage, reflect));
    }

    if (defender.artifactHits >= ARTIFACTS.hitThreshold) {
      releaseArtifactFrom(defender, attacker);
    }
  }

  if (!skipDefenderDamage) {
    defender.damage(dmgEff);
  }
  if (defender.team === 'enemy' && defender.retaliate) {
    attacker.damage(Math.floor(dmgEff / 2));
  }
}

// 更新
function update(dt) {
  state.inAction = false;

  // 速度积分 & 摩擦
  for (const b of state.balls) {
    if (!b.alive) continue;
    b.x += b.vx * dt * 60;
    b.y += b.vy * dt * 60;
    const f = terrainFrictionFor(b, b.x, b.y);
    b.vx *= f;
    b.vy *= f;

    // 新增：与“墙(w)”瓦片的阻挡分离
    collideBallWithSolidTiles(b);

    wallBounce(b);

    if (Math.hypot(b.vx, b.vy) > PHYS.stopSpeed) {
      state.inAction = true;
    }
  }

  // 圆圆碰撞（O(n^2)）
  for (let i = 0; i < state.balls.length; i++) {
    const a = state.balls[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < state.balls.length; j++) {
      const b = state.balls[j];
      if (!b.alive) continue;
      const col = resolveCollision(a, b);
      if (col) applyHitDamage(a, b, col.relSpeed, col);
    }
  }

  // 补血井
  for (const b of state.balls) {
    if (!b.alive) continue;
    if ((state.healWells || []).some(w => inCircle(b.x, b.y, w))) {
      b.heal(dt);
    }
  }

  // 新增：神器更新与拾取
  if (Array.isArray(state.artifacts)) {
    // 更新神器运动
    for (const af of state.artifacts) {
      af.update(dt);
    }
    // 拾取检测：任意活着的球体接触未被拾取的神器
    for (const af of state.artifacts) {
      if (af.collected) continue;
      for (const b of state.balls) {
        if (!b.alive) continue;
        if (af.checkPickup(b)) {
          af.collected = true;
          b.artifactType = af.type;
          b.artifactActive = true;
          b.artifactHits = 0;
          // 可选：拾取闪光特效（复用现有效果系统的话可在此加入）
          break;
        }
      }
    }
  }

  // 解锁判定：玩家任一珠子与唐僧接触则解锁（之后 AI 才会攻击唐僧）
  const tang = state.balls.find(b => b.team === 'tangseng');
  if (state.tangLocked && tang && tang.alive) {
    const anyTouch = state.balls.some(pb =>
      pb.alive && pb.team === 'player' &&
      Math.hypot(pb.x - tang.x, pb.y - tang.y) <= pb.r + tang.r + 0.5
    );
    if (anyTouch) {
      state.tangLocked = false;
    }
  }

  // 新：相机跟随当前回合还能动的球（加入对焦保持）
  {
    // 对话期间：固定观看全局视图（场地中心、全局缩放）
    if (state.dialog && state.dialog.active) {
      const targetZoom = clamp(CAMERA.zoomGlobal, CAMERA.zoomMin, CAMERA.zoomMax);
      const s = 1 - Math.pow(1 - CAMERA.followLerp, dt * 60);

      const centerX = ARENA.x + ARENA.w / 2;
      const centerY = ARENA.y + ARENA.h / 2;

      const nextZoom = state.camera.zoom + (targetZoom - state.camera.zoom) * s;
      const halfW = (ARENA.w / 2) / nextZoom;
      const halfH = (ARENA.h / 2) / nextZoom;

      let nx = state.camera.x + (centerX - state.camera.x) * s;
      let ny = state.camera.y + (centerY - state.camera.y) * s;

      nx = clamp(nx, ARENA.x + halfW, ARENA.x + ARENA.w - halfW);
      ny = clamp(ny, ARENA.y + halfH, ARENA.y + ARENA.h - halfH);

      state.camera.x = nx;
      state.camera.y = ny;
      state.camera.zoom = nextZoom;
    } else {
      let targetBall = null;

      // A. 若有对焦保持且未过期，优先该球
      const nowMs = now();
      if (state.cameraFocus && nowMs < state.cameraFocus.until) {
        const focused = state.balls.find(b => b.id === state.cameraFocus.ballId && b.alive);
        if (focused) {
          targetBall = focused;
          // 若还在动，刷新保持时间，避免刚停就切
          const sp = Math.hypot(focused.vx, focused.vy);
          if (sp > PHYS.stopSpeed) {
            state.cameraFocus.until = nowMs + (CAMERA.holdMs || 800);
          }
        } else {
          state.cameraFocus = null; // 失效
        }
      }

      // B. 无保持时，沿用“拖拽球优先 -> 本回合未行动球 -> 动作中同阵营最快球”的规则
      if (!targetBall) {
        if (state.dragBall && state.dragBall.alive) {
          targetBall = state.dragBall;
        } else {
          const team = state.currentTurn;
          const isMyTeam = (b) =>
            (team === 'player' && b.team === 'player') ||
            (team === 'ai' && b.team === 'enemy');

          targetBall = state.balls.find(b => b.alive && isMyTeam(b) && !b.movedThisTurn) || null;

          if (!targetBall && state.inAction) {
            let maxS = 0;
            for (const b of state.balls) {
              if (!b.alive || !isMyTeam(b)) continue;
              const s = Math.hypot(b.vx, b.vy);
              if (s > maxS) { maxS = s; targetBall = b; }
            }
          }
        }
      }

      // 目标点与缩放
      const targetX = targetBall ? targetBall.x : state.camera.x;
      const targetY = targetBall ? targetBall.y : state.camera.y;

      const targetZoom = clamp(
        state.inAction ? CAMERA.zoomDuringAction : CAMERA.zoomDefault,
        CAMERA.zoomMin, CAMERA.zoomMax
      );

      const s = 1 - Math.pow(1 - CAMERA.followLerp, dt * 60);
      const nextZoom = state.camera.zoom + (targetZoom - state.camera.zoom) * s;
      const halfW = (ARENA.w / 2) / nextZoom;
      const halfH = (ARENA.h / 2) / nextZoom;

      let nx = state.camera.x + (targetX - state.camera.x) * s;
      let ny = state.camera.y + (targetY - state.camera.y) * s;

      nx = clamp(nx, ARENA.x + halfW, ARENA.x + ARENA.w - halfW);
      ny = clamp(ny, ARENA.y + halfH, ARENA.y + ARENA.h - halfH);

      state.camera.x = nx;
      state.camera.y = ny;
      state.camera.zoom = nextZoom;
    }
  }

  // 胜负判定（保持你之前的“唐僧到达且玩家全活着才胜利”的逻辑）
  if (!tang || !tang.alive) {
    state.currentTurn = 'end';
    state.msg = '失败：唐僧已阵亡\n点击任意位置重开';
  } else if (inRect(tang.x, tang.y, goalRect())) {
    const allPlayersAlive = state.balls.filter(b => b.team === 'player').every(b => b.alive);
    if (allPlayersAlive) {
      state.currentTurn = 'end';
      // 新增：胜利后通关次数 +1，用于下次开局提升难度
      state.clears = (state.clears || 0) + 1;

      // 改动：不再仅用 state.msg，而是打开“通关页”
      state.overlay = state.overlay || {};
      state.overlay.levelClear = true;
      // 可选仍保留一份 msg，但 draw() 中会优先绘制“通关页”
      state.msg = `胜利：护送唐僧成功，且队友全部存活！\n（已通关 ${state.clears} 次）`;
    } else {
      state.currentTurn = 'end';
      state.msg = '失败：唐僧到达，但有队友阵亡\n点击任意位置重开';
    }
  }
}

// 绘制辅助：关卡覆盖层绘制
function drawLevelOverlay(title, subtitle, prompt = '点击任意位置继续') {
  // 半透明遮罩
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, W, H);

  // 中央卡片
  const cardW = Math.min(420, W - 40);
  const cardH = 180;
  const x = (W - cardW) / 2;
  const y = (H - cardH) / 2;

  drawRoundedRect(ctx, x, y, cardW, cardH, 12);
  ctx.fillStyle = 'rgba(17,24,39,0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.stroke();

  // 文案
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = '22px sans-serif';
  ctx.fillText(title || '', W / 2, y + 54);

  ctx.font = '16px sans-serif';
  ctx.fillText(subtitle || '', W / 2, y + 96);

  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '14px sans-serif';
  ctx.fillText(prompt || '', W / 2, y + 134);

  ctx.restore();
}

// 绘制
function draw() {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);

  // 场地边框（UI层，固定在屏幕上）
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);

  // 相机变换：只影响世界元素（地形、目标区、球体、拖拽箭头等）
  ctx.save();
  // 将绘制限制在场地内
  ctx.beginPath();
  ctx.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  ctx.clip();

  const z = clamp(state.camera?.zoom ?? CAMERA.zoomDefault, CAMERA.zoomMin, CAMERA.zoomMax);
  // 将相机中心对齐到场地中心位置，再按缩放与相机位置变换
  ctx.translate(ARENA.x + ARENA.w / 2, ARENA.y + ARENA.h / 2);
  ctx.scale(z, z);
  ctx.translate(-state.camera.x, -state.camera.y);

  // 地形底图（世界坐标，受相机影响）
  // 新增：时间（用于机关动画）
  const t = now();
  if (state.terrainGrid) {
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const ch = state.terrainGrid[r][c];
        const def = TERRAIN[ch] || TERRAIN['.'];
        const x = ARENA.x + c * state.tileW;
        const y = ARENA.y + r * state.tileH;
        ctx.fillStyle = def.color;
        ctx.fillRect(x, y, state.tileW, state.tileH);

        // 新增：机关/陷阱可视化覆盖层
        if (ch === 'L') {
          // 地刺熔岩：脉冲红光 + 斜纹
          const pulse = 0.28 + 0.22 * Math.sin(t * 0.012 + r * 0.8 + c * 0.6);
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.fillStyle = '#ff2a2a';
          ctx.fillRect(x, y, state.tileW, state.tileH);
          ctx.globalAlpha = 0.15 + 0.1 * Math.sin(t * 0.02 + r + c);
          ctx.strokeStyle = '#ffe066';
          ctx.lineWidth = 2;
          for (let i = -state.tileH; i < state.tileW + state.tileH; i += 6) {
            ctx.beginPath();
            ctx.moveTo(x + i, y);
            ctx.lineTo(x + i - 10, y + state.tileH);
            ctx.stroke();
          }
          ctx.restore();
        } else if (ch === 'S') {
          // 开关：激活高亮，未激活微弱
          const sw = state.mechanisms?.switches?.get(`${r},${c}`);
          const activated = !!(sw && sw.activated);
          const cx = x + state.tileW / 2;
          const cy = y + state.tileH / 2;
          const rr = Math.min(state.tileW, state.tileH) * 0.26;
          ctx.save();
          if (activated) {
            const glow = 0.5 + 0.4 * Math.sin(t * 0.02 + r + c);
            ctx.fillStyle = 'rgba(255, 236, 105, 0.85)';
            ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
            ctx.globalAlpha = 0.35 + glow * 0.25;
            ctx.strokeStyle = '#fff6b3';
            ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(cx, cy, rr + 4, 0, Math.PI * 2); ctx.stroke();
          } else {
            ctx.fillStyle = 'rgba(255, 236, 105, 0.4)';
            ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        } else if (ch === 'O') {
          // 机关门：开/关不同外观
          const gate = state.mechanisms?.gates?.get(`${r},${c}`);
          const open = !!(gate && gate.open);
          ctx.save();
          if (open) {
            // 打开：中间黑色通道，侧边立柱 + 绿色提示
            const gapW = state.tileW * 0.58;
            const gapX = x + (state.tileW - gapW) / 2;
            ctx.fillStyle = '#000';
            ctx.fillRect(gapX, y + 2, gapW, state.tileH - 4);
            ctx.fillStyle = '#6b3f1e';
            ctx.fillRect(x + 2, y + 2, 5, state.tileH - 4);
            ctx.fillRect(x + state.tileW - 7, y + 2, 5, state.tileH - 4);
            ctx.globalAlpha = 0.3 + 0.2 * Math.sin(t * 0.02 + r + c);
            ctx.strokeStyle = '#6aff7a';
            ctx.lineWidth = 2;
            ctx.strokeRect(x + 1.5, y + 1.5, state.tileW - 3, state.tileH - 3);
          } else {
            // 关闭：加横梁/铆钉
            ctx.strokeStyle = '#3a2412';
            ctx.lineWidth = 2;
            const bands = 3;
            for (let i = 1; i <= bands; i++) {
              const yy = y + (i * state.tileH) / (bands + 1);
              ctx.beginPath();
              ctx.moveTo(x + 3, yy);
              ctx.lineTo(x + state.tileW - 3, yy);
              ctx.stroke();
            }
            ctx.fillStyle = '#e0c38a';
            for (let i = 0; i < 3; i++) {
              ctx.fillRect(x + 6 + i * 10, y + 6, 2, 2);
              ctx.fillRect(x + 6 + i * 10, y + state.tileH - 8, 2, 2);
            }
          }
          ctx.restore();
        } else if (ch === 'R') {
          // 转盘门：旋转条显示状态
          const door = state.mechanisms?.rotateDoors?.get(`${r},${c}`);
          const open = !!(door && door.open);
          const cx = x + state.tileW / 2;
          const cy = y + state.tileH / 2;
          const barW = Math.min(state.tileW, state.tileH) * 0.68;
          const barH = Math.min(state.tileW, state.tileH) * 0.18;
          const ang = (t * 0.008 + r * 0.4 + c * 0.6) % (Math.PI * 2);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(ang);
          ctx.globalAlpha = open ? 0.35 : 0.9;
          ctx.fillStyle = '#a06bff';
          ctx.fillRect(-barW / 2, -barH / 2, barW, barH);
          ctx.restore();

          // 边框与状态色
          ctx.save();
          ctx.globalAlpha = 0.35;
          ctx.strokeStyle = open ? '#79ffa1' : '#ff99ff';
          ctx.lineWidth = 2;
          ctx.strokeRect(x + 1.5, y + 1.5, state.tileW - 3, state.tileH - 3);
          ctx.restore();
        }

        // 可选：妖洞(y)描边，提升可见度（保持黑色填充不变）
        if (ch === 'y') {
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, state.tileW - 1, state.tileH - 1);
        }
        // 可选：墙(w)描边，提升可见度
        if (ch === 'w') {
          ctx.strokeStyle = 'rgba(170,190,255,0.20)';
          ctx.lineWidth = 1;
          ctx.strokeRect(x + 0.5, y + 0.5, state.tileW - 1, state.tileH - 1);
        }
      }
    }
  }

  // 目标区/出口（在地形之上渲染，受相机影响）
  const G = goalRect();
  ctx.fillStyle = COLORS.goal;
  ctx.fillRect(G.x, G.y, G.w, G.h);
  ctx.strokeStyle = COLORS.goalStroke;
  ctx.strokeRect(G.x, G.y, G.w, G.h);

  // 标签文本（世界内）
  const hasMapGoal = !!(state.spawns?.goalCells?.length);
  ctx.fillStyle = COLORS.text;
  ctx.font = '12px sans-serif';
  ctx.fillText(hasMapGoal ? '出口' : '目标区', G.x + 8, G.y + 20);

  // 在目标区中央绘制出口图标（使用 SVG，未加载时回退矢量；不再绘制右侧固定徽标）
  if (hasMapGoal) {
    drawExitGlyph(ctx, G);
  }

  // 新增：治疗井（在球体之前绘制，受相机影响）
  if (state.healWells && state.healWells.length) {
    for (const w of state.healWells) {
      ctx.beginPath();
      ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.healWell;
      ctx.fill();
      ctx.strokeStyle = COLORS.healWellStroke;
      ctx.lineWidth = 2;
      ctx.stroke();

      // 中心图标：喷泉 SVG（未加载时回退为“+”）
      const healImg = ICON_CACHE.get(HEAL_ICON_SRC);
      if (healImg && (healImg.width || healImg.naturalWidth)) {
        const iw = healImg.width || healImg.naturalWidth;
        const ih = healImg.height || healImg.naturalHeight;
        const size = w.r * 1.4;
        const scale = Math.min(size / iw, size / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(healImg, w.x - dw / 2, w.y - dh / 2, dw, dh);
        ctx.restore();
      } else {
        requestIcon(HEAL_ICON_SRC);
        ctx.fillStyle = COLORS.healWellStroke;
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+', w.x, w.y + 1);
      }
    }
  }

  // 新增：绘制地图上的神器（在绘制球体之前）
  if (Array.isArray(state.artifacts)) {
    for (const af of state.artifacts) {
      af.draw(ctx);
    }
  }

  // 新增：特效渲染（扩展 ghost/banish/lava_damage）
  if (state.effects && state.effects.length) {
    const nowMs = now();
    const remains = [];
    for (const fx of state.effects) {
      const age = nowMs - fx.t0;
      if (age >= fx.life) continue;
      const k = age / fx.life; // 0 -> 1

      if (fx.type === 'banish') {
        // 金光立柱 + 渐隐
        const beamW = Math.max(6, fx.r * 0.9) * (1 - 0.2 * k);
        const beamH = fx.r * 4 + 40;
        const x = fx.x - beamW / 2;
        const y = fx.y - beamH;
        const alpha = 1 - k * 0.9;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.globalCompositeOperation = 'lighter';
        const g = ctx.createLinearGradient(0, y, 0, y + beamH);
        g.addColorStop(0, 'rgba(255,255,200,0.05)');
        g.addColorStop(0.5, 'rgba(255,230,120,0.9)');
        g.addColorStop(1, 'rgba(255,255,200,0.05)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, beamW, beamH);

        // 顶部“收”字闪烁
        ctx.fillStyle = '#fff7cc';
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        if (k < 0.8) ctx.fillText('收', fx.x, y + 10);
        ctx.restore();
      } else if (fx.type === 'ghost' || !fx.type) {
        // 兼容旧数据：无 type 时按 ghost 渲染
        const rise = 28;                  // 上升像素
        const y = fx.y - fx.r - 12 - rise * k;
        const alpha = 1 - k;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#fff';
        ctx.font = '18px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('👻', fx.x, y);
        ctx.restore();
      } else if (fx.type === 'lava_damage') {
        // 新增：地刺伤害特效
        const rise = 15;
        const y = fx.y - fx.r - 8 - rise * k;
        const alpha = 1 - k;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = '#ff3333';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('-15', fx.x, y);
        
        // 火焰粒子效果
        for (let i = 0; i < 3; i++) {
          const particleX = fx.x + (Math.random() - 0.5) * 20;
          const particleY = y + (Math.random() - 0.5) * 10;
          ctx.fillStyle = i % 2 === 0 ? '#ff6666' : '#ffaa00';
          ctx.fillRect(particleX - 1, particleY - 1, 2, 2);
        }
        ctx.restore();
      } else if (fx.type === 'lightning_bolt') {
        // 闪电连线特效
        const alpha = 1 - k;
        
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#9370DB';
        ctx.lineWidth = 3;
        ctx.setLineDash([2, 2]);
        
        // 添加闪烁效果
        if (Math.sin(k * Math.PI * 6) > 0) {
          ctx.beginPath();
          ctx.moveTo(fx.fromX, fx.fromY);
          ctx.lineTo(fx.toX, fx.toY);
          ctx.stroke();
        }
        
        ctx.restore();
      } else if (fx.type === 'lightning_aoe') {
        // 闪电AOE范围特效
        const alpha = (1 - k) * 0.3;
        
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = '#9370DB';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        
        ctx.beginPath();
        ctx.arc(fx.x, fx.y, fx.range * (0.8 + 0.2 * k), 0, Math.PI * 2);
        ctx.stroke();
        
        ctx.restore();
      }

      remains.push(fx);
    }
    state.effects = remains;
  }

  // 球与血条（世界内）
  for (const b of state.balls) {
    if (!b.alive) continue;

    // 选中高亮
    if (state.dragBall && state.dragBall.id === b.id && state.dragging) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 4, 0, Math.PI * 2);
      ctx.strokeStyle = COLORS.select;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 神器指示环（激活时显示）
    if (b.artifactActive && b.artifactType) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r + 3, 0, Math.PI * 2);
      ctx.strokeStyle = (ARTIFACTS.colors && ARTIFACTS.colors[b.artifactType]) ? ARTIFACTS.colors[b.artifactType] : '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 球体
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = b.color;
    ctx.fill();
    ctx.strokeStyle = '#00000080';
    ctx.stroke();

    // 头像或名称（头像优先，未就绪回退文字）
    if (b.avatarSrc) {
      drawBallAvatar(ctx, b);
    } else {
      ctx.fillStyle = COLORS.text;
      ctx.font = '12px sans-serif';
      const label = b.name + (b.team === 'enemy' && b.retaliate ? '·反' : '');
      ctx.fillText(label, b.x - ctx.measureText(label).width / 2, b.y + 4);
    }

    // 血条
    const bw = 36, bh = 5;
    const hpPct = b.hp / b.maxHp;
    const hx = b.x - bw / 2;
    const hy = b.y - b.r - 12;
    ctx.fillStyle = COLORS.hpBack;
    ctx.fillRect(hx, hy, bw, bh);
    ctx.fillStyle = COLORS.hpGreen;
    ctx.fillRect(hx, hy, bw * hpPct, bh);
    ctx.strokeStyle = '#00000080';
    ctx.strokeRect(hx, hy, bw, bh);
  }

  // 若唐僧被关着，画个锁定环提示（世界内）
  const tang = state.balls.find(b => b.team === 'tangseng' && b.alive);
  if (tang && state.tangLocked) {
    ctx.save();
    ctx.setLineDash && ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#ffcc55';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tang.x, tang.y, tang.r + 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash && ctx.setLineDash([]);
    ctx.restore();
  }

  // 拖拽箭头（反向拉，世界内）
  if (state.dragging && state.dragBall) {
    const b = state.dragBall;
    const dx = state.dragPos.x - state.dragStart.x;
    const dy = state.dragPos.y - state.dragStart.y;
    const pullLen = clamp(Math.hypot(dx, dy), 0, PHYS.maxPull);
    const invDirX = -dx / (Math.hypot(dx, dy) || 1);
    const invDirY = -dy / (Math.hypot(dx, dy) || 1);
    const arrowLen = pullLen;

    // 从球心向“发射方向”画线（反向拉即朝反方向击出）
    ctx.strokeStyle = COLORS.dragLine;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x + invDirX * arrowLen, b.y + invDirY * arrowLen);
    ctx.stroke();

    // 箭头
    const ax = b.x + invDirX * arrowLen;
    const ay = b.y + invDirY * arrowLen;
    const ah = 8;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(ax - invDirX * ah - invDirY * ah * 0.5, ay - invDirY * ah + invDirX * ah * 0.5);
    ctx.lineTo(ax - invDirX * ah + invDirY * ah * 0.5, ay - invDirY * ah - invDirX * ah * 0.5);
    ctx.closePath();
    ctx.fillStyle = COLORS.dragLine;
    ctx.fill();
  }

  // 恢复到UI坐标系
  ctx.restore();

  // 再次绘制边框（位于世界元素之上，UI层）
  ctx.strokeStyle = COLORS.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);

  // UI：回合与按钮（不受相机影响）
  ctx.fillStyle = COLORS.text;
  ctx.font = '14px sans-serif';
  const turnText = (state.currentTurn === 'player') ? '玩家回合' :
                   (state.currentTurn === 'ai') ? '电脑回合' : '游戏结束';
  ctx.fillText(turnText, ARENA.x + 12, ARENA.y + 36);

  // 结束回合按钮（仅玩家回合显示）
  if (state.currentTurn === 'player') {
    const btn = state.buttonEnd;
    ctx.fillStyle = COLORS.uiButton;
    ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);
    ctx.fillStyle = COLORS.uiButtonText;
    const t = '结束回合';
    const tw = ctx.measureText(t).width;
    ctx.fillText(t, btn.x + (btn.w - tw) / 2, btn.y + 26);
    // 提示（若有球在动则按钮不可用）
    if (state.inAction) {
      ctx.fillStyle = '#f8a';
      ctx.font = '12px sans-serif';
      ctx.fillText('等待停止后可操作', btn.x - 6, btn.y + btn.h + 16);
    }

    // 新增：请菩萨按钮
    const pbtn = state.buttonPray;
    const disabled = state.inAction || state.prayUsedGame || (state.dialog && state.dialog.active);
    ctx.fillStyle = disabled ? '#334155' : COLORS.uiButton;
    ctx.fillRect(pbtn.x, pbtn.y, pbtn.w, pbtn.h);
    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(pbtn.x, pbtn.y, pbtn.w, pbtn.h);
    ctx.fillStyle = COLORS.uiButtonText;
    const pt = state.prayUsedGame ? '已请过' : '请菩萨';
    const ptw = ctx.measureText(pt).width;
    ctx.fillText(pt, pbtn.x + (pbtn.w - ptw) / 2, pbtn.y + 26);
  }

  // 结束提示（置于最上层UI）
  if (state.currentTurn === 'end') {
    if (state.overlay && state.overlay.levelClear) {
      // 显示通关页面，包含下一关名
      const title = `通关：${state.levelInfo?.name || ''}`;
      const subtitle = `下一关：${state.levelInfo?.next || ''}`;
      drawLevelOverlay(title, subtitle, '点击任意位置继续');
    } else {
      // 原有的失败/结束提示
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff';
      ctx.font = '20px sans-serif';
      const lines = (state.msg || '').split('\n');
      lines.forEach((ln, i) => {
        const tw = ctx.measureText(ln).width;
        ctx.fillText(ln, (W - tw) / 2, H / 2 + i * 28);
      });
    }
  }

  // 对话弹窗（置于最上层）
  if (state.dialog.active) {
    drawDialogue();
  }

  // 最顶层：关卡“开始页”
  if (state.overlay && state.overlay.levelIntro) {
    const title = `本关：${state.levelInfo?.name || ''}`;
    const subtitle = `下一关：${state.levelInfo?.next || ''}`;
    drawLevelOverlay(title, subtitle, '点击任意位置开始');
  }
}

// 主循环
let loopHandle = null;
function tick() {
  const t = now();
  const dt = clamp((t - state.lastTime) / 1000, 0, 0.05);
  state.lastTime = t;

  if (state.currentTurn !== 'end') {
    update(dt);
    // AI 回合：在没有动作并且未发射时触发一次
    if (state.currentTurn === 'ai' && !state.inAction && !state.waitAIShot) {
      state.waitAIShot = true;
      setTimeout(() => {
        aiShootOnce();
        state.waitAIShot = false;
      }, 380);
    }
  }

  draw();
  loopHandle = raf(tick);
}

function screenToWorld(sx, sy) {
  const cam = state.camera;
  const scrCx = ARENA.x + ARENA.w / 2;
  const scrCy = ARENA.y + ARENA.h / 2;
  return {
    x: (sx - scrCx) / cam.zoom + cam.x,
    y: (sy - scrCy) / cam.zoom + cam.y
  };
}

// 新增：设置相机对焦保持
function setCameraFocus(ball, holdMs = CAMERA.holdMs) {
  if (!ball) return;
  state.cameraFocus = { ballId: ball.id, until: now() + holdMs };
}

// 输入事件
function pickSelectableBallAt(x, y) {
  // 从上到下找被点中的玩家球
  for (let i = state.balls.length - 1; i >= 0; i--) {
    const b = state.balls[i];
    if (!b.alive || !b.selectable) continue;
    if (b.movedThisTurn) continue; // 新增：本回合已移动过则不可再选
    if (Math.hypot(x - b.x, y - b.y) <= b.r + 6) return b;
  }
  return null;
}

function allStopped() {
  return !state.balls.some(b => b.alive && b.isMoving());
}

// 新增：请菩萨触发逻辑（对话后收走：优先血最多的大妖怪，否则首个小妖怪）
function triggerPray() {
  // 仅玩家回合、无动作中、且无对话时可用；每局一次
  if (state.currentTurn !== 'player') return;
  if (state.inAction) return;
  if (state.dialog && state.dialog.active) return;
  if (state.prayUsedGame) return;

  // 仅考虑存活敌人，无敌则无需触发
  const enemies = state.balls.filter(b => b.alive && b.team === 'enemy');
  if (enemies.length === 0) return;

  // 选定“请求发起者”：优先本回合未移动的玩家球，其次任意存活玩家球
  const requester = (() => {
    if (state.dragBall && state.dragBall.alive && state.dragBall.team === 'player') return state.dragBall;
    const cand = state.balls.find(b => b.alive && b.team === 'player' && !b.movedThisTurn);
    return cand || state.balls.find(b => b.alive && b.team === 'player') || null;
  })();

  // 发起者头像（优先用全身像，其次用球的头像）
  const fullbodyMap = {
    '悟空': 'images/fullbody/悟空.png',
    '八戒': 'images/fullbody/八戒.png',
    '沙僧': 'images/fullbody/沙僧.png',
    '唐僧': 'images/fullbody/唐僧.jpg'
  };
  const reqAvatar = requester ? (fullbodyMap[requester.name] || requester.avatarSrc || null) : null;

  // 锁定用量（每局一次），并开始对话；对话结束后再执行“收走”
  state.prayUsedGame = true;

  startDialogue([
    { name: requester?.name || '弟子', text: '救苦救难的菩萨帮帮忙', avatarSrc: reqAvatar, side: 'left' },
    { name: '观世音菩萨', text: '好的，帮你收一个妖怪', avatarSrc: 'images/fullbody/菩萨.png', side: 'right' }
  ], () => {
    // 判定“大妖怪”
    const isBig = (b) => !!b.retaliate || (b.r >= 20) || (b.maxHp >= 100);

    const bigs = enemies.filter(isBig);
    let target = null;
    if (bigs.length > 0) {
      bigs.sort((a, b) => (b.hp || 0) - (a.hp || 0));
      target = bigs[0];
    } else {
      target = enemies.find(b => !isBig(b)) || null;
    }
    if (!target) return;

    // 相机对焦和“收走”特效
    setCameraFocus(target);
    state.effects && state.effects.push({
      type: 'banish',
      x: target.x,
      y: target.y,
      r: target.r,
      t0: now(),
      life: 800
    });

    // 真正“收走”
    target.alive = false;
  });
}

canvas.onTouchStart(e => {
  // 新增：覆盖层优先处理
  if (state.overlay && (state.overlay.levelIntro || state.overlay.levelClear)) {
    // 点击一次关闭开始页，或从通关页进入下一关
    if (state.overlay.levelIntro) {
      state.overlay.levelIntro = false;
      return; // 不推进对白，不触发其它逻辑
    }
    if (state.overlay.levelClear) {
      state.overlay.levelClear = false;

      // 进入下一关：用“下一关名”顶替为当前关名
      if (state.levelInfo && state.levelInfo.next) {
        state.levelInfo.name = state.levelInfo.next;
        // 下一关的下一关名仍为占位，等你告知
        state.levelInfo.next = state.levelInfo.next || '请提供下一关名';
      }

      // 重开游戏并显示“下一关开始页”
      resetGame();
      state.currentTurn = 'player';
      state.overlay.levelIntro = true;
      return;
    }
  }

  // 对话期间：优先处理选项点击；若无选项则点击推进对白
  if (state.dialog && state.dialog.active) {
    const d = state.dialog;
    const touch = e.touches && e.touches[0];
    const sx = touch?.x, sy = touch?.y;
    const item = d.items[d.idx];

    if (item && Array.isArray(item.choices) && item.choices.length && d.choiceRects && sx != null) {
      const hit = d.choiceRects.find(r => sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h);
      if (hit) {
        const choice = item.choices[hit.index];

        // 新增：选中分支的即时效果（例如召唤小白龙加入）
        if (choice && choice.effect === 'spawn_xiaobailong') {
          // 防重复：若已存在，则不再新增
          const exists = state.balls.some(b => b.alive && b.team === 'player' && b.name === '小白龙');
          if (!exists) {
            const ps = state.balls.filter(b => b.alive && b.team === 'player');
            const i = ps.length;
            const newX = ARENA.x + 80 + i * 46;
            const newY = ARENA.y + ARENA.h - 140 + (i % 2) * 46 * 0.6;
            state.balls.push(new Ball({
              name: '小白龙',
              team: 'player',
              selectable: true,
              color: '#ffffff',
              r: 18,
              maxHp: 100,
              x: newX, y: newY,
              avatarSrc: 'images/icons/iconmatou.svg'
            }));
          }
        }

        // 将分支插入到下一步对白
        if (choice && Array.isArray(choice.next) && choice.next.length) {
          d.items.splice(d.idx + 1, 0, ...choice.next);
        }
        // 选过一次后移除选项，避免重复触发
        delete item.choices;
        d.choiceRects = null;
        advanceDialogue();
        return;
      }
      // 点非按钮区域时忽略（不推进）
      return;
    }

    // 无选项：点击推进
    advanceDialogue();
    return;
  }

  const touch = e.touches && e.touches[0];
  if (!touch) return;
  const sx = touch.x, sy = touch.y; // 屏幕坐标

  if (state.currentTurn === 'end') {
    resetGame();
    return;
  }

  if (state.currentTurn !== 'player') return;
  if (state.inAction) return; // 有球在动禁止操作

  // 先做 UI 按钮命中（用屏幕坐标）
  if (state.currentTurn === 'player') {
    const btn = state.buttonEnd;
    if (inRect(sx, sy, btn)) {
      if (allStopped()) {
        startTurn('ai'); // 修改：统一切到 AI 回合并重置敌方的 movedThisTurn
      }
      return;
    }

    // 新增：请菩萨按钮命中检测
    const pbtn = state.buttonPray;
    if (inRect(sx, sy, pbtn)) {
      // 具体禁用条件在 triggerPray 内部也会再校验
      triggerPray();
      return;
    }
  }

  // 将屏幕坐标转为世界坐标用于选珠/拖拽
  const { x, y } = screenToWorld(sx, sy);
  const b = pickSelectableBallAt(x, y);
  if (b && state.currentTurn === 'player' && !b.movedThisTurn) {
    state.dragging = true;
    state.dragBall = b;
    state.dragStart = { x, y };  // 世界坐标起点
    state.dragPos = { x, y };    // 世界坐标当前位置
  }
});

canvas.onTouchMove(e => {
  // Block interactions during dialogue
  if (state.dialog && state.dialog.active) return;

  const touch = e.touches && e.touches[0];
  if (!touch) return;

  if (!state.dragging || !state.dragBall) return;

  const { x, y } = screenToWorld(touch.x, touch.y);
  state.dragPos = { x, y };  // 世界坐标
});

canvas.onTouchEnd(e => {
  if (!state.dragging || !state.dragBall) return;
  if (state.currentTurn !== 'player') return;

  const b = state.dragBall;
  // 释放时，使用世界坐标计算冲量（反向拉->相反方向发射）
  const dx = state.dragPos.x - state.dragStart.x;
  const dy = state.dragPos.y - state.dragStart.y;
  const pull = clamp(Math.hypot(dx, dy), 0, PHYS.maxPull);
  if (pull > 1e-2) {
    const k = PHYS.powerK;
    const len = Math.hypot(dx, dy) || 1;
    b.applyImpulse(-(dx / len) * pull * k, -(dy / len) * pull * k);
    b.movedThisTurn = true;

    // 新增：相机对焦保持在刚发射的球上
    setCameraFocus(b);
  }

  state.dragging = false;
  state.dragBall = null;
});

// AI 发射（一次）
function aiShootOnce() {
  if (state.currentTurn !== 'ai') return;

  // 只在“尚未移动”的敌方球中选择
  const enemies = state.balls.filter(b => b.alive && b.team === 'enemy' && !b.movedThisTurn);
  if (enemies.length === 0) {
    // 本回合敌方都动过了 -> 切回玩家回合
    startTurn('player');
    return;
  }
  const me = enemies[Math.floor(Math.random() * enemies.length)];

  // 目标选择：补血井优先/唐僧解锁/最近玩家
  const wellsStatus = (state.healWells || []).map(w => ({
    w,
    player: state.balls.some(b => b.alive && b.team === 'player' && inCircle(b.x, b.y, w)),
    enemy: state.balls.some(b => b.alive && b.team === 'enemy' && inCircle(b.x, b.y, w)),
    anyone: state.balls.some(b => b.alive && inCircle(b.x, b.y, w))
  }));

  // 是否去占补血井：低血优先找未被敌方占据的最近井；若敌方无人占井则尝试占最近的空井
  const lowHp = me.hp / me.maxHp <= 0.55;
  let preferredWell = null;

  if (lowHp && wellsStatus.length > 0) {
    let candidates = wellsStatus.filter(ws => !ws.enemy);
    if (candidates.length === 0) candidates = wellsStatus; // 没有更好选择则退化
    candidates.sort((a, b) =>
      Math.hypot(a.w.x - me.x, a.w.y - me.y) - Math.hypot(b.w.x - me.x, b.w.y - me.y)
    );
    preferredWell = candidates[0]?.w || null;
  } else if (wellsStatus.length > 0) {
    const anyEnemyOccupy = wellsStatus.some(ws => ws.enemy);
    if (!anyEnemyOccupy) {
      let candidates = wellsStatus.filter(ws => !ws.anyone);
      if (candidates.length === 0) candidates = wellsStatus.filter(ws => !ws.enemy);
      if (candidates.length > 0) {
        candidates.sort((a, b) =>
          Math.hypot(a.w.x - me.x, a.w.y - me.y) - Math.hypot(b.w.x - me.x, b.w.y - me.y)
        );
        preferredWell = candidates[0].w;
      }
    }
  }

  // 选定目标：优先井（如需），否则常规（唐僧解锁后优先、否则最近玩家）
  let targetPos = null;
  if (preferredWell) {
    targetPos = { x: preferredWell.x, y: preferredWell.y };
  } else {
    const tang = state.balls.find(b => b.alive && b.team === 'tangseng');
    let targetBall = null;

    // 仅当回合数达到 10 以后，且唐僧已解锁并未到达目标区，才以唐僧为目标
    const canTargetTang = (state.turnCount >= 10);
    if (tang && canTargetTang && !state.tangLocked && !inRect(tang.x, tang.y, goalRect())) {
      targetBall = tang;
    } else {
      const players = state.balls.filter(b => b.alive && b.team === 'player');
      if (players.length > 0) {
        players.sort((a, b) => (Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y)));
        targetBall = players[0];
      }
    }
    if (targetBall) targetPos = { x: targetBall.x, y: targetBall.y };
  }

  if (!targetPos) {
    // 找不到目标也算本球已行动（避免死循环），继续下一个
    me.movedThisTurn = true;
    setTimeout(() => aiShootOnce(), 300);
    return;
  }

  // 新增：基于“妖洞归属区域”限制/引导移动
  const home = me.caveHome;
  if (home) {
    if (me.retaliate) {
      // 带反击：不主动出洞；若在洞外则优先回洞
      const dHome = Math.hypot(me.x - home.x, me.y - home.y);
      if (dHome > home.r * 0.98) {
        // 回洞
        targetPos = { x: home.x, y: home.y };
      } else {
        // 目标若在洞外，则夹到洞边界内
        const dTH = Math.hypot(targetPos.x - home.x, targetPos.y - home.y);
        if (dTH > home.r * 0.98) {
          const nxh = (targetPos.x - home.x) / dTH;
          const nyh = (targetPos.y - home.y) / dTH;
          targetPos = { x: home.x + nxh * (home.r * 0.9), y: home.y + nyh * (home.r * 0.9) };
        }
      }
    } else {
      // 不带反击：倾向巡逻出洞（当当前目标还在洞较深处时，将目标外推到洞外）
      const dTH = Math.hypot(targetPos.x - home.x, targetPos.y - home.y);
      if (dTH < home.r * 0.7) {
        const nxh = (targetPos.x - home.x) / (dTH || 1);
        const nyh = (targetPos.y - home.y) / (dTH || 1);
        const extra = 50 + Math.random() * 60; // 出洞外推距离
        targetPos = { x: home.x + nxh * (home.r + extra), y: home.y + nyh * (home.r + extra) };
      }
    }
  }

  // 瞄准与发射
  const dx = targetPos.x - me.x;
  const dy = targetPos.y - me.y;
  const L = Math.hypot(dx, dy) || 1;
  const nx = dx / L, ny = dy / L;

  const power = clamp(70 + Math.random() * 70, 40, PHYS.maxPull);
  const jitter = (Math.random() - 0.5) * 0.25;
  const dirx = nx * Math.cos(jitter) - ny * Math.sin(jitter);
  const diry = nx * Math.sin(jitter) + ny * Math.cos(jitter);

  me.applyImpulse(dirx * power * PHYS.powerK, diry * power * PHYS.powerK);
  me.movedThisTurn = true;

  // 等到静止后，若还有未动敌方则继续；否则切回玩家
  const waitNext = () => {
    if (state.currentTurn !== 'ai') return;
    if (allStopped()) {
      const remain = state.balls.some(b => b.alive && b.team === 'enemy' && !b.movedThisTurn);
      if (remain) setTimeout(() => aiShootOnce(), 300);
      else startTurn('player');
    } else {
      setTimeout(waitNext, 200);
    }
  };
  setTimeout(waitNext, 500);
}

// 新增：被动机关逻辑（玩家回合开始时触发）
function triggerPassiveMechanisms() {
  // 顺序：环境伤害 -> 刷新开关 -> 刷新门/转盘门 -> 闪电神器效果
  triggerLavaDamage();
  updateSwitchStates();
  updateGateStates();
  updateRotateDoorStates();
  triggerLightningArtifacts();
}

// 工具：判断球心是否在指定瓦片(rr, cc)内
function isBallOnTile(b, rr, cc) {
  const rx = ARENA.x + cc * state.tileW;
  const ry = ARENA.y + rr * state.tileH;
  return b.x >= rx && b.x < rx + state.tileW && b.y >= ry && b.y < ry + state.tileH;
}

// 1) 地刺熔岩伤害：玩家与唐僧站在 L 上会在玩家回合开始时扣血
function triggerLavaDamage() {
  if (!state.terrainGrid) return;
  for (const b of state.balls) {
    if (!b.alive) continue;
    // 玩家与唐僧受此环境伤害
    if (b.team !== 'player' && b.team !== 'tangseng') continue;
    const ch = terrainCodeAt(b.x, b.y);
    if (ch === 'L') {
      const dmg = 15; // 每次玩家回合开始时扣血
      b.damage(dmg);
      // 伤害提示（与渲染层的 lava_damage 特效匹配）
      state.effects && state.effects.push({
        type: 'lava_damage',
        x: b.x, y: b.y, r: b.r,
        t0: now(), life: 500
      });
    }
  }
}

// 2) 刷新开关激活状态：S 上有任意活着的球则为激活
function updateSwitchStates() {
  if (!state.terrainGrid) return;
  const switches = new Map();
  for (let rr = 0; rr < state.rows; rr++) {
    for (let cc = 0; cc < state.cols; cc++) {
      if (state.terrainGrid[rr][cc] !== 'S') continue;
      let activated = false;
      for (const b of state.balls) {
        if (!b.alive) continue;
        if (isBallOnTile(b, rr, cc)) { activated = true; break; }
      }
      switches.set(`${rr},${cc}`, { activated });
    }
  }
  state.mechanisms.switches = switches;
}

// 3) 刷新机关门 O：邻接的任意 S（上下左右）被激活则打开，否则关闭
function updateGateStates() {
  if (!state.terrainGrid) return;
  const gates = new Map();
  const getSw = (r, c) => state.mechanisms.switches?.get(`${r},${c}`);
  for (let rr = 0; rr < state.rows; rr++) {
    for (let cc = 0; cc < state.cols; cc++) {
      if (state.terrainGrid[rr][cc] !== 'O') continue;
      let open = false;
      const dirs = [[-1,0],[1,0],[0,-1],[0,1]];
      for (const [dr, dc] of dirs) {
        const r2 = rr + dr, c2 = cc + dc;
        if (r2 < 0 || r2 >= state.rows || c2 < 0 || c2 >= state.cols) continue;
        const sw = getSw(r2, c2);
        if (sw && sw.activated) { open = true; break; }
      }
      gates.set(`${rr},${cc}`, { open });
    }
  }
  state.mechanisms.gates = gates;
}

// 4) 转盘门 R：每个玩家回合开始时在开/关之间切换一次
function updateRotateDoorStates() {
  if (!state.terrainGrid) return;
  if (!state.mechanisms.rotateDoors) state.mechanisms.rotateDoors = new Map();
  for (let rr = 0; rr < state.rows; rr++) {
    for (let cc = 0; cc < state.cols; cc++) {
      if (state.terrainGrid[rr][cc] !== 'R') continue;
      const key = `${rr},${cc}`;
      const prev = state.mechanisms.rotateDoors.get(key);
      if (!prev) {
        // 初始默认开启
        state.mechanisms.rotateDoors.set(key, { open: true });
      } else {
        prev.open = !prev.open; // 交替切换
      }
    }
  }
}

// 5) 闪电神器效果：玩家回合开始时触发闪电AOE伤害
function triggerLightningArtifacts() {
  const standardBallRadius = 16; // 标准球半径
  const lightningRange = ARTIFACTS.lightningRange * standardBallRadius * 2; // 2.5个标准球直径
  
  for (const caster of state.balls) {
    if (!caster.alive || caster.artifactType !== ARTIFACTS.types.LIGHTNING || !caster.artifactActive) {
      continue;
    }
    
    // 寻找范围内的敌对目标
    const targets = [];
    for (const target of state.balls) {
      if (!target.alive || target === caster) continue;
      
      // 检查是否为敌对关系
      const sameTeam = (caster.team === target.team) || 
                      (caster.team === 'player' && target.team === 'tangseng') || 
                      (caster.team === 'tangseng' && target.team === 'player');
      if (sameTeam) continue;
      
      const dist = Math.hypot(target.x - caster.x, target.y - caster.y);
      if (dist <= lightningRange) {
        targets.push(target);
      }
    }
    
    // 对范围内目标造成闪电伤害
    for (const target of targets) {
      target.damage(ARTIFACTS.lightningDamage);
      
      // 添加闪电特效
      state.effects.push({
        type: 'lightning_bolt',
        fromX: caster.x,
        fromY: caster.y,
        toX: target.x,
        toY: target.y,
        t0: now(),
        life: 400
      });
    }
    
    if (targets.length > 0) {
      // 添加闪电AOE特效
      state.effects.push({
        type: 'lightning_aoe',
        x: caster.x,
        y: caster.y,
        range: lightningRange,
        t0: now(),
        life: 600
      });
    }
  }
}

function startTurn(team) {
  state.currentTurn = team;
  state.inAction = false;
  state.waitAIShot = false;

  // 新增：开始一个新回合时递增回合计数
  if (team === 'player' || team === 'ai') {
    state.turnCount += 1;
  }

  // 新增：玩家回合开始时触发被动机关
  if (team === 'player') {
    triggerPassiveMechanisms();
  }

  // 仅重置当前开局阵营的“已移动”标记
  for (const b of state.balls) {
    if (!b.alive) continue;
    if (team === 'player' && b.team === 'player') b.movedThisTurn = false;
    if (team === 'ai' && b.team === 'enemy') b.movedThisTurn = false;
  }

  // 每局一次，不再回合重置，请勿在这里改动
}
(async function boot() {
  let loaded = false;
  try {
    loaded = await loadLevelFromUrl('maps/demo.txt');
    if (!loaded) {
      // 使用内置 DEMO_MAP
      let lvl = parseLevelFromText(DEMO_MAP);
      // 新增：按 MAP_SUBDIV 细分地图
      lvl = upscaleLevel(lvl, MAP_SUBDIV);

      state.terrainGrid = lvl.grid;
      state.rows = lvl.rows;
      state.cols = lvl.cols;
      state.tileW = (ARENA.w) / state.cols;
      state.tileH = (ARENA.h) / state.rows;
      state.spawns = lvl.spawns;
    }
  } catch (e) {
    console.warn('地图加载失败，使用内置 DEMO_MAP：', e);
    let lvl = parseLevelFromText(DEMO_MAP);
    // 若使用地图细分，别忘了走相同的 upscale 流程
    lvl = upscaleLevel(lvl, MAP_SUBDIV);

    state.terrainGrid = lvl.grid;
    state.rows = lvl.rows;
    state.cols = lvl.cols;
    state.tileW = (ARENA.w) / state.cols;
    state.tileH = (ARENA.h) / state.rows;
    state.spawns = lvl.spawns;
  }
  resetGame();

  // 新增：初始化关卡信息与开始页
  state.levelInfo = state.levelInfo || { name: '黄凤岭', next: '请提供下一关名' };
  state.levelInfo.name = '黄凤岭';
  state.levelInfo.next = state.levelInfo.next || '请提供下一关名';
  state.overlay = state.overlay || {};
  state.overlay.levelIntro = true;
  state.overlay.levelClear = false;

  // 开场对白（新增白龙马分支）
  startDialogue([
    { name: '孙悟空', text: '师父莫慌！俺老孙护你周全。', avatarSrc: 'images/fullbody/悟空.png', side: 'left' },
    { name: '唐僧',   text: '阿弥陀佛，切莫逞强，且小心前路。', avatarSrc: 'images/fullbody/唐僧.jpg', side: 'right' },
    { name: '八戒',   text: '师兄师父放心，有我老猪在！',       avatarSrc: 'images/fullbody/八戒.png', side: 'left' },
    { name: '沙僧',   text: '谨遵师父与大哥之命。',             avatarSrc: 'images/fullbody/沙僧.png', side: 'right' },
    { name: '白龙马', text: '大圣，要不要我也来帮一把？只要给我一顿人吃的饱饭，我便化形助阵，如何？', avatarSrc: 'images/fullbody/小白龙.png', side: 'right' },
    {
      name: '孙悟空',
      text: '嘿，师弟还挑口味？',
      avatarSrc: 'images/fullbody/悟空.png',
      side: 'left',
      choices: [
        {
          text: '一边呆着吃草去',
          next: [
            { name: '孙悟空', text: '一边呆着吃草去。', avatarSrc: 'images/fullbody/悟空.png', side: 'left' }
          ]
        },
        {
          text: '好的，多谢师弟相助',
          effect: 'spawn_xiaobailong',
          next: [
            { name: '孙悟空',  text: '好的，多谢师弟相助！', avatarSrc: 'images/fullbody/悟空.png', side: 'left' },
            { name: '小白龙', text: '我吃饱了，我们一起救师傅去吧', avatarSrc: 'images/fullbody/小白龙.png', side: 'right' }
          ]
        }
      ]
    }
  ]);

  // 新增：对白开始时，立即切到全局视角，避免首帧局部放大闪烁
  state.camera.x = ARENA.x + ARENA.w / 2;
  state.camera.y = ARENA.y + ARENA.h / 2;
  state.camera.zoom = CAMERA.zoomGlobal;

  state.lastTime = now();
  console.log('[game] init', { W, H, DPR, ballCount: state.balls.length, turn: state.currentTurn, mapLoaded: loaded });
  tick();
})();
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => {
    console.error('[game] Uncaught error:', e?.message, e?.error || '');
  });
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[game] Unhandled rejection:', e?.reason || e);
  });
  // 新增：浏览器调试快捷键（P=请菩萨）
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyP' || e.key === 'p' || e.key === 'P') {
      triggerPray();
    }
  });
}