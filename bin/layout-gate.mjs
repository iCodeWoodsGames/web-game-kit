// Shared layout and regression gate (#3, Studio HQ D-021): the Node half. Games supply Playwright, their screens and
// how to reach them; the kit supplies the size matrix, the generic DOM and canvas checks, the world-box check, the
// ratcheting baseline and the screenshot comparison. Model: iCodeWoodsGames/mini-mart-rush scripts/layout-audit.mjs.
// The in-page halves live in ./layout-page.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collectCanvasLabels, collectLayoutViolations, diffImages, installCanvasLabelProbe } from './layout-page.mjs';
import { collectCanvasTextSizes, collectWorldShare, installCanvasTextProbe } from './layout-page-world.mjs';

export { installCanvasLabelProbe, installCanvasTextProbe };

export const INTERACTIVE = 'button, a[href], input, select, textarea, [role="button"], [data-action]';
/** Attributes that name an element in a violation's selector (stable keys for the baseline). */
export const DESCRIBE_ATTRS = ['data-action', 'data-tab', 'data-lang', 'data-cmd', 'data-id'];

/** Phone, short landscape, tablet and desktop; `touch` sizes also get the 44 px tap-target check. */
export const LAYOUT_SIZES = Object.freeze([
  { name: '360x640', width: 360, height: 640, touch: true, kind: 'phone' },
  { name: '390x844', width: 390, height: 844, touch: true, kind: 'phone' },
  { name: '412x915', width: 412, height: 915, touch: true, kind: 'phone' },
  { name: '568x320', width: 568, height: 320, touch: true, kind: 'short-landscape' },
  { name: '667x375', width: 667, height: 375, touch: true, kind: 'short-landscape' },
  { name: '844x390', width: 844, height: 390, touch: true, kind: 'short-landscape' },
  { name: '1024x768', width: 1024, height: 768, touch: true, kind: 'tablet' },
  { name: '1280x720', width: 1280, height: 720, touch: false, kind: 'desktop' },
  { name: '960x540', width: 960, height: 540, touch: false, kind: 'desktop' },
]);

/** Route this to `abort()` in every audit context: tests never count as players (Studio HQ D-013, L-0092). */
export const ANALYTICS_ROUTE = /google-analytics|googletagmanager|gameanalytics|\/api\/send/;

export function contextOptions(size) {
  return {
    viewport: { width: size.width, height: size.height },
    isMobile: size.touch && size.width < 1000,
    hasTouch: size.touch,
    deviceScaleFactor: 1,
  };
}

/**
 * The generic DOM checks on the page as it is now: [{ check, selector, detail }]. `text-small` fails text drawn
 * under max(`minTextPx`, `minTextRatio` × the viewport's short side): 12 px is Y8's floor (Studio HQ D-040), 1.25 %
 * keeps large fullscreen frames readable. Set both to 0 to switch it off. The options after `describeAttrs` add the
 * opt-in checks listed in ./layout-page.mjs; `labelSel` says whose CJK text `splitWords` reads as a label.
 */
export function auditPage(page, opts = {}) {
  return page.evaluate(collectLayoutViolations, {
    touch: opts.touch ?? false,
    minTarget: opts.minTarget ?? 44,
    minTextPx: opts.minTextPx ?? 12,
    minTextRatio: opts.minTextRatio ?? 0.0125,
    interactiveSel: opts.interactiveSel ?? INTERACTIVE,
    toastSel: opts.toastSel ?? null,
    modalSel: opts.modalSel ?? null,
    ignoreSel: opts.ignoreSel ?? null,
    describeAttrs: opts.describeAttrs ?? DESCRIBE_ATTRS,
    splitWords: opts.splitWords ?? false,
    labelSel: opts.labelSel ?? 'button, [role="button"]',
    scrollLayers: opts.scrollLayers ?? false,
    tapReach: opts.tapReach ?? false,
    frameAncestors: opts.frameAncestors ?? false,
    scaledText: opts.scaledText ?? false,
    mustShowSel: opts.mustShowSel ?? null,
    iconSel: opts.iconSel ?? null,
  });
}

/** Canvas labels squeezed by more than 1 - minRatio since the last read (needs installCanvasLabelProbe first). */
export function readCanvasLabels(page, { minRatio = 0.85 } = {}) {
  return page.evaluate(collectCanvasLabels, minRatio);
}

/**
 * `canvas-text-small` for canvas text that never reached `minPx` CSS px since the last read. Needs
 * installCanvasTextProbe first (pass it in runLayoutMatrix's `initScripts`).
 */
export function readCanvasTextSizes(page, { minPx = 12 } = {}) {
  return page.evaluate(collectCanvasTextSizes, minPx);
}

/**
 * `world-share` when less than `min` of the frame shows the `world` canvas free of what `hud` (a selector for the HUD's
 * root or its panels) paints over it: backgrounds, borders, images and text; transparent layout boxes do not count.
 */
export function readWorldShare(page, { world = 'canvas', hud, min = 0.7, step = 4 } = {}) {
  if (!hud) throw new TypeError('readWorldShare needs hud: a selector for the HUD root or panels');
  return page.evaluate(collectWorldShare, { world, hud, min, step });
}

/**
 * The canvas hook protocol: under `?e2e=1` a game exposes `window[hook]()` returning what it drew this frame as
 * screen-space boxes `{ id, x, y, w, h, group?, onScreen? }` (drawn bounds at the drawn position, Studio HQ L-0088).
 * Resolves null when the game has no hook.
 */
export function readWorldBoxes(page, hook = '__LAYOUT_BOXES__') {
  return page.evaluate((name) => {
    const fn = window[name];
    return typeof fn === 'function' ? fn() : null;
  }, hook);
}

/**
 * World checks on drawn boxes: `world-overlap` for two boxes of different groups overlapping by more than
 * `minOverlap` px both ways (a card and its own label share a group), `world-offscreen` for an `onScreen` box that
 * leaves the viewport. `allow` lists id pairs that may overlap.
 */
export function checkWorldBoxes(boxes, { width, height, minOverlap = 2, allow = [] }) {
  const out = [];
  const allowed = new Set(allow.map((pair) => [...pair].sort().join('|')));
  const list = (boxes ?? []).filter((b) => b && b.w > 0 && b.h > 0);
  for (const b of list) {
    if (b.onScreen && (b.x < -1 || b.y < -1 || b.x + b.w > width + 1 || b.y + b.h > height + 1)) {
      out.push({ check: 'world-offscreen', selector: `world ${b.id}`, detail: `[${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}] outside ${width}x${height}` });
    }
  }
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      if (a.group !== undefined && a.group === b.group) continue;
      const pair = [String(a.id), String(b.id)].sort();
      if (allowed.has(pair.join('|'))) continue;
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ox > minOverlap && oy > minOverlap) {
        out.push({ check: 'world-overlap', selector: `world ${pair.join(' ⨯ ')}`, detail: `overlap ${Math.round(ox)}x${Math.round(oy)} px` });
      }
    }
  }
  return out;
}

export function violationKey(v) {
  return `${v.size}|${v.lang}|${v.save}|${v.screen}|${v.check}|${v.selector}`;
}

/** `'2/4'` → `{ index: 2, count: 4 }`; throws on anything else. */
export function parseShard(raw = '1/1') {
  const m = /^(\d+)\/(\d+)$/.exec(String(raw));
  const index = m ? Number(m[1]) : NaN;
  const count = m ? Number(m[2]) : NaN;
  if (!(count >= 1 && index >= 1 && index <= count)) throw new RangeError(`--shard must look like 1/4, got ${raw}`);
  return { index, count };
}

export function shardJobs(jobs, { index, count }) {
  return jobs.filter((_, i) => i % count === index - 1);
}

/**
 * The ratchet: `fresh` violations are not in the baseline (they fail the gate), `stale` baseline keys this run
 * covered but no longer saw (remove them), `next` the baseline after `--update-baseline`. `covered(key)` says
 * whether this run (this shard) audited the key's size and save.
 */
export function compareWithBaseline(violations, known, covered = () => true) {
  const knownSet = new Set(known);
  const seen = new Set(violations.map(violationKey));
  const fresh = violations.filter((v) => !knownSet.has(violationKey(v)));
  const stale = [...knownSet].filter((k) => covered(k) && !seen.has(k));
  const next = [...new Set([...[...knownSet].filter((k) => !covered(k)), ...seen])].sort();
  return { fresh, stale, next };
}

export function readBaseline(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { known: [] };
}

export function writeBaseline(file, baseline, known) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ ...baseline, known }, null, 2)}\n`);
}

/**
 * Runs `screens × langs` for every size × save job, `jobs` contexts at a time. The game supplies:
 * `prepare(page, job)` after the first load (dismiss intro, seed the save), `setLang(page, lang)`, `reset(page)` to
 * close every dialog, and screens `{ id, open(page, job) → truthy when shown, saves? }`. `audit(page, job)` may add
 * game checks (canvas labels, world boxes) to the generic DOM ones. Returns every violation, unreachable screens
 * and page errors; `auditOptions` may be a function of the job (`{ size, save }`). It never decides pass or fail (see compareWithBaseline).
 */
export async function runLayoutMatrix(opts) {
  const {
    browser,
    url,
    sizes = LAYOUT_SIZES,
    saves = ['default'],
    langs,
    screens,
    prepare = async () => {},
    setLang = async () => {},
    reset = async () => {},
    audit = async () => [],
    auditOptions = {},
    initScripts = [],
    shard = { index: 1, count: 1 },
    jobs: parallel = 3,
    screenshotDir = null,
    settleMs = 120,
  } = opts;
  const all = [];
  for (const size of sizes) for (const save of saves) all.push({ size, save });
  const mine = shardJobs(all, shard);
  const violations = [];
  const unreachable = [];
  let audited = 0;

  const runJob = async (job) => {
    const ctx = await browser.newContext(contextOptions(job.size));
    try {
      await ctx.route(ANALYTICS_ROUTE, (route) => route.abort());
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      for (const script of [installCanvasLabelProbe, ...initScripts]) await page.addInitScript(script);
      await page.goto(url, { waitUntil: 'networkidle' });
      await prepare(page, job);
      for (const lang of langs) {
        await setLang(page, lang);
        for (const screen of screens) {
          if (screen.saves && !screen.saves.includes(job.save)) continue;
          const where = { size: job.size.name, lang, save: job.save, screen: screen.id };
          if (!(await screen.open(page, job))) {
            unreachable.push(`${where.size}|${lang}|${job.save}|${screen.id}`);
            await reset(page);
            continue;
          }
          await page.waitForTimeout(settleMs);
          audited += 1;
          const found = [...(await auditPage(page, { touch: job.size.touch, ...(typeof auditOptions === 'function' ? auditOptions(job) : auditOptions) })), ...(await audit(page, { ...job, lang, screen: screen.id }))];
          if (found.length && screenshotDir) {
            mkdirSync(screenshotDir, { recursive: true });
            const shot = path.join(screenshotDir, `${where.size}-${lang}-${job.save}-${screen.id}.png`);
            await page.screenshot({ path: shot }).catch(() => {});
            for (const f of found) f.screenshot = shot;
          }
          for (const f of found) violations.push({ ...where, ...f });
          await reset(page);
        }
      }
      if (errors.length) {
        violations.push({ size: job.size.name, lang: '*', save: job.save, screen: '*', check: 'pageerror', selector: '-', detail: errors.join(' | ').slice(0, 300) });
      }
    } finally {
      await ctx.close();
    }
  };

  const queue = [...mine];
  await Promise.all(
    Array.from({ length: Math.min(Math.max(1, parallel), queue.length) }, async () => {
      while (queue.length) await runJob(queue.shift());
    }),
  );
  const coveredRuns = new Set(mine.map((j) => `${j.size.name}|${j.save}`));
  const covered = (key) => {
    const [size, , save] = key.split('|');
    return coveredRuns.has(`${size}|${save}`);
  };
  return { audited, violations, unreachable, covered };
}

/**
 * Compares a PNG with its baseline in a blank page of `diffPage` (no image dependency). A pixel changes when a
 * channel moves by more than `tolerance`; the shot fails above `maxChanged` of its pixels. A missing baseline (or
 * `update`) writes it and reports `written`. On failure the actual and a diff image go to `outDir`.
 */
export async function checkScreenshot({ diffPage, png, name, baseDir, outDir, update = false, tolerance = 32, maxChanged = 0.002 }) {
  const basePath = path.join(baseDir, name);
  if (update || !existsSync(basePath)) {
    mkdirSync(baseDir, { recursive: true });
    writeFileSync(basePath, png);
    return { ok: update, written: true, changed: 0 };
  }
  const toUrl = (buf) => `data:image/png;base64,${Buffer.from(buf).toString('base64')}`;
  const result = await diffPage.evaluate(diffImages, { a: toUrl(readFileSync(basePath)), b: toUrl(png), tolerance });
  const ok = !result.sizeChanged && result.changed <= maxChanged;
  if (!ok) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, name.replace(/\.png$/, '-actual.png')), png);
    if (result.diff) writeFileSync(path.join(outDir, name.replace(/\.png$/, '-diff.png')), Buffer.from(result.diff.split(',')[1], 'base64'));
  }
  return { ok, written: false, changed: result.changed, sizeChanged: result.sizeChanged };
}
