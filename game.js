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

// 顶层新增：确保 images 分包已加载（H5 环境自动跳过）
async function ensureImagesSubpackageLoaded() {
  try {
    if (typeof wx === 'object' && wx && typeof wx.loadSubpackage === 'function') {
      await new Promise((resolve, reject) => {
        wx.loadSubpackage({
          name: 'images',
          success: resolve,
          fail: reject
        });
      });
    }
  } catch (e) {
    try { console.warn('[subpkg] load images failed', e); } catch (_) {}
  }
}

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
  const norm = safeAssetPath(src);
  if (cache.has(norm)) {
    const img = cache.get(norm);
    if (img && img.width) return Promise.resolve(img);
  }
  return new Promise((resolve) => {
    const img = createImageCompat();
    if (!img) return resolve(null);
    img.onload = () => { cache.set(norm, img); resolve(img); };
    img.onerror = () => {
      try { console.warn('[avatar] failed to load:', norm); } catch (_) {}
      resolve(null);
    };
    img.src = norm;
  });
}

// 规范化资源路径，修复可能包含的百分号编码（例如 %E6%82%9F%E7%A9%BA.png）
// 新增：跨环境文本资源读取（微信小游戏 / 浏览器）
async function readTextAsset(url) {
  if (!url) return null;
  // 微信小游戏环境：使用文件系统管理器读取打包资源
  try {
    if (typeof wx !== 'undefined' && wx.getFileSystemManager) {
      const fs = wx.getFileSystemManager();
      return await new Promise((resolve) => {
        fs.readFile({
          filePath: url,
          encoding: 'utf-8',
          success: (res) => resolve(typeof res.data === 'string' ? res.data : String(res.data || '')),
          fail: () => resolve(null)
        });
      });
    }
  } catch (_) {}
  // 浏览器环境：使用 fetch 获取文本
  try {
    if (typeof fetch === 'function') {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) return null;
      const txt = await res.text();
      return txt;
    }
  } catch (_) {}
  return null;
}
function safeAssetPath(src) {
  try {
    if (!src || typeof src !== 'string') return src;
    // 仅解码百分号编码，失败则原样返回
    const decoded = decodeURIComponent(src);
    return decoded;
  } catch (_) {
    return src;
  }
}

// 将 images/icons/*.svg 优先替换为 .png，用于小游戏/兼容环境
function toPngIfIcon(p) {
  try {
    if (typeof p === 'string' && p.startsWith('images/icons/') && /\.svg(\?.*)?$/i.test(p)) {
      return p.replace(/\.svg(\?.*)?$/i, '.png');
    }
  } catch (_) {}
  return p;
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
const EXIT_ICON_SRC = 'images/icons/chukou.png';
const HEAL_ICON_SRC = 'images/icons/fountain-water-home-park-splash-decoration.png';
// 全身像资源映射（用于对白与“请菩萨”等场景头像）
const FULLBODY_MAP = {
  '悟空': 'images/fullbody/wukong.png',
  '孙悟空': 'images/fullbody/wukong.png',
  '唐僧': 'images/fullbody/tangseng.jpg',
  '观世音菩萨': 'images/fullbody/pusa.png',
  '菩萨': 'images/fullbody/pusa.png',
  '八戒': 'images/fullbody/bajie.png',
  '猪八戒': 'images/fullbody/bajie.png',
  '沙僧': 'images/fullbody/shaseng.png',
  '白龙马': 'images/fullbody/bailongma.png',
  '小白龙': 'images/fullbody/xiaobailong.png'
};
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

function applyTriggerActor(items, ball) {
    // 若未在对白项里显式声明使用触发者，则默认让第 1 句显示触发者
    const hasExplicitTrigger = Array.isArray(items) && items.some(it =>
        it && (it.name === '@trigger' || it.avatarSrc === '@trigger' || it.actor === 'trigger')
    );

    const sideForTeam = (tm) => {
        if (tm === 'player') return 'left';
        if (tm === 'tangseng') return 'right';
        return 'left'; // 敌方或其他默认左
    };

    return (items || []).map((it, idx) => {
        const out = { ...it };
        const useTrigger = (out.name === '@trigger') || (out.avatarSrc === '@trigger') || (out.actor === 'trigger') || (!hasExplicitTrigger && idx === 0);

        if (useTrigger) {
            // 姓名：若显式占位或默认第 1 句，则使用触发球姓名（保留已有 name 时，@trigger 才覆盖）
            if (out.name === '@trigger' || (!hasExplicitTrigger && idx === 0)) {
                out.name = ball?.name || out.name;
            }
            // 头像：显式占位或默认第 1 句，用触发球头像（后续 startDialogue 会将 icons 规范化为全身像）
            if (out.avatarSrc === '@trigger' || (!hasExplicitTrigger && idx === 0)) {
                out.avatarSrc = ball?.avatarSrc || out.avatarSrc;
            }
            // 侧边：若未提供，则按触发者阵营智能设置
            if (!out.side) {
                out.side = sideForTeam(ball?.team);
            }
        } else {
            // 非触发者项：若缺少 side，则按原内容保持，或兜底左侧
            if (!out.side) out.side = 'left';
        }
        return out;
    });
}

function startDialogue(items, onComplete) {
  const d = state.dialog;
  d.active = true;
  d.idx = 0;
  // 统一对话头像：优先使用 FULLBODY_MAP；若传入的是 icons 头像则替换为 fullbody，并规范化路径
  const normalized = Array.isArray(items) ? items.map(it => {
    const name = it && it.name ? String(it.name) : '';
    const mapped = FULLBODY_MAP[name] || null;
    const isIcon = typeof it.avatarSrc === 'string' && it.avatarSrc.startsWith('images/icons/');
    const rawAvatar = mapped || (isIcon ? (FULLBODY_MAP['悟空'] || 'images/fullbody/wukong.png') : it.avatarSrc);
    const finalAvatar = safeAssetPath(rawAvatar || (FULLBODY_MAP['悟空'] || 'images/fullbody/wukong.png'));
    return { ...it, avatarSrc: finalAvatar };
  }) : [];
  d.items = normalized;
  d.onComplete = (typeof onComplete === 'function') ? onComplete : null; // 新增：结束回调
  d.choiceRects = null; // 新增：当前对白项的选项按钮区域
  if (!d.imgCache) d.imgCache = new Map();
  // 预加载头像（使用规范化后的 d.items）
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
  // 优先从对话缓存取，兜底从全局头像缓存取
  let img = null;
  if (d.imgCache && item.avatarSrc) {
    img = d.imgCache.get(item.avatarSrc) || AVATAR_CACHE.get(item.avatarSrc) || null;
  }
  // 若未命中，触发一次懒加载（避免重复请求由 pending 集合保护）
  if (!img && item.avatarSrc) {
    try {
      requestAvatar(item.avatarSrc);
      // 同步加载到对话专用缓存，加载完成后下一帧可显示
      loadImageToCache(item.avatarSrc, d.imgCache).catch(() => {});
    } catch (_) {}
  }

  // 头像直径与位置（小屏适配：在小宽度设备上缩小头像，避免遮挡）
  const shortSide = Math.min(W, H);
  let avD = Math.min(Math.max(panelH * 0.9, 88), Math.min(160, H * 0.32)); // 基准尺寸
  if (shortSide <= 360) avD *= 0.68;      // 极小屏（如老款小屏手机）
  else if (shortSide <= 400) avD *= 0.75; // 小屏
  else if (shortSide <= 430) avD *= 0.82; // 中小屏
  avD = Math.max(72, Math.round(avD));    // 保底与取整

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

  // 是否存在选项；若有，为选项预留高度（根据按钮数量动态计算）
  const hasChoices = Array.isArray(item.choices) && item.choices.length > 0;
  let choicesH = 0;           // 面板内按钮区高度（动态计算）
  let choicesGapTop = 0;      // 正文与按钮区之间的间距
  let measuredChoices = null;
  if (hasChoices) {
    ctx.font = '15px sans-serif';
    const gap = 12;
    const btnH = 34;
    const btns = item.choices.map(c => {
      const text = String(c.text || '');
      const tw = ctx.measureText(text).width;
      const w = Math.max(80, Math.min(textMaxW, tw + 28));
      return { w, h: btnH, text };
    });
    const totalH = btns.length * btnH + (btns.length - 1) * gap;
    choicesH = totalH;
    choicesGapTop = 8;
    measuredChoices = { gap, btnH, btns, totalH };
  }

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

    // 竖排按钮：左对齐，逐个向下排列，避免水平溢出
    ctx.font = '15px sans-serif';
    const gap = measuredChoices ? measuredChoices.gap : 12;
    const btnH = measuredChoices ? measuredChoices.btnH : 34;

    d.choiceRects = [];
    let y = areaY;
    const btns = measuredChoices ? measuredChoices.btns : item.choices.map(c => {
      const text = String(c.text || '');
      const tw = ctx.measureText(text).width;
      const w = Math.max(80, Math.min(areaW, tw + 28));
      return { w, h: btnH, text };
    });
    btns.forEach((b, i) => {
      const bw = b.w;

      drawRoundedRect(ctx, areaX, y, bw, btnH, 8);
      ctx.fillStyle = '#2a4a6b';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#69b1ff88';
      ctx.stroke();

      // 文本（超长自动截断省略）
      const text = b.text;
      let show = text;
      let tw = ctx.measureText(show).width;
      const maxTextW = bw - 20;
      if (tw > maxTextW) {
        while (show.length > 0 && ctx.measureText(show + '…').width > maxTextW) {
          show = show.slice(0, -1);
        }
        show = show + '…';
        tw = ctx.measureText(show).width;
      }
      ctx.fillStyle = '#eaf4ff';
      ctx.fillText(show, areaX + (bw - tw) / 2, y + btnH / 2 + 5);

      d.choiceRects.push({ x: areaX, y, w: bw, h: btnH, index: i });
      y += btnH + gap;
    });

    // 左下角“请选择”提示（保持在面板内）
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

// 顶层工具函数：计算地图物理边界
function getMapBounds() {
  const hasMap =
    state && state.cols && state.rows &&
    state.tileW && state.tileH &&
    state.mapX != null && state.mapY != null;

  if (!hasMap) {
    // 地图尚未就绪时安全回退到 ARENA，避免早期阶段出错
    return {
      l: ARENA.x,
      r: ARENA.x + ARENA.w,
      t: ARENA.y,
      d: ARENA.y + ARENA.h,
      x: ARENA.x,
      y: ARENA.y,
      w: ARENA.w,
      h: ARENA.h,
    };
  }

  const w = state.cols * state.tileW;
  const h = state.rows * state.tileH;

  return {
    l: state.mapX,
    r: state.mapX + w,
    t: state.mapY,
    d: state.mapY + h,
    x: state.mapX,
    y: state.mapY,
    w,
    h,
  };
}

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
  text: '#d9e2ef',
  // 新增：边界颜色（蓝黑色）
  arenaBoundary: '#0b2d4d',
  mapBoundary: '#0b2d4d'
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
  stopSpeed: 0.03,
  collisionRestitution: 0.98,
  maxPull: 140,      // 拖拽最大长度（像素）
  powerK: 1.5,       // 力量转换系数（原先较小，现调大到 2.5）
  damageK: 2.5,       // 伤害与相对速度的换算系数（可调）
  minDamage: 1,
  pairHitCooldownMs: 220, // 同一对碰撞的伤害冷却（避免重复结算）
  healPerSec: 8,
  nearStopSpeed: 0.06 // 新增：接近静止的阈值（用于放宽“可继续操作/切换”判定）
};

const DEFAULT_BALL_R = 16;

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
  zoomMin: 0.5,
  zoomMax: 2.2,
  followLerp: 0.20,   // 跟随插值强度（0.05~0.3可调）
  holdMs: 900,        // 新增：相机对焦保持时间（毫秒）
  zoomGlobal: 1.0     // 新增：对话期间的全局视图缩放
};

// 新增：请菩萨设置
const PRAY = {
  range: 200           // 搜索“附近”的最大距离（像素）
};

// 地图细分倍率（>1 表示把每个格子切成 k×k 个小格）
const MAP_SUBDIV = 1;
// 新增：关卡文件列表（至少6个条目，包含 demo + 5 关）
const LEVEL_FILES = [
  'maps/demo.txt',
  'maps/level1.txt',
  'maps/level2.txt',
  'maps/level3.txt',
  'maps/level4.txt',
  'maps/level5.txt'
];

// 新增：按当前关卡文件名加载 dialogs/{basename}.json
async function loadDialogConfigForCurrentLevel() {
  const currentFile = LEVEL_FILES[state.levelIndex] || LEVEL_FILES[0];
  const basename = (currentFile.split('/').pop() || '').replace(/\.[^/.]+$/, '');
  const url = `dialogs/${basename}.json`;
  try {
    const text = await readTextAsset(url);
    if (!text) throw new Error('empty');
    const json = JSON.parse(text);
    state.dialogConfig = json;
    try { console.log('[dialog] loaded', url); } catch (_) {}
    return true;
  } catch (e) {
    try { console.warn('[dialog] no config, fallback:', url, e && e.message ? e.message : e); } catch (_) {}
    state.dialogConfig = null;
    return false;
  }
}

// 新增：神器拾取触发对白
function tryTriggerDialogArtifactPickup(ball, type) {
    const cfg = state.dialogConfig && state.dialogConfig.triggers && state.dialogConfig.triggers.artifact_pickup;
    if (!Array.isArray(cfg) || cfg.length === 0) return;

    for (const t of cfg) {
        const matchType = !t.when || !t.when.type || t.when.type === type;
        const matchTeam = !t.when || !t.when.team || t.when.team === ball.team;
        if (!matchType || !matchTeam) continue;

        const key = `artifact:${type}:${ball.team}`;
        if (t.first_time && state.dialogFlags.fired.has(key)) continue;
        state.dialogFlags.fired.add(key);

        // 动态套用触发者头像/姓名
        const items = applyTriggerActor(t.dialog || [], ball);

        startDialogue(items);
        break; // 只触发一次
    }
}

// 新增：首次进入瓦片/区域触发对白
function checkEnterTileTriggers(ball, rr, cc) {
    const arr = state.dialogConfig && state.dialogConfig.triggers && state.dialogConfig.triggers.enter_tile;
    if (!Array.isArray(arr) || arr.length === 0) return;

    for (const t of arr) {
        // 坐标匹配：支持单点或矩形
        const inRect = t.rect && rr >= Math.min(t.rect.r1, t.rect.r2) && rr <= Math.max(t.rect.r1, t.rect.r2) &&
                       cc >= Math.min(t.rect.c1, t.rect.c2) && cc <= Math.max(t.rect.c1, t.rect.c2);
        const inPoint = (typeof t.r === 'number' && typeof t.c === 'number') && (rr === t.r && cc === t.c);
        if (!inRect && !inPoint) continue;

        // 队伍匹配
        const teamOk =
            (t.team && t.team === ball.team) ||
            (!t.team && (t.first_time_any_team ? true : (ball.team === 'player' || ball.team === 'tangseng')));
        if (!teamOk) continue;

        const key = `enter:${rr},${cc}:${t.team || 'any'}`;
        if ((t.first_time || t.first_time_any_team) && state.dialogFlags.tileEntered.has(key)) continue;
        state.dialogFlags.tileEntered.add(key);

        // 动态套用触发者头像/姓名
        const items = applyTriggerActor(t.dialog || [], ball);

        startDialogue(items);
        break; // 只触发一次
    }
}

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
  // 新增：解析头部元数据（例如 "# turnsToFailure=10" 或 "// turnsToFailure=10"）
  const rawLines = String(text || '').split(/\r?\n/);
  const meta = {}; // 关卡元数据（可选）：例如 { turnsToFailure: 12 }
  const lines = [];
  for (const raw of rawLines) {
    const line = (raw || '').trim();
    if (!line) continue;
    const m = line.match(/^(?:#|\/\/ )?\/?(?:#|\/\/)?\s*([A-Za-z_]\w*)\s*=\s*(.+)$/);
    if (m) {
      const key = m[1];
      const val = m[2].trim();
      if (key === 'turnsToFailure') {
        const v = parseInt(val, 10);
        if (!Number.isNaN(v)) meta.turnsToFailure = v;
      } else if (key === 'tutorial') {
        // 支持 tutorial 元数据：true/false 或 1/0
        meta.tutorial = (val === '1' || /^(true|yes|on)$/i.test(val));
      }
      continue; // 注释元数据行不进入关卡网格
    }
    // 新增：忽略普通注释行（以 # 或 // 开头但不是元数据）
    if (/^(#|\/\/)/.test(line)) continue;

    // 常规关卡行
    lines.push(line);
  }

  const rows = lines.length;
  const cols = Math.max(0, ...lines.map(l => l.length));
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
  return { grid, rows, cols, spawns, meta };
}

// 细分关卡网格：把每个瓦片放大为 k×k，并将出生点/目标等同步放大
function upscaleLevel(level, k) {
  if (!k || k <= 1) return level;
  const { grid, rows, cols, spawns } = level;
  const meta = (level && level.meta) ? { ...level.meta } : {};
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

  return { grid: newGrid, rows: newRows, cols: newCols, spawns: newSpawns, meta: level.meta || {} };
}

// 将瓦片坐标转换为像素中心点
function tileCenter(rc) {
  const x = state.mapX + (rc.c + 0.5) * state.tileW;
  const y = state.mapY + (rc.r + 0.5) * state.tileH;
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
  const c = Math.floor((x - state.mapX) / state.tileW);
  const r = Math.floor((y - state.mapY) / state.tileH);
  if (r < 0 || c < 0 || r >= state.rows || c >= state.cols) return '.';
  return state.terrainGrid[r][c];
}

// 根据球与地形返回有效摩擦（乘子越接近1越滑）
function terrainFrictionFor(ball, x, y) {
  const ch = terrainCodeAt(x, y);
  const base = ((TERRAIN[ch] && TERRAIN[ch].friction != null) ? TERRAIN[ch].friction : PHYS.friction);

  // 妖洞：我方高摩擦（更粘），敌方不受影响（用全局默认摩擦）
  if (ch === 'y') {
    if (ball.team === 'enemy') {
      return PHYS.friction;
    }
    // 我方（玩家+唐僧）在妖洞更粘：取地形与阈值的较小值
    return Math.min(base, 0.965);
  }

  // 角色特性：八戒水路、悟空山地更滑
  if (ball && ball.name && ball.name.indexOf('八戒') >= 0 && (ch === 's' || ch === 'd')) {
    return Math.max(base, 0.996);
  }
  if (ball && ball.name && ball.name.indexOf('悟空') >= 0 && ch === 'm') {
    return Math.max(base, 0.996);
  }
  return base;
}

// 尝试从 URL 加载文本地图；失败则不抛错（支持微信小游戏/浏览器）
async function loadLevelFromUrl(url) {
  try {
    // 统一读取文本（兼容微信小游戏与浏览器）
    const raw = await readTextAsset(url);
    if (!raw) {
      console.warn('[map] readTextAsset failed for', url);
      return false;
    }
    // 去除 UTF-8 BOM，统一换行
    const text = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

    // 解析与细分
    let lvl = parseLevelFromText(text);
    lvl = upscaleLevel(lvl, MAP_SUBDIV);

    // 写入地图与尺寸
    state.terrainGrid = lvl.grid;
    state.rows = lvl.rows;
    state.cols = lvl.cols;

    const minTile = DEFAULT_BALL_R * 2 + 4;
    const tileSize = Math.max(
      minTile,
      Math.floor(Math.min(ARENA.w / state.cols, ARENA.h / state.rows))
    );
    state.tileW = tileSize;
    state.tileH = tileSize;

    const mapW = state.tileW * state.cols;
    const mapH = state.tileH * state.rows;
    state.mapX = ARENA.x;
    state.mapY = (mapH <= ARENA.h)
      ? ARENA.y + Math.floor((ARENA.h - mapH) / 2)
      : ARENA.y;

    state.spawns = lvl.spawns;
    state.turnsToFailure = (lvl.meta && typeof lvl.meta.turnsToFailure === 'number')
      ? lvl.meta.turnsToFailure
      : (state.turnsToFailure ?? null);

    // 记录关卡名与文件
    state.levelFile = url;
    state.lastLoadedMeta = lvl.meta || {};
    return true;
  } catch (e) {
    console.error('loadLevelFromUrl 失败：', e);
    return false;
  }
}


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
    this.r = opts.r || DEFAULT_BALL_R;
    this.m = opts.m || this.r * this.r * 0.02;

    this.maxHp = (opts.maxHp != null ? opts.maxHp : 100);
    this.hp = (opts.hp != null ? opts.hp : this.maxHp);

    this.x = opts.x; this.y = opts.y;
    this.vx = 0; this.vy = 0;
    this.alive = true;
    this.movedThisTurn = false; // 新增：本回合是否已主动移动
    this.caveHome = opts.caveHome || null; // 归属妖洞（若为敌人）

    // 新增：神器属性
    this.artifactType = null;       // ARTIFACTS.types.IMMUNITY | ARTIFACTS.types.LIGHTNING | null
    this.artifactActive = false;    // 是否激活
    this.artifactHits = 0;          // 被攻击计数（达到阈值后释放）
    // 新增：记录上次所在瓦片（行、列），用于“首次进入某瓦片/区域”触发
    this.lastTileRC = null;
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
  // 新增：基于地图的回合失败限制与“玩家回合计数”
  turnsToFailure: null,  // 来自地图元数据；null 表示不启用
  playerTurnCount: 0,    // 仅在玩家回合开始时 +1
  // 短时提示：玩家回合开始时显示“剩余回合数”
  turnsWarningText: null,
  turnsWarningUntil: 0,
  turnsWarningDurationMs: 2000,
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
  buttonEnd: { x: ARENA.x + ARENA.w - 120, y: ARENA.y + ARENA.h - 60, w: 100, h: 40 },
  // 新增：“请菩萨”按钮与回合内使用标志
  buttonPray: { x: ARENA.x + ARENA.w - 240, y: ARENA.y + ARENA.h - 60, w: 100, h: 40 },
  // prayUsedTurn: false, // 取消该标记
  msg: '',
  waitAIShot: false,
  tangLocked: true, // 新增：唐僧初始被关着
  // 地图/地形
  terrainGrid: null,
  rows: 0,
  cols: 0,
  tileW: 32,
  tileH: 32,
  mapX: ARENA.x,
  mapY: ARENA.y,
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
  // 新增：每关对话配置与触发标记
  dialogConfig: null, // 当前关的对话配置（来自 dialogs/{basename}.json）
  dialogFlags: {
    fired: new Set(),       // 触发器已触发标记（如 artifact_pickup 的“首次”）
    tileEntered: new Set()  // 瓦片进入已触发标记（enter_tile 的“首次”）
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

  lightningAppliedAtGameStart: false,

  // 新增：关卡信息与覆盖层（初始值）
  levelInfo: {
    name: '黄凤岭',
    next: '请提供下一关名'
  },
  overlay: {
    levelIntro: true,  // 进入第一关时显示开始页
    levelClear: false  // 通关后显示通关页
  },
  // 新增：关卡进度
  levelIndex: 0,          // 当前关卡索引（对应 LEVEL_FILES）
  levelFile: null,        // 当前关卡文件路径
  lastLoadedMeta: null,   // 最近一次解析到的地图元数据

  // 教程模式（四步：0按下拖拽 -> 1松手发射 -> 2击飞小妖 -> 3送唐僧到出口）
  tutorialMode: false,
  tutorialStep: 0,
  tutorialHintText: null,
  _tutorialDragDown: false,   // 是否按下并开始拖拽
  _tutorialReleased: false,   // 是否松手发射
  _tutorialEnemyHit: false    // 是否命中过小妖（造成伤害）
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
  // state.prayUsedTurn = false; // 取消该标记：每局不再重置
  state.playerTurnCount = 0; // 新增：每局开始时重置玩家回合计数
  state.lightningAppliedAtGameStart = false; // 新增：重置闪电AOE首回合触发标志

  // 新增：重置机关状态
  state.mechanisms.gates.clear();
  state.mechanisms.switches.clear();
  state.mechanisms.rotateDoors.clear();

  // 新增：教程状态初始化（默认关闭）
  state.tutorialMode = false;
  state.tutorialStep = 0;
  state.tutorialHintText = null;
  state._tutorialDragDown = false;
  state._tutorialReleased = false;
  state._tutorialEnemyHit = false;

  // 若未加载地图，不使用内置 DEMO_MAP；保持空地形并使用默认配置
  if (!state.terrainGrid) {
    console.warn('[map] no terrainGrid loaded; skipping built-in demo map');
    state.rows = 0;
    state.cols = 0;
    state.tileW = state.tileW || 32;
    state.tileH = state.tileH || 32;
    state.mapX = ARENA.x;
    state.mapY = ARENA.y;
    state.spawns = { players: [], enemies: [], tang: null, wells: [], goalCells: [] };
    state.turnsToFailure = (state.turnsToFailure != null ? state.turnsToFailure : null);
    // 教程模式保持默认关闭；若外部关卡提供元数据将由加载流程设置
  }

  // 基于地图中的 G 单元格计算“出口”矩形（若无 G，保持默认 GOAL）
  state.goalRect = null;
  if (state.spawns && state.spawns.goalCells && state.spawns.goalCells.length) {
    let minR = Infinity, minC = Infinity, maxR = -1, maxC = -1;
    for (const rc of state.spawns.goalCells) {
      if (rc.r < minR) minR = rc.r;
      if (rc.c < minC) minC = rc.c;
      if (rc.r > maxR) maxR = rc.r;
      if (rc.c > maxC) maxC = rc.c;
    }
    // 修正：目标矩形应以 mapX/mapY 为基准，而不是 ARENA.x/y
    const x0 = state.mapX + minC * state.tileW;
    const y0 = state.mapY + minR * state.tileH;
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
    { name: '悟空', color: COLORS.player[0], r: 18, maxHp: 100, avatarSrc: 'images/icons/icon-test.png' },
    { name: '八戒', color: COLORS.player[1], r: 20, maxHp: 120, avatarSrc: 'images/icons/boar.png' },
    { name: '沙僧', color: COLORS.player[2], r: 18, maxHp: 110, avatarSrc: 'images/icons/bald-man-face-with-beard-and-sunglasses.png' }
  ];
  playerData.forEach((pd, i) => {
    let pos;
    if (state.spawns && state.spawns.players && state.spawns.players[i]) {
      const c = tileCenter(state.spawns.players[i]);
      pos = { x: c.x, y: c.y };
    } else {
      pos = { x: P0.x + i * spacing, y: P0.y + (i % 2) * spacing * 0.6 };
    }
    // 新增：对初始位置做一次“安全点校正”，避免嵌入墙体
    pos = spawnSafePosition(pos.x, pos.y, pd.r);

    state.balls.push(new Ball({
      ...pd,
      team: 'player',
      selectable: true,
      x: pos.x, y: pos.y
    }));
  });

  // 唐僧：T 或默认右上
  let tsPos = { x: ARENA.x + ARENA.w - 140, y: ARENA.y + 100 };
  if (state.spawns && state.spawns.tang) tsPos = tileCenter(state.spawns.tang);
  // 新增：唐僧也做一次安全校正
  tsPos = spawnSafePosition(tsPos.x, tsPos.y, 16);

  const ts = new Ball({
    name: '唐僧',
    team: 'tangseng',
    selectable: false,
    color: COLORS.tangseng,
    r: 16, maxHp: 120,
    x: tsPos.x, y: tsPos.y,
    avatarSrc: 'images/icons/gufeng_guzhuang_tangseng.png'
  });
  state.balls.push(ts);

  // 设定治疗井（使用预设列表）
  // 修正：泉水位置做一次“安全点校正”，避免生成在墙体(w)内
  state.healWells = HEAL_WELLS.map(w => {
    const safe = spawnSafePosition(w.x, w.y, w.r);
    return { x: safe.x, y: safe.y, r: w.r };
  });

  // 新增：初始化神器（免疫、闪电）在安全位置
  state.artifacts = [];
  {
    const p1 = spawnSafePosition(ARENA.x + 140, ARENA.y + 140, ARTIFACTS.radius);
    state.artifacts.push(new Artifact(ARTIFACTS.types.IMMUNITY, p1.x, p1.y));
  }
  {
    const p2 = spawnSafePosition(ARENA.x + ARENA.w - 220, ARENA.y + ARENA.h - 140, ARTIFACTS.radius);
    state.artifacts.push(new Artifact(ARTIFACTS.types.LIGHTNING, p2.x, p2.y));
  }

  // 敌人数量：一般为我方的 1.5~3 倍；若地图 E 点更多，则至少等于地图数量
  const playerCount = state.balls.filter(b => b.team === 'player').length;
  
  // 新增：难度随通关次数增长
  const clears = state.clears || 0;
  let minF = RULES.enemyCountFactorMin + clears * RULES.enemyCountFactorMinPerClear;
  let maxF = RULES.enemyCountFactorMax + clears * RULES.enemyCountFactorMaxPerClear;
  const capF = (RULES.enemyCountFactorMaxCap != null ? RULES.enemyCountFactorMaxCap : Infinity);
  minF = Math.min(minF, capF);
  maxF = Math.min(maxF, capF);
  if (maxF <= minF) maxF = minF + 0.1; // 保证范围有效
  
  const factor = minF + Math.random() * (maxF - minF);
  let desiredCount = Math.round(playerCount * factor);
  const mapEnemySpawns = (state.spawns && state.spawns.enemies) ? state.spawns.enemies : [];
  if (mapEnemySpawns.length > desiredCount) desiredCount = mapEnemySpawns.length;

  // 敌人出生点生成：优先妖洞(y)内采样，其次地图E点，最后右半场兜底
  const enemySpawnPositions = [];
  const minSpacing = (RULES.enemySpawnMinSpacing != null ? RULES.enemySpawnMinSpacing : 34);
  const attemptsMax = (RULES.enemyCaveSpawnAttempts != null ? RULES.enemyCaveSpawnAttempts : 400);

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
      // 修正：基于 mapX/mapY 计算像素基准
      const x0 = state.mapX + cell.c * state.tileW;
      const y0 = state.mapY + cell.r * state.tileH;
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
  const retaliateRatioCap = (RULES.enemyRetaliateRatioCap != null ? RULES.enemyRetaliateRatioCap : 0.95);
  const retaliateRatio = Math.min(
    RULES.enemyRetaliateRatio + clears * RULES.enemyRetaliateRatioPerClear,
    retaliateRatioCap
  );

  // 预扫描：E 的像素中心以及“归属巡逻半径”
  const caveCentersFromE = (state.spawns?.enemies || []).map(rc => tileCenter(rc));
  const patrolTiles = (RULES.enemyCavePatrolRadiusTiles != null ? RULES.enemyCavePatrolRadiusTiles : RULES.enemyCaveRadiusTiles);
  const patrolRadiusPx = patrolTiles * state.tileW;
  const nearestCenter = (centers, pos) => {
    if (!centers || centers.length === 0) return null;
    let best = null, bd = Infinity;
    for (const c of centers) {
      // 修正：fallback 也要用 mapX/mapY
      const cx = c.x ?? (state.mapX + (c.c + 0.5) * state.tileW);
      const cy = c.y ?? (state.mapY + (c.r + 0.5) * state.tileH);
      const d = Math.hypot(cx - pos.x, cy - pos.y);
      if (d < bd) { bd = d; best = { x: cx, y: cy }; }
    }
    return best;
  };

  for (let i = 0; i < desiredCount; i++) {
    // 敌人位置也做一次“安全点校正”，避免嵌墙
    const raw = enemySpawnPositions[i];
    const safe = spawnSafePosition(raw.x, raw.y, 18);
    const pos = { x: safe.x, y: safe.y };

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
      avatarSrc: retaliate ? 'images/icons/a-1f479.png' : 'images/icons/mohangkuMOOOK-emo.png'
    }));
  }

  // 在创建完玩家/敌人球体后，规范化头像路径（修复含 % 编码的文件名）
  for (const b of state.balls) {
    if (b && b.avatarSrc) b.avatarSrc = toPngIfIcon(safeAssetPath(b.avatarSrc));
  }
  // 兜底：再做一次 icons/*.svg -> .png 转换，避免遗漏
  for (const b of state.balls) {
    if (!b) continue;
    if (b.avatarSrc) b.avatarSrc = toPngIfIcon(b.avatarSrc);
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
  // 使用地图边界（若已加载），否则回退到 ARENA 边界
  const getMapBounds = () => {
    const hasMap = state && state.rows > 0 && state.cols > 0 && state.tileW && state.tileH;
    if (hasMap) {
      const l = state.mapX;
      const t = state.mapY;
      const r = l + state.tileW * state.cols;
      const d = t + state.tileH * state.rows;
      return { l, r, t, d };
    }
    return { l: ARENA.x, r: ARENA.x + ARENA.w, t: ARENA.y, d: ARENA.y + ARENA.h };
  };

  const R = getMapBounds();
  const l = R.l + b.r, r = R.r - b.r;
  const t = R.t + b.r, d = R.d - b.r;

  if (b.x < l) { b.x = l; b.vx = -b.vx * PHYS.wallBounce; }
  else if (b.x > r) { b.x = r; b.vx = -b.vx * PHYS.wallBounce; }

  if (b.y < t) { b.y = t; b.vy = -b.vy * PHYS.wallBounce; }
  else if (b.y > d) { b.y = d; b.vy = -b.vy * PHYS.wallBounce; }
}

// 球与“墙(w)”瓦片的碰撞分离与速度修正
function collideBallWithSolidTiles(b) {
  if (!state.terrainGrid) return;

  // 先做基于“地图边界”的弹回，确保小球不出界
  const mx = state.mapX;
  const my = state.mapY;
  const mw = state.tileW * state.cols;
  const mh = state.tileH * state.rows;

  // 地图矩形边界反弹
  if (b.x - b.r < mx) {
    b.x = mx + b.r;
    b.vx = -b.vx * PHYS.wallBounce;
  } else if (b.x + b.r > mx + mw) {
    b.x = mx + mw - b.r;
    b.vx = -b.vx * PHYS.wallBounce;
  }
  if (b.y - b.r < my) {
    b.y = my + b.r;
    b.vy = -b.vy * PHYS.wallBounce;
  } else if (b.y + b.r > my + mh) {
    b.y = my + mh - b.r;
    b.vy = -b.vy * PHYS.wallBounce;
  }

  const r = b.r;
  // 修正：用 mapX/mapY 计算可能重叠的瓦片范围
  const minCol = Math.max(0, Math.floor((b.x - r - state.mapX) / state.tileW));
  const maxCol = Math.min(state.cols - 1, Math.floor((b.x + r - state.mapX) / state.tileW));
  const minRow = Math.max(0, Math.floor((b.y - r - state.mapY) / state.tileH));
  const maxRow = Math.min(state.rows - 1, Math.floor((b.y + r - state.mapY) / state.tileH));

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

        // 修正：瓦片矩形的像素坐标改为基于 mapX/mapY
        const rx = state.mapX + cc * state.tileW;
        const ry = state.mapY + rr * state.tileH;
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

          // 反弹：沿法线分量按恢复系数反射
          const vn = b.vx * nxn + b.vy * nyn;
          if (vn < 0) {
            const e = PHYS.wallBounce;
            b.vx -= (1 + e) * vn * nxn;
            b.vy -= (1 + e) * vn * nyn;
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

          // 反弹：沿法线分量按恢复系数反射
          const vn = b.vx * nxn + b.vy * nyn;
          if (vn < 0) {
            const e = PHYS.wallBounce;
            b.vx -= (1 + e) * vn * nxn;
            b.vy -= (1 + e) * vn * nyn;
          }
          corrected = true;
        }
      }
    }
    if (!corrected) break;
  }
}

// 新增：判断固体格（墙/未开门/未开转盘）
function isSolidTile(rr, cc) {
  if (!state.terrainGrid) return false;
  if (rr < 0 || rr >= state.rows || cc < 0 || cc >= state.cols) return true;
  const ch = state.terrainGrid[rr][cc];
  if (ch === 'w') return true;
  if (ch === 'O') {
    const key = `${rr},${cc}`;
    const g = (state.mechanisms && state.mechanisms.gates) ? state.mechanisms.gates.get(key) : null;
    return !(g && g.open);
  }
  if (ch === 'R') {
    const key = `${rr},${cc}`;
    const d = (state.mechanisms && state.mechanisms.rotateDoors) ? state.mechanisms.rotateDoors.get(key) : null;
    return !(d && d.open);
  }
  return false;
}

// 新增：像素点是否位于固体格
function isSolidAtPixel(x, y) {
  const cc = Math.floor((x - state.mapX) / state.tileW);
  const rr = Math.floor((y - state.mapY) / state.tileH);
  return isSolidTile(rr, cc);
}

// 新增：将给定半径的球的出生点“吸附”到安全位置
function spawnSafePosition(x, y, r) {
  // 1) 先用瓦片分离函数多迭代几次，把可能的轻微穿透推出去
  const temp = { x, y, r, vx: 0, vy: 0 };
  for (let i = 0; i < 6; i++) {
    const bx = temp.x, by = temp.y;
    collideBallWithSolidTiles(temp);
    if (Math.hypot(temp.x - bx, temp.y - by) < 0.5) break;
  }
  if (!isSolidAtPixel(temp.x, temp.y)) return { x: temp.x, y: temp.y };

  // 2) 若仍在固体里，按格子做“曼哈顿螺旋”搜索最近的非固体格中心
  // 修正：出生点螺旋搜索的起始格坐标计算改为基于 mapX/mapY
  const startC = Math.floor((temp.x - state.mapX) / state.tileW);
  const startR = Math.floor((temp.y - state.mapY) / state.tileH);
  const maxD = 8; // 最远搜索格半径（可调）
  for (let d = 1; d <= maxD; d++) {
    for (let rr = startR - d; rr <= startR + d; rr++) {
      for (let cc = startC - d; cc <= startC + d; cc++) {
        // 只考察“环”边界，减少重复
        if (rr !== startR - d && rr !== startR + d && cc !== startC - d && cc !== startC + d) continue;
        if (!isSolidTile(rr, cc)) {
          const c = tileCenter({ r: rr, c: cc });
          return { x: c.x, y: c.y };
        }
      }
    }
  }
  // 3) 仍未找到时，回退到场地中心
  return { x: ARENA.x + ARENA.w / 2, y: ARENA.y + ARENA.h / 2 };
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

  // 依据“当前回合”决定主伤害方向（修复：避免我方在非反击的情况下被秒）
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

    // 如果这次碰撞不是敌对双方直接交战（例如友军互撞），直接返回
    if (!attacker || !defender) return;

    // 单次对唐僧伤害上限（锁定时更低）
    let dmgEff = dmg;
    if (defender.team === 'tangseng') {
      const cap = state.tangLocked ? 18 : 35;
      dmgEff = Math.min(dmgEff, cap);
    }

    // 新增：神器处理（仅当“防守方”持有神器时生效；不再触发掉落）
    let skipDefenderDamage = false;
    if (defender.artifactActive && defender.artifactType) {
      defender.artifactHits = (defender.artifactHits || 0) + 1;

      // 免疫神器：免疫本次伤害并按倍数反弹给攻击者
      if (defender.artifactType === ARTIFACTS.types.IMMUNITY) {
        skipDefenderDamage = true;
        const reflect = Math.round(dmgEff * ARTIFACTS.reflectDamageMultiplier);
        attacker.damage(Math.max(PHYS.minDamage, reflect));
      }

      // 注意：不再进行任何“掉落/释放”处理
    }

    // 正常承伤（若未被免疫）
    if (!skipDefenderDamage) {
      defender.damage(dmgEff);

      // 教程第2步 -> 第3步：首次命中敌人（造成伤害）视为完成“击飞小妖”
      if (state.tutorialMode && state.tutorialStep === 2 && defender.team === 'enemy' && !state._tutorialEnemyHit) {
        state._tutorialEnemyHit = true;
        state.tutorialStep = 3;
        state.tutorialHintText = '把唐僧送到出口 G';
      }
    }

    // 敌方有反击时，攻击方再承受一半反伤（保留原有规则）
    if (defender.team === 'enemy' && defender.retaliate) {
      attacker.damage(Math.floor(dmgEff / 2));
    }
    return;
  }

  // 回退：若处于非“player/ai”状态，按原速度大小规则（极少用到）
  const speedA = Math.hypot(a.vx, a.vy);
  const speedB = Math.hypot(b.vx, b.vy);
  const attacker = (speedA >= speedB) ? a : b;
  const defender = (attacker === a) ? b : a;

  let dmgEff = dmg;
  if (defender.team === 'tangseng') {
    const cap = state.tangLocked ? 18 : 35;
    dmgEff = Math.min(dmgEff, cap);
  }

  // 新增：神器处理（回退分支同样适用；不掉落）
  let skipDefenderDamage = false;
  if (defender.artifactActive && defender.artifactType) {
    defender.artifactHits = (defender.artifactHits || 0) + 1;

    if (defender.artifactType === ARTIFACTS.types.IMMUNITY) {
      skipDefenderDamage = true;
      const reflect = Math.round(dmgEff * ARTIFACTS.reflectDamageMultiplier);
      attacker.damage(Math.max(PHYS.minDamage, reflect));
    }
  }

  if (!skipDefenderDamage) {
    defender.damage(dmgEff);

    // 教程第2步 -> 第3步：首次命中敌人（造成伤害）视为完成“击飞小妖”
    if (state.tutorialMode && state.tutorialStep === 2 && defender.team === 'enemy' && !state._tutorialEnemyHit) {
      state._tutorialEnemyHit = true;
      state.tutorialStep = 3;
      state.tutorialHintText = '把唐僧送到出口 G';
    }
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
    // 帧率无关的摩擦：按 dt*60 做幂次缩放
    const fe = Math.pow(f, dt * 60);
    b.vx *= fe;
    b.vy *= fe;

    // 新增：与“墙(w)”瓦片的阻挡分离
    collideBallWithSolidTiles(b);

    wallBounce(b);

    // 新增：低速截断，避免长时间滑行
    const sp = Math.hypot(b.vx, b.vy);
    if (sp < PHYS.stopSpeed) {
      b.vx = 0;
      b.vy = 0;
    } else {
      state.inAction = true;
    }

    // 新增：对白触发 - 首次进入瓦片/区域
    if (state.terrainGrid && state.tileW && state.tileH) {
      const cc = Math.floor((b.x - state.mapX) / state.tileW);
      const rr = Math.floor((b.y - state.mapY) / state.tileH);
      if (rr >= 0 && cc >= 0 && rr < state.rows && cc < state.cols) {
        const last = b.lastTileRC;
        if (!last || last.r !== rr || last.c !== cc) {
          checkEnterTileTriggers(b, rr, cc);
          b.lastTileRC = { r: rr, c: cc };
        }
      }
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
    // 拾取检测：加入“闪电神器仅允许玩家可操作棋子拾取”的限制
    for (const af of state.artifacts) {
      if (af.collected) continue;
      for (const b of state.balls) {
        if (!b.alive) continue;
        if (af.checkPickup(b)) {
          // 限制：闪电神器仅允许玩家可操作的棋子拾取；唐僧不可拾取
          if (af.type === ARTIFACTS.types.LIGHTNING) {
            if (!(b.team === 'player' && b.selectable)) {
              continue;
            }
          }
          af.collected = true;
          b.artifactType = af.type;
          b.artifactActive = true;
          b.artifactHits = 0;
          // 可选：拾取闪光特效（复用现有效果系统的话可在此加入）
          tryTriggerDialogArtifactPickup(b, af.type);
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
    // 对话期间：固定观看全局视图（地图中心、全局缩放）
    if (state.dialog && state.dialog.active) {
      const targetZoom = clamp(CAMERA.zoomGlobal, CAMERA.zoomMin, CAMERA.zoomMax);
      const s = 1 - Math.pow(1 - CAMERA.followLerp, dt * 60);

      const R = getMapBounds();
      const centerX = R.x + R.w / 2;
      const centerY = R.y + R.h / 2;

      const nextZoom = state.camera.zoom + (targetZoom - state.camera.zoom) * s;
      const halfW = (ARENA.w / 2) / nextZoom;
      const halfH = (ARENA.h / 2) / nextZoom;

      let nx = state.camera.x + (centerX - state.camera.x) * s;
      let ny = state.camera.y + (centerY - state.camera.y) * s;

      // 将相机中心限制在“地图边界”而不是 ARENA
      nx = clamp(nx, R.l + halfW, R.r - halfW);
      ny = clamp(ny, R.t + halfH, R.d - halfH);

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

      // 基于目标缩放计算视窗半宽高
      const halfW = (ARENA.w / 2) / nextZoom;
      const halfH = (ARENA.h / 2) / nextZoom;

      // 死区尺寸：取视窗的 50% 作为安全区
      const marginX = Math.floor(halfW * 0.5);
      const marginY = Math.floor(halfH * 0.5);

      // 仅当目标越过安全区边界时，推动相机中心
      let desiredCamX = state.camera.x;
      let desiredCamY = state.camera.y;
      const dx = targetX - state.camera.x;
      const dy = targetY - state.camera.y;
      const maxDx = halfW - marginX;
      const maxDy = halfH - marginY;
      if (dx > maxDx) desiredCamX = targetX - maxDx;
      else if (dx < -maxDx) desiredCamX = targetX + maxDx;
      if (dy > maxDy) desiredCamY = targetY - maxDy;
      else if (dy < -maxDy) desiredCamY = targetY + maxDy;

      let nx = state.camera.x + (desiredCamX - state.camera.x) * s;
      let ny = state.camera.y + (desiredCamY - state.camera.y) * s;

      // 将相机中心限制在“地图边界”而不是 ARENA
      const R = getMapBounds();
      nx = clamp(nx, R.l + halfW, R.r - halfW);
      ny = clamp(ny, R.t + halfH, R.d - halfH);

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
    state.currentTurn = 'end';
    state.clears = (state.clears || 0) + 1;
    state.overlay = state.overlay || {};
    state.overlay.levelClear = true;
    state.msg = `胜利：护送唐僧成功！\n（已通关 ${state.clears} 次）`;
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

  // 用蓝黑色描出 ARENA 边界（UI 层）
  ctx.save();
  ctx.strokeStyle = COLORS.arenaBoundary;
  ctx.lineWidth = 2;
  ctx.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  ctx.restore();

  // 相机变换：只影响世界元素（地形、目标区、球体、拖拽箭头等）
  ctx.save();
  // 将绘制限制在场地内
  ctx.beginPath();
  ctx.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  ctx.clip();

  const overlayFit = state.overlay && (state.overlay.levelIntro || state.overlay.levelClear);
  const minZ = overlayFit ? 0.05 : CAMERA.zoomMin;
  const z = clamp(((state.camera && state.camera.zoom != null) ? state.camera.zoom : CAMERA.zoomDefault), minZ, CAMERA.zoomMax);
  // 将相机中心对齐到场地中心位置，再按缩放与相机位置变换
  ctx.translate(ARENA.x + ARENA.w / 2, ARENA.y + ARENA.h / 2);
  ctx.scale(z, z);
  ctx.translate(-state.camera.x, -state.camera.y);

  // 新增：用蓝黑色描出“地图矩形边界”（世界坐标，受相机影响）
  ctx.save();
  ctx.strokeStyle = COLORS.mapBoundary;
  ctx.lineWidth = Math.max(2, 3 / z); // 保持屏幕像素级可视粗细
  const mx = state.mapX, my = state.mapY;
  const mw = state.tileW * state.cols, mh = state.tileH * state.rows;
  ctx.strokeRect(mx, my, mw, mh);
  ctx.restore();

  // 地形底图（世界坐标，受相机影响）
  // 新增：时间（用于机关动画）
  const t = now();
  if (state.terrainGrid) {
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const ch = state.terrainGrid[r][c];
        const def = TERRAIN[ch] || TERRAIN['.'];
        const x = state.mapX + c * state.tileW;
        const y = state.mapY + r * state.tileH;
        ctx.fillStyle = def.color;
        // 墙：半格厚度视觉填充（竖向内条）
        if (ch === 'w') {
          const thick = Math.floor(Math.min(state.tileW, state.tileH) / 2);
          const wx = x + Math.floor((state.tileW - thick) / 2);
          ctx.fillRect(wx, y, thick, state.tileH);
        } else {
          ctx.fillRect(x, y, state.tileW, state.tileH);
        }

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
      // 在绘制前规范化路径并触发加载（兼容微信/浏览器）
      const src = toPngIfIcon(safeAssetPath(b.avatarSrc));
      if (src && src !== b.avatarSrc) b.avatarSrc = src;
      // 预加载（使用通用加载器，内部兼容 wx.createImage/new Image）
      requestAvatar(b.avatarSrc);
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
  ctx.save();
  ctx.strokeStyle = COLORS.arenaBoundary;
  ctx.lineWidth = 2;
  ctx.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  ctx.restore();

  // UI：回合信息面板（左上角，不受相机影响）
  ctx.font = '14px sans-serif';
  const roundNum = Math.max(1, state.playerTurnCount || 1);
  const whoText = (state.currentTurn === 'player') ? '玩家回合' :
                  (state.currentTurn === 'ai') ? '敌方回合' : '游戏结束';
  const infoText = (state.currentTurn === 'end') ? whoText : `第 ${roundNum} 回合 · ${whoText}`;
  const panelX = ARENA.x + 12;
  const panelY = ARENA.y + 12;
  const textW = ctx.measureText(infoText).width;
  const panelW = textW + 16;
  const panelH = 28;
  drawRoundedRect(ctx, panelX, panelY, panelW, panelH, 8);
  ctx.fillStyle = 'rgba(17,24,39,0.78)';
  ctx.fill();
  ctx.strokeStyle = '#94a3b866';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(infoText, panelX + 8, panelY + 18);

  // 结束回合按钮（仅玩家回合显示）
  if (state.currentTurn === 'player') {
    const btn = state.buttonEnd;
    ctx.fillStyle = COLORS.uiButton;
    ctx.fillRect(btn.x, btn.y, btn.w, btn.h);
    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(btn.x, btn.y, btn.w, btn.h);
    ctx.fillStyle = COLORS.uiButtonText;
    const t = '结束回合';
    const endTw = ctx.measureText(t).width; // 修复：避免与下方重复声明
    ctx.fillText(t, btn.x + (btn.w - endTw) / 2, btn.y + 26);
    // 提示（若有球在动则按钮不可用）
    if (state.inAction) {
      ctx.fillStyle = '#f8a';
      ctx.font = '12px sans-serif';
      // 底部时把提示画在按钮上方，避免出屏
      const tipBelowY = btn.y + btn.h + 16;
      const tipY = (tipBelowY > H - 8) ? (btn.y - 8) : tipBelowY;
      ctx.fillText('等待停止后可操作', btn.x - 6, tipY);
    }

    // 新增：请菩萨按钮
    const pbtn = state.buttonPray;
    const disabled = state.inAction || (state.dialog && state.dialog.active);
    ctx.save();
    ctx.fillStyle = disabled ? 'rgba(31,59,91,0.5)' : COLORS.uiButton;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.fillRect(pbtn.x, pbtn.y, pbtn.w, pbtn.h);
    ctx.strokeRect(pbtn.x, pbtn.y, pbtn.w, pbtn.h);
    ctx.fillStyle = COLORS.uiButtonText;
    ctx.font = '16px sans-serif';
    const pt = '请菩萨';
    const prayTw = ctx.measureText(pt).width; // 修复：使用不同变量名
    ctx.fillText(pt, pbtn.x + (pbtn.w - prayTw) / 2, pbtn.y + pbtn.h / 2 + 6);
    ctx.restore();
  }

  // 玩家回合开始时的“剩余回合数”短时提示
  if (state.turnsWarningText && state.turnsWarningUntil > now() && state.currentTurn !== 'end') {
    const tLeft = state.turnsWarningUntil - now();
    const tDur = state.turnsWarningDurationMs || 2000;
    const alpha = Math.max(0, Math.min(1, tLeft / tDur));

    ctx.save();
    // 背板
    const text = state.turnsWarningText;
    const padding = 12;
    ctx.font = '20px sans-serif';
    const metrics = ctx.measureText(text);
    const w2 = metrics.width + padding * 2;
    const h2 = 20 + padding * 2;
    const x2 = (W - w2) / 2;
    const y2 = 20;

    ctx.globalAlpha = 0.6 * alpha;
    ctx.fillStyle = '#000';
    ctx.fillRect(x2, y2, w2, h2);

    ctx.globalAlpha = 1 * alpha;
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x2 + padding, y2 + padding + 14);

    ctx.restore();
  } else {
    // 到期后清理
    if (state.turnsWarningUntil > 0 && state.turnsWarningUntil <= now()) {
      state.turnsWarningText = null;
      state.turnsWarningUntil = 0;
    }
  }

  // 教程步骤提示（置于屏幕顶端，避免遮挡）
  if (state.tutorialMode && state.tutorialHintText && state.currentTurn !== 'end') {
    ctx.save();

    const text = state.tutorialHintText;
    const padding = 12;
    ctx.font = '20px sans-serif';
    const metrics = ctx.measureText(text);
    const w2 = metrics.width + padding * 2;
    const h2 = 24 + padding * 2;
    const x2 = (W - w2) / 2;
    const y2 = 60; // 若还有“剩余回合”提示，该值略低以避免重叠

    ctx.globalAlpha = 0.7;
    ctx.fillStyle = '#000';
    ctx.fillRect(x2, y2, w2, h2);

    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x2 + padding, y2 + padding + 18);

    ctx.restore();
  }

  // 结束提示（置于最上层UI）
  if (state.currentTurn === 'end') {
    if (state.overlay && state.overlay.levelClear) {
      // 显示通关页面，包含下一关名
      const title = '通关：' + ((state.levelInfo && state.levelInfo.name) ? state.levelInfo.name : '');
      const subtitle = '下一关：' + ((state.levelInfo && state.levelInfo.next) ? state.levelInfo.next : '');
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
    const title = '本关：' + ((state.levelInfo && state.levelInfo.name) ? state.levelInfo.name : '');
    const subtitle = '下一关：' + ((state.levelInfo && state.levelInfo.next) ? state.levelInfo.next : '');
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
    // AI 回合：在“接近静止”并且未发射时触发一次
    // 原来：if (state.currentTurn === 'ai' && !state.inAction && !state.waitAIShot) {
    if (state.currentTurn === 'ai' && nearAllStopped() && !state.waitAIShot) {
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

// 新增：让相机自动适配整张地图（在开始页/通关页展示全图）
function setCameraToFitMap() {
  const mapW = state.tileW * state.cols;
  const mapH = state.tileH * state.rows;
  if (!mapW || !mapH) return;

  const kx = ARENA.w / mapW;
  const ky = ARENA.h / mapH;
  const fitZoom = Math.min(kx, ky);

  state.camera.x = state.mapX + mapW / 2;
  state.camera.y = state.mapY + mapH / 2;
  state.camera.zoom = Math.max(CAMERA.zoomMin, Math.min(CAMERA.zoomMax, fitZoom));
}

// 输入兼容：为浏览器环境提供 onTouchStart/onTouchMove/onTouchEnd 的简单适配
function ensureTouchAPIs(canvas) {
  if (!canvas) return;
  // 已存在（例如浏览器环境中由外部 shim 注入），则不覆盖
  if (typeof canvas.onTouchStart === 'function' && typeof canvas.onTouchMove === 'function' && typeof canvas.onTouchEnd === 'function') {
    return;
  }

  // 微信小游戏环境：将全局 wx.onTouch* 适配为 canvas.onTouch*
  try {
    if (typeof wx !== 'undefined' && typeof wx.onTouchStart === 'function') {
      const normTouches = (arr) => {
        const list = Array.isArray(arr) ? arr : [];
        return list.map(t => {
          const cx = (typeof t.clientX === 'number') ? t.clientX : t.pageX;
          const cy = (typeof t.clientY === 'number') ? t.clientY : t.pageY;
          return { x: cx, y: cy, identifier: (typeof t.identifier === 'number' ? t.identifier : 0) };
        });
      };
      const wrap = (fn) => (ev) => {
        if (typeof fn !== 'function') return;
        fn({
          touches: normTouches(ev && ev.touches),
          changedTouches: normTouches(ev && (ev.changedTouches || ev.touches)),
          originalEvent: ev
        });
      };
      canvas.onTouchStart = (fn) => wx.onTouchStart(wrap(fn));
      canvas.onTouchMove  = (fn) => wx.onTouchMove(wrap(fn));
      canvas.onTouchEnd   = (fn) => wx.onTouchEnd(wrap(fn));
      return;
    }
  } catch (_) {}

  // 浏览器环境回退：用鼠标/触摸事件模拟 onTouchStart/Move/End
  if (typeof canvas.addEventListener === 'function') {
    const getPoint = (ev) => {
      try {
        const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
        let cx = 0, cy = 0;
        if (ev && ev.touches && ev.touches[0]) {
          cx = (typeof ev.touches[0].clientX === 'number' ? ev.touches[0].clientX : ev.touches[0].pageX);
          cy = (typeof ev.touches[0].clientY === 'number' ? ev.touches[0].clientY : ev.touches[0].pageY);
        } else if (ev && ev.changedTouches && ev.changedTouches[0]) {
          cx = (typeof ev.changedTouches[0].clientX === 'number' ? ev.changedTouches[0].clientX : ev.changedTouches[0].pageX);
          cy = (typeof ev.changedTouches[0].clientY === 'number' ? ev.changedTouches[0].clientY : ev.changedTouches[0].pageY);
        } else {
          cx = (typeof ev.clientX === 'number' ? ev.clientX : 0);
          cy = (typeof ev.clientY === 'number' ? ev.clientY : 0);
        }
        return { x: cx - rect.left, y: cy - rect.top };
      } catch (_) { return { x: 0, y: 0 }; }
    };
    const wrapEvent = (ev) => {
      const p = getPoint(ev);
      return { touches: [{ x: p.x, y: p.y }], changedTouches: [{ x: p.x, y: p.y }] };
    };
    canvas.onTouchStart = (fn) => {
      const h = (ev) => fn && fn(wrapEvent(ev));
      canvas.addEventListener('mousedown', h);
      canvas.addEventListener('touchstart', h, { passive: true });
    };
    canvas.onTouchMove = (fn) => {
      const h = (ev) => fn && fn(wrapEvent(ev));
      const moveTarget = (typeof window !== 'undefined' && window.addEventListener) ? window : canvas;
      moveTarget.addEventListener('mousemove', h);
      moveTarget.addEventListener && moveTarget.addEventListener('touchmove', h, { passive: true });
    };
    canvas.onTouchEnd = (fn) => {
      const h = (ev) => fn && fn(wrapEvent(ev));
      const endTarget = (typeof window !== 'undefined' && window.addEventListener) ? window : canvas;
      endTarget.addEventListener('mouseup', h);
      endTarget.addEventListener && endTarget.addEventListener('touchend', h, { passive: true });
      endTarget.addEventListener && endTarget.addEventListener('touchcancel', h, { passive: true });
    };
  } else {
    // 最低限度：定义空函数避免 TypeError（但不会触发交互）
    canvas.onTouchStart = (fn) => {};
    canvas.onTouchMove = (fn) => {};
    canvas.onTouchEnd = (fn) => {};
  }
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

function nearAllStopped() {
  const thr = PHYS.nearStopSpeed || PHYS.stopSpeed;
  return !state.balls.some(b => b.alive && Math.hypot(b.vx, b.vy) > thr);
}

function canActNow() {
  // 玩家“几乎静止”即可继续出手
  return nearAllStopped();
}

// 新增：请菩萨触发逻辑（对话后收走：优先血最多的大妖怪，否则首个小妖怪）
function triggerPray() {
  // 仅玩家回合、无动作中、且无对话时可用；可反复使用
  if (state.currentTurn !== 'player') return;
  if (state.inAction) return;
  if (state.dialog && state.dialog.active) return;

  // 仅考虑存活敌人，无敌则无需触发
  const enemies = state.balls.filter(b => b.alive && b.team === 'enemy');
  if (enemies.length === 0) return;

  // 选定“请求发起者”：优先本回合未移动的玩家球，其次任意存活玩家球
  const requester = (() => {
    if (state.dragBall && state.dragBall.alive && state.dragBall.team === 'player') return state.dragBall;
    const cand = state.balls.find(b => b.alive && b.team === 'player' && !b.movedThisTurn);
    return cand || state.balls.find(b => b.alive && b.team === 'player') || null;
  })();

  const reqAvatar = requester
    ? (FULLBODY_MAP[requester.name] || requester.avatarSrc || 'images/fullbody/wukong.png')
    : (FULLBODY_MAP['悟空'] || 'images/fullbody/wukong.png');

  startDialogue([
    { name: requester?.name || '弟子', text: '救苦救难的菩萨帮帮忙', avatarSrc: reqAvatar, side: 'left' },
    { name: '观世音菩萨', text: '好的，帮你收一个妖怪', avatarSrc: 'images/fullbody/pusa.png', side: 'right' }
  ], () => {
    const enemies2 = state.balls.filter(b => b.alive && b.team === 'enemy');
    if (enemies2.length === 0) return;

    const isBig = (b) => !!b.retaliate || (b.r >= 20) || (b.maxHp >= 100);
    const bigs = enemies2.filter(isBig);
    let target = null;
    if (bigs.length > 0) {
      bigs.sort((a, b) => (b.hp || 0) - (a.hp || 0));
      target = bigs[0];
    } else {
      target = enemies2.find(b => !isBig(b)) || null;
    }
    if (!target) return;

    setCameraFocus(target);
    state.effects && state.effects.push({
      type: 'banish',
      x: target.x,
      y: target.y,
      r: target.r,
      t0: now(),
      life: 800
    });

    target.alive = false;
  });
}

ensureTouchAPIs(canvas);

canvas.onTouchStart(async e => {
  // 新增：覆盖层优先处理
  if (state.overlay && (state.overlay.levelIntro || state.overlay.levelClear)) {
    // 点击一次关闭开始页，或从通关页进入下一关
    if (state.overlay.levelIntro) {
      state.overlay.levelIntro = false;
      // 新增：开始游戏时切回局部视野（默认缩放、居中）
      state.camera.zoom = Math.max(CAMERA.zoomMin, Math.min(CAMERA.zoomMax, CAMERA.zoomDefault));
      state.camera.x = ARENA.x + ARENA.w / 2;
      state.camera.y = ARENA.y + ARENA.h / 2;
      return; // 不推进对白，不触发其它逻辑
    }
    if (state.overlay.levelClear) {
      state.overlay.levelClear = false;

      // 进入下一关：提升索引并加载地图文件
      state.levelIndex = Math.min(state.levelIndex + 1, LEVEL_FILES.length - 1);
      const nextFile = LEVEL_FILES[state.levelIndex];
      const ok = await loadLevelFromUrl(nextFile);
      if (!ok) {
        state.currentTurn = 'end';
        state.msg = `下一关加载失败：${nextFile}`;
        return;
      }

      await loadDialogConfigForCurrentLevel();
      const nameFromMeta = state.lastLoadedMeta?.name;
      const nameFromFile = (nextFile.split('/').pop() || '').replace(/\.[^/.]+$/, '');
      const nextNextFile = LEVEL_FILES[state.levelIndex + 1];
      const nextName = nextNextFile ? (nextNextFile.split('/').pop() || '').replace(/\.[^/.]+$/, '') : '请提供下一关名';
      state.levelInfo = { name: nameFromMeta || nameFromFile, next: nextName };

      resetGame();
      state.currentTurn = 'player';
      state.overlay.levelIntro = true;
      // 新增：新关开始页仍显示全图（全局视角）
      if (typeof setCameraToFitMap === 'function') {
        setCameraToFitMap();
      } else {
        state.camera.zoom = Math.max(CAMERA.zoomMin, Math.min(CAMERA.zoomMax, CAMERA.zoomGlobal));
        state.camera.x = ARENA.x + ARENA.w / 2;
        state.camera.y = ARENA.y + ARENA.h / 2;
      }
      return;
    }
  }

  // 对话期间：优先处理选项点击；若无选项则点击推进对白
  if (state.dialog && state.dialog.active) {
    const d = state.dialog;
    const touch = e.touches && e.touches[0];
    const sx = (touch ? touch.x : null), sy = (touch ? touch.y : null);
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
              avatarSrc: 'images/icons/iconmatou.png'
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
  if (!canActNow()) return; // 新：允许“接近静止”时提前操作

  // 先做 UI 按钮命中（用屏幕坐标）
  if (state.currentTurn === 'player') {
    const btn = state.buttonEnd;
    if (inRect(sx, sy, btn)) {
      // 原来：allStopped()；改为接近静止即可切换
      if (nearAllStopped()) {
        startTurn('ai'); // 接近静止即可切到 AI 回合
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

    // 教程第0步 -> 第1步：按下拖拽成功
    if (state.tutorialMode && state.tutorialStep === 0 && b.team === 'player') {
      state._tutorialDragDown = true;
      state.tutorialStep = 1;
      state.tutorialHintText = '松手发射';
    }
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

  // 教程第1步 -> 第2步：检测有效发射（拖拽距离阈值）
  if (state.tutorialMode && state.tutorialStep === 1 && b.team === 'player') {
    const dist = Math.hypot(dx, dy);
    if (dist > 2) { // 轻阈值：避免误触（单位为世界坐标）
      state._tutorialReleased = true;
      state.tutorialStep = 2;
      state.tutorialHintText = '撞击小妖，把他们击飞';
    }
  }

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
    preferredWell = (candidates[0] && candidates[0].w) ? candidates[0].w : null;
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

  // 等到接近静止后，若还有未动敌方则继续；否则切回玩家
  const waitNext = () => {
    if (state.currentTurn !== 'ai') return;
    if (nearAllStopped()) {
      const remain = state.balls.some(b => b.alive && b.team === 'enemy' && !b.movedThisTurn);
      if (remain) setTimeout(() => aiShootOnce(), 300);
      else startTurn('player');
    } else {
      setTimeout(waitNext, 150); // 略微加快轮询，手感更快
    }
  };
  setTimeout(waitNext, 380);
}

// 新增：被动机关逻辑（玩家回合开始时触发）
function triggerPassiveMechanisms() {
  // 顺序：环境伤害 -> 刷新开关 -> 刷新门/转盘门 -> 闪电神器效果
  triggerLavaDamage();
  updateSwitchStates();
  updateGateStates();
  updateRotateDoorStates();
  // 闪电神器：仅在本局第一次玩家回合开始时触发一次
  if (!state.lightningAppliedAtGameStart) {
    triggerLightningArtifacts();
    state.lightningAppliedAtGameStart = true;
  }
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

  // 新增：玩家回合计数与失败判定
  if (team === 'player') {
    // state.prayUsedTurn = false; // 取消该标记
    state.playerTurnCount = (state.playerTurnCount || 0) + 1;

    // 在失败判定前设置“剩余回合数”提示（仅当配置了 turnsToFailure 且唐僧仍未救出）
    if (state.turnsToFailure && state.tangLocked && state.playerTurnCount <= state.turnsToFailure) {
      const remaining = Math.max(0, state.turnsToFailure - state.playerTurnCount + 1); // 含本回合
      state.turnsWarningText = `提示：还剩 ${remaining} 回合未救出唐僧将自动失败`;
      state.turnsWarningUntil = Date.now() + (state.turnsWarningDurationMs || 2000);
    }

    if (state.turnsToFailure && state.tangLocked && state.playerTurnCount > state.turnsToFailure) {
      state.currentTurn = 'end';
      state.msg = `失败：超过 ${state.turnsToFailure} 回合仍未救出唐僧\n点击任意位置重开`;
      return;
    }
  }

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
  try {
    await ensureImagesSubpackageLoaded();
    const currentFile = LEVEL_FILES[state.levelIndex] || LEVEL_FILES[0];
    const ok = await loadLevelFromUrl(currentFile);
    if (!ok) throw new Error('地图加载失败');
    await loadDialogConfigForCurrentLevel();

    // 根据元数据或文件名设置“本关/下一关”
    const nameFromMeta = state.lastLoadedMeta && state.lastLoadedMeta.name;
    const nameFromFile = (currentFile.split('/').pop() || '').replace(/\.[^/.]+$/, '');
    const nextFile = LEVEL_FILES[state.levelIndex + 1];
    const nextName = nextFile ? (nextFile.split('/').pop() || '').replace(/\.[^/.]+$/, '') : '请提供下一关名';

    state.levelInfo = { name: nameFromMeta || nameFromFile, next: nextName };
    state.overlay = state.overlay || {};
    state.overlay.levelIntro = true;
    state.overlay.levelClear = false;

    // 新增：开始页显示全图
    setCameraToFitMap();

    // 成功加载关卡后初始化游戏
    resetGame();

    // 新增：加载每关对话配置，并优先使用配置的 opening
    await loadDialogConfigForCurrentLevel();
    if (state.dialogConfig && Array.isArray(state.dialogConfig.opening)) {
      startDialogue(state.dialogConfig.opening);
    } else {
      // 回退：使用原本硬编码的开场对白
      const openingDialogs = [
        { name: '孙悟空', text: '师父莫慌！俺老孙护你周全。', avatarSrc: 'images/fullbody/wukong.png', side: 'left' },
        { name: '唐僧',   text: '阿弥陀佛，切莫逞强，且小心前路。', avatarSrc: 'images/fullbody/tangseng.jpg', side: 'right' },
        { name: '八戒',   text: '师兄师父放心，有我老猪在！',       avatarSrc: 'images/fullbody/bajie.png', side: 'left' },
        { name: '沙僧',   text: '谨遵师父与大哥之命。',             avatarSrc: 'images/fullbody/shaseng.png', side: 'right' },
        { name: '白龙马', text: '大圣，要不要我也来帮一把？只要给我一顿人吃的饱饭，我便化形助阵，如何？', avatarSrc: 'images/fullbody/xiaobailong.png', side: 'right' },
      ];
      const someOtherDialog = { name: '孙悟空', text: '一边呆着吃草去。', avatarSrc: 'images/fullbody/wukong.png', side: 'left' };
      const joinDialog = { name: '孙悟空',  text: '好的，多谢师弟相助！', avatarSrc: 'images/fullbody/wukong.png', side: 'left' };
      const joinDialog2 = { name: '小白龙', text: '我吃饱了，我们一起救师傅去吧', avatarSrc: 'images/fullbody/xiaobailong.png', side: 'right' };

      startDialogue([
        ...openingDialogs,
        {
          name: '孙悟空',
          text: '嘿，师弟还挑口味？',
          avatarSrc: 'images/fullbody/wukong.png',
          side: 'left',
          choices: [
            {
              text: '一边呆着吃草去',
              next: [ someOtherDialog ]
            },
            {
              text: '好的，多谢师弟相助',
              effect: 'spawn_xiaobailong',
              next: [ joinDialog, joinDialog2 ]
            }
          ]
        }
      ]);
    }

    // 对白开始时切到全局视角
    state.camera.x = ARENA.x + ARENA.w / 2;
    state.camera.y = ARENA.y + ARENA.h / 2;
    state.camera.zoom = CAMERA.zoomGlobal;

    state.lastTime = now();
    console.log('[game] init', { W, H, DPR, ballCount: state.balls.length, turn: state.currentTurn, mapLoaded: true, levelFile: currentFile });
    tick();
  } catch (e) {
    console.error('加载关卡失败：', e);
    state.currentTurn = 'end';
    state.msg = '地图加载失败：请检查 maps 目录是否存在关卡文件';
    state.lastTime = now();
    tick();
  }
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