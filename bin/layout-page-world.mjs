// In-page halves of the layout gate's opt-in canvas checks (#30), lifted from iCodeWoodsGames/mini-mart-rush
// scripts/layout-checks.mjs @ f9d7a85. Same rules as ./layout-page.mjs: Playwright serialises every export, so each
// stays self-contained, and scripts/layout-e2e.mjs is their coverage.
//   canvas-text-small  canvas text that never reached minPx CSS px
//   world-share        the HUD leaves too little of the game world visible

/** Runs in the page before any game script: records the largest size each text is drawn at. */
export function installCanvasTextProbe() {
  // The largest, not the smallest: pulses and pop-in animations pass through small sizes for a frame or two.
  const sizes = new Map();
  window.__CANVAS_TEXT_SIZES__ = sizes;
  const proto = window.CanvasRenderingContext2D.prototype;
  const fill = proto.fillText;
  proto.fillText = function (text, x, y, maxWidth) {
    const el = this.canvas;
    // Offscreen caches are drawn again through drawImage at a scale this probe cannot see. Single glyphs are icons.
    if (el.isConnected && el.clientWidth > 0 && el.width > 0 && [...String(text).trim()].length > 1) {
      const m = this.getTransform();
      const natural = maxWidth > 0 ? this.measureText(String(text)).width : 0;
      const squeeze = natural > maxWidth ? maxWidth / natural : 1;
      const fontPx = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 0);
      const px = fontPx * Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) * ((el.clientWidth * (el.currentCSSZoom ?? 1)) / el.width) * squeeze;
      const key = `${text}|${this.font}`;
      if (px > (sizes.get(key)?.px ?? 0)) sizes.set(key, { text: String(text), font: this.font, px });
    }
    return maxWidth === undefined ? fill.call(this, text, x, y) : fill.call(this, text, x, y, maxWidth);
  };
}

/** Runs in the page: canvas texts under `min` CSS px since the last call, then clears the record. */
export function collectCanvasTextSizes(min) {
  const sizes = window.__CANVAS_TEXT_SIZES__;
  if (!sizes) return [];
  const smallest = new Map();
  for (const { text, font, px } of sizes.values()) {
    if (px >= min - 0.05) continue;
    // Digits vary with the save and the clock; keep the key stable for the baseline.
    const selector = `canvas "${text.replace(/\d+([.,]\d+)*/g, '#').slice(0, 40)}"`;
    if (px < (smallest.get(selector)?.px ?? Infinity)) smallest.set(selector, { px, font });
  }
  sizes.clear();
  return [...smallest].map(([selector, { px, font }]) => ({ check: 'canvas-text-small', selector, detail: `drawn at ${px.toFixed(1)} px < ${min} px (${font})` }));
}

/** Runs in the page: rasterises what the HUD paints on a `step` px grid, so overlapping panels count once. */
export function collectWorldShare({ world, hud, min, step }) {
  const cols = Math.ceil(innerWidth / step);
  const rows = Math.ceil(innerHeight / step);
  const covered = new Uint8Array(cols * rows);
  const mark = (r) => {
    const x0 = Math.max(0, Math.floor(r.left / step));
    const x1 = Math.min(cols, Math.ceil(r.right / step));
    const y0 = Math.max(0, Math.floor(r.top / step));
    const y1 = Math.min(rows, Math.ceil(r.bottom / step));
    if (x1 <= x0 || y1 <= y0) return 0;
    for (let y = y0; y < y1; y++) covered.fill(1, y * cols + x0, y * cols + x1);
    return (x1 - x0) * (y1 - y0);
  };
  const c = document.querySelector(world)?.getBoundingClientRect();
  if (!c || c.width <= 0 || c.height <= 0 || c.right <= 0 || c.bottom <= 0 || c.left >= innerWidth || c.top >= innerHeight) {
    return [{ check: 'world-share', selector: world, detail: 'no world canvas in the frame' }];
  }
  // Everything outside the canvas is not world either.
  mark({ left: 0, top: 0, right: innerWidth, bottom: c.top });
  mark({ left: 0, top: c.bottom, right: innerWidth, bottom: innerHeight });
  mark({ left: 0, top: 0, right: c.left, bottom: innerHeight });
  mark({ left: c.right, top: 0, right: innerWidth, bottom: innerHeight });

  const alpha = (color) => {
    const parts = /rgba?\(([^)]+)\)/.exec(color)?.[1].split(/[\s,/]+/).filter(Boolean);
    return parts?.length > 3 ? parseFloat(parts[3]) : 1;
  };
  const painted = (el, cs) =>
    /^(img|svg|canvas)$/i.test(el.tagName) ||
    alpha(cs.backgroundColor) > 0.05 ||
    cs.backgroundImage !== 'none' ||
    (parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && alpha(cs.borderTopColor) > 0.05);
  /** r without the parts that overflow boxes hide (list rows scrolled out of a panel are not drawn). */
  const drawn = (r, from) => {
    const o = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let a = from; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect();
      o.left = Math.max(o.left, ar.left);
      o.top = Math.max(o.top, ar.top);
      o.right = Math.min(o.right, ar.right);
      o.bottom = Math.min(o.bottom, ar.bottom);
    }
    return o;
  };
  const roots = Array.from(document.querySelectorAll(hud));
  const covers = new Map();
  const range = document.createRange();
  for (const el of new Set(roots.flatMap((root) => [root, ...root.querySelectorAll('*')]))) {
    if (el.ownerSVGElement) continue;
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const rects = painted(el, getComputedStyle(el)) ? [drawn(el.getBoundingClientRect(), el.parentElement)] : [];
    for (const node of el.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent.trim()) continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) rects.push(drawn(r, el));
    }
    const name = [el.tagName.toLowerCase(), ...[...el.classList].slice(0, 2)].join('.');
    for (const r of rects) covers.set(name, (covers.get(name) ?? 0) + mark(r));
  }
  const share = covered.reduce((free, v) => free + 1 - v, 0) / covered.length;
  if (share >= min) return [];
  const top = [...covers].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${name} ${((n / covered.length) * 100).toFixed(1)} %`);
  return [{ check: 'world-share', selector: world, detail: `the world shows on ${(share * 100).toFixed(1)} % of the frame (< ${min * 100} %); largest covers: ${top.join(', ')}` }];
}
