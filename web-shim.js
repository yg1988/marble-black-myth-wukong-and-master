// 简易 WeChat wx API 浏览器适配：复用同一份 game.js 逻辑
(function () {
  if (typeof window === 'undefined') return;
  if (typeof window.wx !== 'undefined') return; // 微信环境下无需适配

  const dpr = window.devicePixelRatio || 1;
  const canvas = document.createElement('canvas');
  // 关键：让画布固定在最底层，填满全屏
  canvas.style.position = 'fixed';
  canvas.style.left = '0';
  canvas.style.top = '0';
  canvas.style.zIndex = '0';
  document.body.appendChild(canvas);

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  window.addEventListener('resize', resize);
  resize();

  // 触摸事件：注册监听形式
  const mkTouchObj = (x, y) => ({ x, y, identifier: 0, force: 1 });
  const _touchStartHandlers = [];
  const _touchMoveHandlers = [];
  const _touchEndHandlers = [];
  canvas.onTouchStart = (fn) => { if (typeof fn === 'function') _touchStartHandlers.push(fn); };
  canvas.onTouchMove  = (fn) => { if (typeof fn === 'function') _touchMoveHandlers.push(fn); };
  canvas.onTouchEnd   = (fn) => { if (typeof fn === 'function') _touchEndHandlers.push(fn); };

  let isDown = false;
  function relPos(evt) {
    const rect = canvas.getBoundingClientRect();
    const clientX = evt.clientX ?? (evt.touches && evt.touches[0] && evt.touches[0].clientX) ?? 0;
    const clientY = evt.clientY ?? (evt.touches && evt.touches[0] && evt.touches[0].clientY) ?? 0;
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  // 鼠标事件 -> 转发给已注册的 onTouch* 回调
  canvas.addEventListener('mousedown', (e) => {
    isDown = true;
    const p = relPos(e);
    _touchStartHandlers.forEach(h => h({ touches: [mkTouchObj(p.x, p.y)] }));
  });
  window.addEventListener('mousemove', (e) => {
    if (!isDown) return;
    const p = relPos(e);
    _touchMoveHandlers.forEach(h => h({ touches: [mkTouchObj(p.x, p.y)] }));
  });
  window.addEventListener('mouseup', (e) => {
    if (!isDown) return;
    isDown = false;
    const p = relPos(e);
    _touchEndHandlers.forEach(h => h({ changedTouches: [mkTouchObj(p.x, p.y)], touches: [] }));
  });

  // 触摸事件 -> 转发给已注册的 onTouch* 回调
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const touches = Array.from(e.touches).map(t => mkTouchObj(t.clientX - rect.left, t.clientY - rect.top));
    _touchStartHandlers.forEach(h => h({ touches }));
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const touches = Array.from(e.touches).map(t => mkTouchObj(t.clientX - rect.left, t.clientY - rect.top));
    _touchMoveHandlers.forEach(h => h({ touches }));
  }, { passive: false });
  canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const changed = Array.from(e.changedTouches).map(t => mkTouchObj(t.clientX - rect.left, t.clientY - rect.top));
    _touchEndHandlers.forEach(h => h({ changedTouches: changed, touches: Array.from(e.touches) }));
  }, { passive: false });

  // 提供最小 wx 接口
  window.wx = {
    getSystemInfoSync() {
      return {
        pixelRatio: dpr,
        windowWidth: window.innerWidth,
        windowHeight: window.innerHeight
      };
    },
    createCanvas() {
      return canvas;
    }
  };

  // 页面样式
  document.documentElement.style.height = '100%';
  document.body.style.height = '100%';
  document.body.style.margin = '0';
  document.body.style.overflow = 'hidden';

  console.log('[web-shim] wx 适配已启用，DPR=', dpr);
})();