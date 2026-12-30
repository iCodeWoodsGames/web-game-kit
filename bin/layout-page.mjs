// In-page halves of the layout gate (#3, Studio HQ D-021), lifted from iCodeWoodsGames/mini-mart-rush#145
// (scripts/layout-checks.mjs @ fa0e737 / 877181c). Every export here is serialised by Playwright and runs inside the
// game page, so it must stay self-contained (no imports, no outer variables). Node code never calls them directly:
// use bin/layout-gate.mjs. Excluded from unit coverage (they need a real DOM); scripts/layout-e2e.mjs runs each of
// them against tests/fixtures/layout.html in headless Chromium, in CI's "layout-e2e" job.
//
// collectLayoutViolations returns [{ check, selector, detail }]:
//   text-clipped   text cut off by an ancestor with overflow hidden/clip (incl. ellipsis)
//   text-overflow  text spilling past a framed box (button, pill, card with background/border)
//   offscreen      an interactive element or text outside the viewport and not in a scroller
//   overlap        two tappable interactive elements overlapping each other
//   covered        an interactive element or toast hidden under another element at its centre
//   tap-small      a touch target smaller than minTarget px (hit-slop ::after counted)
//   text-small     text drawn under max(minTextPx, minTextRatio x the viewport's short side) px (CSS zoom counted)
// installCanvasLabelProbe + collectCanvasLabels add one canvas check:
//   label-squeezed a canvas label drawn with a maxWidth it does not fit, so the browser squeezes it

/** Runs in the page. Must stay self-contained (it is serialised by Playwright). */
export function collectLayoutViolations(opts) {
  const { touch, minTarget, minTextPx = 0, minTextRatio = 0, interactiveSel, toastSel, modalSel, ignoreSel, describeAttrs } = opts;
  const out = [];
  // Jump finite entrance animations (slide-ins, pops) to their end state so boxes are measured where they settle.
  for (const anim of document.getAnimations()) {
    const timing = anim.effect?.getComputedTiming?.();
    if (timing && Number.isFinite(timing.endTime)) anim.finish();
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const tol = 1;
  const minText = Math.max(minTextPx, minTextRatio * Math.min(vw, vh));

  const visible = (el) =>
    el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : el.getClientRects().length > 0;

  const describe = (el) => {
    if (!el || el === document.body) return 'body';
    const tag = el.tagName.toLowerCase();
    const parts = [tag];
    for (const attr of describeAttrs) {
      const val = el.getAttribute(attr);
      if (val !== null) parts.push(`[${attr}="${val}"]`);
    }
    const cls = Array.from(el.classList).filter((c) => !/^(is-|active|selected|pulse|anim|glow|ready|disabled|locked|new)/.test(c)).slice(0, 2);
    if (cls.length) parts.push(`.${cls.join('.')}`);
    if (parts.length === 1 && el.parentElement) return `${describe(el.parentElement)} > ${tag}`;
    if (!el.hasAttribute('data-action') && el.parentElement && el.parentElement !== document.body) {
      const p = el.parentElement;
      const pc = Array.from(p.classList).slice(0, 1);
      const pa = p.getAttribute('data-action');
      if (pc.length || pa) return `${p.tagName.toLowerCase()}${pa ? `[data-action="${pa}"]` : ''}${pc.length ? `.${pc[0]}` : ''} > ${parts.join('')}`;
    }
    return parts.join('');
  };
  const snippet = (el) => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);

  const scrolls = (v) => v === 'auto' || v === 'scroll';
  const clips = (v) => v === 'hidden' || v === 'clip';

  /** Visible rect of el after every clipping/scrolling ancestor and the viewport. */
  const clippedRect = (el) => {
    const r = el.getBoundingClientRect();
    let l = r.left;
    let t = r.top;
    let rt = r.right;
    let b = r.bottom;
    let inScroller = false;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const ar = a.getBoundingClientRect();
        if (scrolls(cs.overflowX) || scrolls(cs.overflowY)) inScroller = true;
        l = Math.max(l, ar.left);
        t = Math.max(t, ar.top);
        rt = Math.min(rt, ar.right);
        b = Math.min(b, ar.bottom);
      }
    }
    return { left: Math.max(l, 0), top: Math.max(t, 0), right: Math.min(rt, vw), bottom: Math.min(b, vh), inScroller };
  };

  const modal = modalSel ? document.querySelector(modalSel) : null;
  const inActiveLayer = (el) => !modal || modal.contains(el);

  // 1. Text: too small, clipped by an ancestor, overflowing its frame, or off screen.
  const textOwners = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.textContent || !n.textContent.trim() || !n.parentElement) continue;
    const owner = n.parentElement;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'OPTION'].includes(owner.tagName)) continue;
    if (!visible(owner)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const tr = range.getBoundingClientRect();
    if (tr.width < 1 || tr.height < 1) continue;
    if (textOwners.has(owner)) continue;
    textOwners.add(owner);
    const ob = owner.getBoundingClientRect();
    // A 1x1 visually hidden (sr-only) box is read by screen readers, never drawn at its size.
    if (minText > 0 && ob.width > 1 && ob.height > 1) {
      const px = (parseFloat(getComputedStyle(owner).fontSize) || 0) * (owner.currentCSSZoom ?? 1);
      if (px < minText - 0.01) {
        out.push({ check: 'text-small', selector: describe(owner), detail: `"${snippet(owner)}" drawn at ${px.toFixed(2)} px < ${minText.toFixed(2)} px` });
      }
    }
    let xDone = false;
    let yDone = false;
    let reported = false;
    for (let a = owner; a && a !== document.documentElement && !reported; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect();
      const bl = parseFloat(cs.borderLeftWidth) || 0;
      const bt = parseFloat(cs.borderTopWidth) || 0;
      const box = { left: ar.left + bl, top: ar.top + bt, right: ar.left + bl + a.clientWidth, bottom: ar.top + bt + a.clientHeight };
      if (!xDone) {
        if (scrolls(cs.overflowX)) xDone = true;
        else if (clips(cs.overflowX) && (tr.left < box.left - tol || tr.right > box.right + tol)) {
          out.push({ check: 'text-clipped', selector: describe(owner), detail: `"${snippet(owner)}" cut horizontally by ${describe(a)} [${box.left.toFixed(0)}..${box.right.toFixed(0)}] text [${tr.left.toFixed(0)}..${tr.right.toFixed(0)}]` });
          reported = true;
        }
      }
      if (!yDone && !reported) {
        if (scrolls(cs.overflowY)) yDone = true;
        else if (clips(cs.overflowY) && (tr.top < box.top - tol || tr.bottom > box.bottom + tol)) {
          out.push({ check: 'text-clipped', selector: describe(owner), detail: `"${snippet(owner)}" cut vertically by ${describe(a)} [${box.top.toFixed(0)}..${box.bottom.toFixed(0)}] text [${tr.top.toFixed(0)}..${tr.bottom.toFixed(0)}]` });
          reported = true;
        }
      }
      if (xDone && yDone) break;
    }
    if (reported) continue;
    const ocs = getComputedStyle(owner);
    if (ocs.textOverflow === 'ellipsis' && owner.scrollWidth > owner.clientWidth + tol) {
      out.push({ check: 'text-clipped', selector: describe(owner), detail: `"${snippet(owner)}" truncated with an ellipsis (${owner.scrollWidth} > ${owner.clientWidth})` });
      continue;
    }
    const framed =
      owner.matches(interactiveSel) ||
      (ocs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(ocs.backgroundColor)) ||
      parseFloat(ocs.borderLeftWidth) > 0;
    if (framed && ocs.position !== 'absolute') {
      const or = owner.getBoundingClientRect();
      if (tr.left < or.left - 1.5 || tr.right > or.right + 1.5 || tr.top < or.top - 1.5 || tr.bottom > or.bottom + 1.5) {
        out.push({ check: 'text-overflow', selector: describe(owner), detail: `"${snippet(owner)}" spills past its frame [${or.left.toFixed(0)},${or.top.toFixed(0)}..${or.right.toFixed(0)},${or.bottom.toFixed(0)}] text [${tr.left.toFixed(0)},${tr.top.toFixed(0)}..${tr.right.toFixed(0)},${tr.bottom.toFixed(0)}]` });
        continue;
      }
    }
    if (!clippedRect(owner).inScroller && (tr.left < -tol || tr.top < -tol || tr.right > vw + tol || tr.bottom > vh + tol)) {
      out.push({ check: 'offscreen', selector: describe(owner), detail: `text "${snippet(owner)}" outside the ${vw}x${vh} viewport [${tr.left.toFixed(0)},${tr.top.toFixed(0)}..${tr.right.toFixed(0)},${tr.bottom.toFixed(0)}]` });
    }
  }

  // 2. Interactive elements: off screen, covered, overlapping, too small.
  const all = Array.from(document.querySelectorAll(interactiveSel)).filter((el) => visible(el) && !(ignoreSel && el.matches(ignoreSel)) && !el.closest('[aria-hidden="true"], [inert]'));
  const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  const tappable = [];
  for (const el of outer) {
    if (!inActiveLayer(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const vis = clippedRect(el);
    if (!vis.inScroller && (r.left < -tol || r.top < -tol || r.right > vw + tol || r.bottom > vh + tol)) {
      out.push({ check: 'offscreen', selector: describe(el), detail: `"${snippet(el)}" outside the ${vw}x${vh} viewport [${r.left.toFixed(0)},${r.top.toFixed(0)}..${r.right.toFixed(0)},${r.bottom.toFixed(0)}]` });
    }
    if (vis.right - vis.left < 2 || vis.bottom - vis.top < 2) continue;
    if (getComputedStyle(el).pointerEvents === 'none') continue;
    const cx = (vis.left + vis.right) / 2;
    const cy = (vis.top + vis.bottom) / 2;
    const hit = document.elementFromPoint(cx, cy);
    if (!hit || !(el === hit || el.contains(hit) || hit.contains(el))) {
      out.push({ check: 'covered', selector: describe(el), detail: `"${snippet(el)}" covered at its centre by ${hit ? describe(hit) : 'nothing'}` });
      continue;
    }
    // The part a scroller hides is neither drawn nor tappable, so only the visible box can overlap (#26).
    tappable.push({ el, r: vis });
    if (touch) {
      const after = getComputedStyle(el, '::after');
      // Layout size, not the transformed box: entrance animations scale buttons for a few frames.
      let w = el.offsetWidth || r.width;
      let h = el.offsetHeight || r.height;
      if (after.content && after.content !== 'none' && after.position === 'absolute') {
        const neg = (v) => Math.max(0, -(parseFloat(v) || 0));
        w += neg(after.left) + neg(after.right);
        h += neg(after.top) + neg(after.bottom);
      }
      if (Math.min(w, h) < minTarget - 0.5) {
        out.push({ check: 'tap-small', selector: describe(el), detail: `"${snippet(el)}" touch target ${w.toFixed(0)}x${h.toFixed(0)} < ${minTarget}` });
      }
    }
  }
  for (let i = 0; i < tappable.length; i++) {
    for (let j = i + 1; j < tappable.length; j++) {
      const a = tappable[i].r;
      const b = tappable[j].r;
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 2 && oy > 2) {
        const pair = [describe(tappable[i].el), describe(tappable[j].el)].sort();
        out.push({ check: 'overlap', selector: pair.join(' ⨯ '), detail: `overlap ${ox.toFixed(0)}x${oy.toFixed(0)} px` });
      }
    }
  }

  // 3. Toasts and banners must sit on top: temporarily make them hit-testable and probe their centre.
  for (const el of toastSel ? Array.from(document.querySelectorAll(toastSel)) : []) {
    if (!visible(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const prev = el.style.pointerEvents;
    el.style.setProperty('pointer-events', 'auto', 'important');
    const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    el.style.pointerEvents = prev;
    if (!hit || !(el === hit || el.contains(hit))) {
      out.push({ check: 'covered', selector: describe(el), detail: `toast "${snippet(el)}" hidden under ${hit ? describe(hit) : 'nothing'}` });
    }
  }

  const seen = new Set();
  return out.filter((v) => {
    const k = `${v.check}|${v.selector}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Runs in the page before any game script. Must stay self-contained (it is serialised by Playwright). */
export function installCanvasLabelProbe() {
  const seen = new Map();
  window.__CANVAS_LABELS__ = seen;
  for (const Ctx of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    if (!Ctx) continue;
    const fill = Ctx.prototype.fillText;
    Ctx.prototype.fillText = function (text, x, y, maxWidth) {
      if (maxWidth !== undefined && maxWidth > 0) {
        const natural = this.measureText(String(text)).width;
        const ratio = natural > 0 ? Math.min(1, maxWidth / natural) : 1;
        const key = `${text}|${this.font}`;
        const prev = seen.get(key);
        if (!prev || ratio < prev.ratio) seen.set(key, { text: String(text), font: this.font, ratio, maxWidth, natural });
        return fill.call(this, text, x, y, maxWidth);
      }
      return fill.call(this, text, x, y);
    };
  }
}

/** Runs in the page: canvas labels squeezed below `min` since the last call, then clears the record. */
export function collectCanvasLabels(min) {
  const seen = window.__CANVAS_LABELS__;
  if (!seen) return [];
  const out = [];
  for (const l of seen.values()) {
    if (l.ratio < min) {
      out.push({
        check: 'label-squeezed',
        // Digits vary with the save and the clock; keep the key stable for the baseline.
        selector: `canvas "${l.text.replace(/\d+([.,]\d+)*/g, '#').slice(0, 40)}"`,
        detail: `squeezed to ${Math.round(l.ratio * 100)}% (${l.natural.toFixed(0)} px into ${l.maxWidth.toFixed(0)} px, ${l.font})`,
      });
    }
  }
  seen.clear();
  const keys = new Set();
  return out.filter((v) => !keys.has(v.selector) && keys.add(v.selector));
}

/** Runs in a blank page: compares two PNGs and returns the changed-pixel share plus a diff image. */
export function diffImages({ a, b, tolerance }) {
  const load = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
  return Promise.all([load(a), load(b)]).then(([ia, ib]) => {
    if (ia.width !== ib.width || ia.height !== ib.height) {
      return { sizeChanged: `${ia.width}x${ia.height} → ${ib.width}x${ib.height}`, changed: 1 };
    }
    const pixels = (img) => {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height);
    };
    const pa = pixels(ia).data;
    const out = pixels(ib);
    const pb = out.data;
    let changed = 0;
    for (let i = 0; i < pa.length; i += 4) {
      const hit =
        Math.abs(pa[i] - pb[i]) > tolerance ||
        Math.abs(pa[i + 1] - pb[i + 1]) > tolerance ||
        Math.abs(pa[i + 2] - pb[i + 2]) > tolerance ||
        Math.abs(pa[i + 3] - pb[i + 3]) > tolerance;
      if (hit) changed += 1;
      pb[i] = hit ? 255 : pb[i] * 0.3;
      pb[i + 1] = hit ? 0 : pb[i + 1] * 0.3;
      pb[i + 2] = hit ? 0 : pb[i + 2] * 0.3;
      pb[i + 3] = 255;
    }
    const c = document.createElement('canvas');
    c.width = ia.width;
    c.height = ia.height;
    c.getContext('2d').putImageData(out, 0, 0);
    return { changed: changed / (pa.length / 4), diff: c.toDataURL('image/png') };
  });
}
