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
// Opt-in (#30, from the forks in iCodeWoodsGames/fate-legion and mini-mart-rush; each off unless its option is set):
//   word-broken, cjk-broken   splitWords: a word, or a CJK phrase in a title, name or label, split across two lines
//   below-fold                mustShowSel: an element only partly visible until the player scrolls
//   icon-orphan               iconSel: an inline icon wrapped away from the no-break space before it
//   scrollLayers              offscreen, covered and overlap judge an element where scrolling can put it; text placed
//                             before a scroller's origin is text-clipped
//   tapReach                  tap-small counts hit slop only where a tap reaches it, minus what a later control takes
//   frameAncestors            text-overflow also checks unframed text against its nearest framed ancestor
//   scaledText                text-small counts CSS transform scales
// installCanvasLabelProbe + collectCanvasLabels add one canvas check:
//   label-squeezed a canvas label drawn with a maxWidth it does not fit, so the browser squeezes it

/** Runs in the page. Must stay self-contained (it is serialised by Playwright). */
export function collectLayoutViolations(opts) {
  const { touch, minTarget, minTextPx = 0, minTextRatio = 0, interactiveSel, toastSel, modalSel, ignoreSel, describeAttrs } = opts;
  const { splitWords, labelSel, scrollLayers, tapReach, frameAncestors, scaledText, mustShowSel, iconSel } = opts;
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

  // The page itself may scroll: only what sits before its start, or past an edge that cannot scroll, is unreachable.
  const se = document.scrollingElement || document.documentElement;
  const rootCs = getComputedStyle(document.documentElement);
  const bodyCs = getComputedStyle(document.body);
  const docScrollX = se.scrollWidth > vw + tol && !clips(rootCs.overflowX) && !clips(bodyCs.overflowX);
  const docScrollY = se.scrollHeight > vh + tol && !clips(rootCs.overflowY) && !clips(bodyCs.overflowY);
  /** 'fixed', the nearest ancestor that scrolls, or 'doc' (moves with the page). */
  const layerOf = (el) => {
    for (let a = el; a && a !== document.documentElement && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.position === 'fixed') return 'fixed';
      if (a !== el && (scrolls(cs.overflowX) || scrolls(cs.overflowY))) return a;
    }
    return 'doc';
  };
  const layerScrolls = (layer) =>
    layer === 'doc' ? docScrollX || docScrollY : layer !== 'fixed' && (layer.scrollHeight > layer.clientHeight + tol || layer.scrollWidth > layer.clientWidth + tol);
  /** Rect of el inside its layer: cut by the clipping boxes that move with it, not by the scroller or the viewport. */
  const layerRect = (el, layer) => {
    const r = el.getBoundingClientRect();
    const out = { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    for (let a = el; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (a !== el && a !== layer && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')) {
        const ar = a.getBoundingClientRect();
        out.left = Math.max(out.left, ar.left);
        out.top = Math.max(out.top, ar.top);
        out.right = Math.min(out.right, ar.right);
        out.bottom = Math.min(out.bottom, ar.bottom);
      }
      if (a === layer || cs.position === 'fixed') break;
    }
    return out;
  };
  /** Whether `r`, drawn by el, leaves the viewport (with scrollLayers: leaves it for good). */
  const outside = (el, r) => {
    if (clippedRect(el).inScroller) return false;
    const doc = scrollLayers && layerOf(el) === 'doc';
    const sx = doc ? window.scrollX : 0;
    const sy = doc ? window.scrollY : 0;
    return r.left + sx < -tol || r.top + sy < -tol || (r.right > vw + tol && !(doc && docScrollX)) || (r.bottom > vh + tol && !(doc && docScrollY));
  };
  /** Scrolls el to the centre of everything a player can scroll; returns a function that undoes it. */
  const scrollToCentre = (el) => {
    const saved = [];
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      saved.push({ a, x: a.scrollLeft, y: a.scrollTop, locked: a !== document.body && !scrolls(cs.overflowX) && !scrolls(cs.overflowY) });
    }
    const page = { x: window.scrollX, y: window.scrollY };
    const put = ({ a, x, y }) => {
      if (a.scrollLeft !== x || a.scrollTop !== y) a.scrollTo({ left: x, top: y, behavior: 'instant' });
    };
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    // scrollIntoView also moves overflow: hidden boxes and pages, which a player cannot.
    for (const s of saved) if (s.locked) put(s);
    if (!docScrollX && !docScrollY) window.scrollTo({ left: page.x, top: page.y, behavior: 'instant' });
    return () => {
      for (const s of saved) put(s);
      window.scrollTo({ left: page.x, top: page.y, behavior: 'instant' });
    };
  };

  const modal = modalSel ? document.querySelector(modalSel) : null;
  const inActiveLayer = (el) => !modal || modal.contains(el);

  /** The first match of `re` in text node n that is drawn on more than one line. */
  const splitMatch = (n, re) => {
    for (const m of n.textContent.matchAll(re)) {
      const range = document.createRange();
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const tops = new Set(Array.from(range.getClientRects()).filter((r) => r.width > 0.5).map((r) => Math.round(r.top)));
      if (tops.size > 1) return m[0];
    }
    return null;
  };
  /** Words of alphabetic scripts, and the space-delimited phrases of a CJK title, name or label (sentences break freely). */
  const checkSplitWords = (n, owner) => {
    const word = splitMatch(n, /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\d]{2,}/gu);
    if (word) out.push({ check: 'word-broken', selector: describe(owner), detail: `"${word}" split across lines in "${snippet(owner)}"` });
    const phrases =
      owner.closest('h1, h2, h3, h4') ||
      owner.matches('[class*="title"], [class*="name"]') ||
      (owner.closest(labelSel) && !/[，。；：！？、]/.test(n.textContent));
    const phrase = phrases ? splitMatch(n, /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu) : null;
    if (phrase) out.push({ check: 'cjk-broken', selector: describe(owner), detail: `"${phrase}" split across lines in "${snippet(owner)}"` });
  };
  const transformScale = (el) => {
    let scale = 1;
    for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
      const tf = getComputedStyle(a).transform;
      if (!tf || tf === 'none') continue;
      const m = new DOMMatrixReadOnly(tf);
      scale *= Math.hypot(m.a, m.b);
    }
    return scale;
  };
  const isFramed = (el, cs) =>
    el.matches(interactiveSel) || (cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) || parseFloat(cs.borderLeftWidth) > 0;
  /** The box text must stay in: its own frame, or with frameAncestors the nearest one, up to a scroller or a badge. */
  const frameOf = (owner) => {
    for (let a = owner; a && (a === owner || (a !== document.body && a !== document.documentElement)); a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.position === 'absolute' && (a === owner || !frameAncestors || !isFramed(a, cs))) return null;
      if (isFramed(a, cs)) return cs.position === 'absolute' ? null : a;
      if (!frameAncestors || cs.position === 'fixed' || scrolls(cs.overflowX) || scrolls(cs.overflowY)) return null;
    }
    return null;
  };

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
    if (splitWords && range.getClientRects().length > 1) checkSplitWords(n, owner);
    if (textOwners.has(owner)) continue;
    textOwners.add(owner);
    const ob = owner.getBoundingClientRect();
    // A 1x1 visually hidden (sr-only) box is read by screen readers, never drawn at its size.
    if (minText > 0 && ob.width > 1 && ob.height > 1) {
      const px = (parseFloat(getComputedStyle(owner).fontSize) || 0) * (owner.currentCSSZoom ?? 1) * (scaledText ? transformScale(owner) : 1);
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
      // Rects are drawn pixels; client sizes, borders and scroll offsets are the element's own, before zoom and transforms.
      const z = (a.currentCSSZoom ?? 1) * transformScale(a);
      const bl = (parseFloat(cs.borderLeftWidth) || 0) * z;
      const bt = (parseFloat(cs.borderTopWidth) || 0) * z;
      const box = { left: ar.left + bl, top: ar.top + bt, right: ar.left + bl + a.clientWidth * z, bottom: ar.top + bt + a.clientHeight * z };
      // No scrolling reaches text before the scroll origin. A reversed scroller has its origin at the other end.
      const reverse = cs.flexDirection.endsWith('-reverse');
      const before = (start, edge, scrolled) => scrollLayers && !reverse && start < edge - scrolled * z - tol;
      if (!xDone) {
        if (scrolls(cs.overflowX)) {
          xDone = true;
          if (cs.direction !== 'rtl' && before(tr.left, box.left, a.scrollLeft)) {
            out.push({ check: 'text-clipped', selector: describe(owner), detail: `"${snippet(owner)}" starts left of where ${describe(a)} can scroll [${box.left.toFixed(0)}..] text [${tr.left.toFixed(0)}..]` });
            reported = true;
          }
        } else if (clips(cs.overflowX) && (tr.left < box.left - tol || tr.right > box.right + tol)) {
          out.push({ check: 'text-clipped', selector: describe(owner), detail: `"${snippet(owner)}" cut horizontally by ${describe(a)} [${box.left.toFixed(0)}..${box.right.toFixed(0)}] text [${tr.left.toFixed(0)}..${tr.right.toFixed(0)}]` });
          reported = true;
        }
      }
      if (!yDone && !reported) {
        if (scrolls(cs.overflowY)) {
          yDone = true;
          if (before(tr.top, box.top, a.scrollTop)) {
            out.push({ check: 'text-clipped', selector: describe(owner), detail: `"${snippet(owner)}" starts above where ${describe(a)} can scroll [${box.top.toFixed(0)}..] text [${tr.top.toFixed(0)}..]` });
            reported = true;
          }
        } else if (clips(cs.overflowY) && (tr.top < box.top - tol || tr.bottom > box.bottom + tol)) {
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
    const frame = frameOf(owner);
    if (frame) {
      const or = frame.getBoundingClientRect();
      if (tr.left < or.left - 1.5 || tr.right > or.right + 1.5 || tr.top < or.top - 1.5 || tr.bottom > or.bottom + 1.5) {
        out.push({ check: 'text-overflow', selector: describe(owner), detail: `"${snippet(owner)}" spills past its frame${frame === owner ? '' : ` ${describe(frame)}`} [${or.left.toFixed(0)},${or.top.toFixed(0)}..${or.right.toFixed(0)},${or.bottom.toFixed(0)}] text [${tr.left.toFixed(0)},${tr.top.toFixed(0)}..${tr.right.toFixed(0)},${tr.bottom.toFixed(0)}]` });
        continue;
      }
    }
    if (outside(owner, tr)) {
      out.push({ check: 'offscreen', selector: describe(owner), detail: `text "${snippet(owner)}" outside the ${vw}x${vh} viewport [${tr.left.toFixed(0)},${tr.top.toFixed(0)}..${tr.right.toFixed(0)},${tr.bottom.toFixed(0)}]` });
    }
  }

  // Browsers may break before an atomic <svg> or <img> even after U+00A0, which leaves the icon alone on a line.
  for (const icon of iconSel ? Array.from(document.querySelectorAll(iconSel)) : []) {
    const prev = icon.previousSibling;
    if (!prev || prev.nodeType !== Node.TEXT_NODE || !prev.data.endsWith('\u00a0') || !visible(icon)) continue;
    const range = document.createRange();
    range.setStart(prev, prev.data.length - 1);
    range.setEnd(prev, prev.data.length);
    const line = range.getBoundingClientRect();
    const box = icon.getBoundingClientRect();
    const mid = (box.top + box.bottom) / 2;
    if (line.height > 0 && box.height > 0 && (mid < line.top - 2 || mid > line.bottom + 2)) {
      const owner = icon.parentElement;
      out.push({ check: 'icon-orphan', selector: describe(owner), detail: `"${snippet(owner)}" icon wrapped away from the word before it (text line ${line.top.toFixed(0)}..${line.bottom.toFixed(0)}, icon ${box.top.toFixed(0)}..${box.bottom.toFixed(0)})` });
    }
  }

  // 2. Interactive elements: off screen, covered, overlapping, too small.
  const all = Array.from(document.querySelectorAll(interactiveSel)).filter((el) => visible(el) && !(ignoreSel && el.matches(ignoreSel)) && !el.closest('[aria-hidden="true"], [inert]'));
  const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  const probe = (el) => {
    const vis = clippedRect(el);
    if (vis.right - vis.left < 2 || vis.bottom - vis.top < 2) return { vis, shown: false, ok: false, hit: null };
    const hit = document.elementFromPoint((vis.left + vis.right) / 2, (vis.top + vis.bottom) / 2);
    return { vis, shown: true, ok: Boolean(hit && (el === hit || el.contains(hit) || hit.contains(el))), hit };
  };
  /** tapReach: the size a tap reaches and the rect it covers now. A checkbox is tapped through its whole <label>. */
  const reachOf = (el) => {
    const target = (el.matches('input') && el.closest('label')) || el;
    const r = target.getBoundingClientRect();
    const size = { w: target.offsetWidth || r.width, h: target.offsetHeight || r.height };
    const after = getComputedStyle(target, '::after');
    // An ::after of an unpositioned control hangs off an ancestor, so its insets say nothing about this control.
    if (!after.content || after.content === 'none' || after.position !== 'absolute' || getComputedStyle(target).position === 'static') return { size, slop: r };
    const neg = (v) => Math.max(0, -(parseFloat(v) || 0));
    const s = { left: neg(after.left), right: neg(after.right), top: neg(after.top), bottom: neg(after.bottom) };
    const undo = scrollToCentre(target);
    const c = target.getBoundingClientRect();
    const cx = (c.left + c.right) / 2;
    const cy = (c.top + c.bottom) / 2;
    const points = { left: [c.left - s.left / 2, cy], right: [c.right + s.right / 2, cy], top: [cx, c.top - s.top / 2], bottom: [cx, c.bottom + s.bottom / 2] };
    for (const side of Object.keys(s)) {
      const [x, y] = points[side];
      // Past the screen edge the edge itself is the target.
      if (s[side] < 1 || x < 0 || y < 0 || x >= vw || y >= vh) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !(target.contains(hit) || hit.closest(interactiveSel))) s[side] = 0;
    }
    undo();
    size.w += s.left + s.right;
    size.h += s.top + s.bottom;
    return { size, slop: { left: r.left - s.left, right: r.right + s.right, top: r.top - s.top, bottom: r.bottom + s.bottom } };
  };
  const tappable = [];
  for (const el of outer) {
    if (!inActiveLayer(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (outside(el, r)) {
      out.push({ check: 'offscreen', selector: describe(el), detail: `"${snippet(el)}" outside the ${vw}x${vh} viewport [${r.left.toFixed(0)},${r.top.toFixed(0)}..${r.right.toFixed(0)},${r.bottom.toFixed(0)}]` });
    }
    if (getComputedStyle(el).pointerEvents === 'none') continue;
    const layer = layerOf(el);
    let seen = probe(el);
    // The part a scroller hides is neither drawn nor tappable, so only the visible box can overlap (#26).
    const entry = { el, layer, r: seen.vis, own: layerRect(el, layer) };
    // Hidden or covered where it is now (a fixed bar over the end of the page): judge it where scrolling puts it.
    if (scrollLayers && !seen.ok && layer !== 'fixed') {
      const undo = scrollToCentre(el);
      seen = probe(el);
      undo();
    }
    if (!seen.shown) continue;
    if (!seen.ok) {
      out.push({ check: 'covered', selector: describe(el), detail: `"${snippet(el)}" covered at its centre by ${seen.hit ? describe(seen.hit) : 'nothing'}` });
      continue;
    }
    tappable.push(entry);
    if (touch && tapReach) Object.assign(entry, reachOf(el));
    else if (touch) {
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
  const inter = (a, b) => ({ x: Math.min(a.right, b.right) - Math.max(a.left, b.left), y: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) });
  for (let i = 0; i < tappable.length; i++) {
    for (let j = i + 1; j < tappable.length; j++) {
      const p = tappable[i];
      const q = tappable[j];
      const same = p.layer === q.layer;
      // Layers that scroll apart (a fixed bar over a list) overlap only at some scroll positions; `covered` judges those.
      const apart = (scrollLayers || tapReach) && !same && (layerScrolls(p.layer) || layerScrolls(q.layer));
      if (scrollLayers && apart) continue;
      const o = scrollLayers && same ? inter(p.own, q.own) : inter(p.r, q.r);
      if (o.x > 2 && o.y > 2) {
        const pair = [describe(p.el), describe(q.el)].sort();
        out.push({ check: 'overlap', selector: pair.join(' ⨯ '), detail: `overlap ${o.x.toFixed(0)}x${o.y.toFixed(0)} px` });
        continue;
      }
      if (!p.size || !q.size || apart) continue;
      // Controls paint in document order, so a later control's slop takes the taps where it reaches over an earlier one.
      const [early, late] = p.el.compareDocumentPosition(q.el) & Node.DOCUMENT_POSITION_FOLLOWING ? [p, q] : [q, p];
      const s = inter(late.slop, early.slop);
      if (s.x > 0.5 && s.y > 0.5) {
        if (s.y <= s.x) early.size.h -= s.y;
        else early.size.w -= s.x;
        early.takenBy = late.el;
      }
    }
  }
  for (const { el, size, takenBy } of tappable) {
    if (size && Math.min(size.w, size.h) < minTarget - 0.5) {
      const by = takenBy ? ` (part of it under the hit slop of ${describe(takenBy)})` : '';
      out.push({ check: 'tap-small', selector: describe(el), detail: `"${snippet(el)}" touch target ${size.w.toFixed(0)}x${size.h.toFixed(0)} < ${minTarget}${by}` });
    }
  }

  // A scroll box makes an element count as reachable; mustShowSel ones must be whole without scrolling.
  for (const el of mustShowSel ? Array.from(document.querySelectorAll(mustShowSel)) : []) {
    if (!visible(el) || !inActiveLayer(el)) continue;
    const r = el.getBoundingClientRect();
    const vis = clippedRect(el);
    if (vis.left > r.left + tol || vis.top > r.top + tol || vis.right < r.right - tol || vis.bottom < r.bottom - tol) {
      out.push({ check: 'below-fold', selector: describe(el), detail: `"${snippet(el)}" [${r.left.toFixed(0)},${r.top.toFixed(0)}..${r.right.toFixed(0)},${r.bottom.toFixed(0)}] shows only [${vis.left.toFixed(0)},${vis.top.toFixed(0)}..${vis.right.toFixed(0)},${vis.bottom.toFixed(0)}] without scrolling` });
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
