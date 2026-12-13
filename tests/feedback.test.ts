import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFeedbackSlip,
  buildGitHubBugUrl,
  buildGitHubIdeaUrl,
  buildMailtoUrl,
  copyTextToClipboard,
  detectBrowserOs,
  supportsExternalLinks,
} from '../src/feedback.ts';
import { stubGlobals } from './helpers.ts';

test('Y8 and GamePix feedback stays copy-only; Game Jolt feedback can link out', () => {
  for (const provider of ['standalone', 'y8'] as const) {
    assert.equal(supportsExternalLinks('y8', provider), false);
  }
  for (const provider of ['standalone', 'gamepix'] as const) {
    assert.equal(supportsExternalLinks('gamepix', provider), false);
  }
  assert.equal(supportsExternalLinks('gamejolt', 'standalone'), true);
  assert.equal(supportsExternalLinks('gamedistribution', 'standalone'), false);
  assert.equal(supportsExternalLinks('gamedistribution', 'gamedistribution'), false);
  assert.equal(supportsExternalLinks('gamemonetize', 'standalone'), true, 'GameMonetize allows links and our branding');
  assert.equal(supportsExternalLinks('gamemonetize', 'gamemonetize'), true);
});

const UA = {
  edgeWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  edgeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
  operaWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  firefoxIphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  chromeIpad:
    'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariIpod:
    'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
};

/** Just enough DOM for the textarea copy fallback; `log` lists what the code did, in order. */
function fakeDom(execCommandResult: boolean | 'throw') {
  const log: string[] = [];
  const textarea = {
    value: '',
    style: {} as Record<string, string>,
    setAttribute: (name: string, value: string) => log.push(`setAttribute:${name}=${value}`),
    select: () => log.push('select'),
    remove: () => log.push('remove'),
  };
  const document = {
    body: { appendChild: (el: unknown) => log.push(el === textarea ? 'append' : 'append:unexpected') },
    createElement: (tag: string) => {
      log.push(`create:${tag}`);
      return textarea;
    },
    execCommand: (command: string) => {
      log.push(`execCommand:${command}`);
      if (execCommandResult === 'throw') throw new Error('execCommand is not allowed');
      return execCommandResult;
    },
  };
  return { document, textarea, log };
}

test('detectBrowserOs names the browser and the OS from the user agent', () => {
  const expected: Array<[string, string]> = [
    [UA.edgeWindows, 'Edge · Windows'],
    [UA.edgeAndroid, 'Edge · Android'],
    [UA.operaWindows, 'Opera · Windows'],
    [UA.firefoxLinux, 'Firefox · Linux'],
    [UA.firefoxIphone, 'Firefox · iOS'],
    [UA.chromeIpad, 'Chrome · iPadOS'],
    [UA.chromebook, 'Chrome · ChromeOS'],
    [UA.safariIpod, 'Safari · iOS'],
    ['curl/8.5.0', 'Browser · OS'],
  ];
  for (const [ua, name] of expected) assert.equal(detectBrowserOs(ua, 0), name, ua);
  assert.equal(detectBrowserOs(UA.chromeMac, 1), 'Chrome · macOS', 'one touch point (a touch-screen Mac) is not an iPad');
});

test('detectBrowserOs reads navigator by default and copes without one', (t) => {
  stubGlobals(t, { navigator: { userAgent: UA.safariMac, maxTouchPoints: 5 } });
  assert.equal(detectBrowserOs(), 'Safari · iPadOS');
  stubGlobals(t, { navigator: undefined });
  assert.equal(detectBrowserOs(), 'Browser · OS');
});

test('buildFeedbackSlip lays out localized rows and detects browser and viewport when not given', (t) => {
  stubGlobals(t, { window: { innerWidth: 390, innerHeight: 844 }, navigator: { userAgent: UA.safariIpod, maxTouchPoints: 5 } });
  const slip = buildFeedbackSlip({
    gameTitle: 'Fate Legion',
    version: '0.9.0',
    lang: 'ru',
    target: 'poki',
    provider: 'poki',
    stateSummary: 'Глава 2',
    recentErrors: ['[pageerror] A', '[runtime] B'],
  });
  assert.deepEqual(slip, {
    versionTag: 'v0.9.0 · poki',
    envSummary: 'Safari · iOS · 390x844',
    rows: [
      ['Версия', 'Fate Legion v0.9.0 (ru)'],
      ['Платформа', 'poki (poki)'],
      ['Браузер / Экран', 'Safari · iOS · 390x844'],
      ['Прогресс', 'Глава 2'],
      ['Ошибки', '[pageerror] A | [runtime] B'],
    ],
    text: [
      'Версия: Fate Legion v0.9.0 (ru)',
      'Платформа: poki (poki)',
      'Браузер / Экран: Safari · iOS · 390x844',
      'Прогресс: Глава 2',
      'Ошибки: [pageerror] A | [runtime] B',
    ].join('\n'),
  });
});

test('buildFeedbackSlip outside a browser reports an unknown environment and no errors', (t) => {
  stubGlobals(t, { window: undefined, navigator: undefined });
  const slip = buildFeedbackSlip({
    gameTitle: 'Mini Mart',
    version: '1.0.0',
    lang: 'es',
    target: 'itch',
    provider: 'standalone',
    stateSummary: 'Día 4',
    recentErrors: [],
  });
  assert.equal(slip.envSummary, 'Browser · OS · unknown');
  assert.deepEqual(slip.rows.at(-1), ['Errores recientes', 'Ninguno']);
});

test('feedback links pre-fill the GitHub issue forms and the email, honouring a custom repo and address', () => {
  const slip = buildFeedbackSlip({
    gameTitle: 'Fate Legion',
    version: '0.9.0',
    lang: 'en',
    target: 'dev',
    provider: 'standalone',
    stateSummary: 'Act 1',
    recentErrors: [],
    viewport: '800x600',
    browserOs: 'Firefox · Linux',
  });
  const opts = {
    gameOption: 'Fate Legion / 命运军团',
    target: 'dev',
    provider: 'standalone',
    repoUrl: 'https://github.com/acme/feedback/',
  } as const;

  const bug = new URL(buildGitHubBugUrl(slip, opts) ?? '');
  assert.equal(`${bug.origin}${bug.pathname}`, 'https://github.com/acme/feedback/issues/new');
  assert.deepEqual(Object.fromEntries(bug.searchParams), {
    template: 'bug.yml',
    game: 'Fate Legion / 命运军团',
    version: 'v0.9.0 · dev',
    env: 'Firefox · Linux · 800x600',
    diagnostics: slip.text,
  });

  const idea = new URL(buildGitHubIdeaUrl(opts) ?? '');
  assert.equal(`${idea.origin}${idea.pathname}`, 'https://github.com/acme/feedback/issues/new');
  assert.deepEqual(Object.fromEntries(idea.searchParams), { template: 'idea.yml', game: 'Fate Legion / 命运军团' });
  assert.match(buildGitHubIdeaUrl({ ...opts, repoUrl: undefined }) ?? '', /^https:\/\/github\.com\/iCodeWoodsGames\/feedback\/issues\/new\?/);

  const mail = buildMailtoUrl(slip, { gameTitle: 'Fate Legion', target: 'itch', provider: 'standalone', email: 'qa@example.com' }) ?? '';
  const [address, query] = mail.split('?');
  assert.equal(address, 'mailto:qa@example.com');
  const params = new URLSearchParams(query);
  assert.equal(params.get('subject'), '[Feedback] Fate Legion (v0.9.0 · dev)');
  assert.equal(params.get('body'), `${slip.text}\n\nYour message / 补充说明:\n`);
});

test('copyTextToClipboard uses the async Clipboard API when it is allowed', async (t) => {
  const written: string[] = [];
  stubGlobals(t, {
    navigator: { clipboard: { writeText: async (text: string) => { written.push(text); } } },
    document: undefined,
  });
  assert.equal(await copyTextToClipboard('Game: Fate Legion'), true);
  assert.deepEqual(written, ['Game: Fate Legion']);
});

test('copyTextToClipboard falls back to a hidden textarea when the Clipboard API is denied or missing', async (t) => {
  const denied = { clipboard: { writeText: () => Promise.reject(new DOMException('Document is not focused', 'NotAllowedError')) } };
  for (const navigator of [denied, {}]) {
    const dom = fakeDom(true);
    stubGlobals(t, { navigator, document: dom.document });
    assert.equal(await copyTextToClipboard('Game: Fate Legion'), true);
    assert.deepEqual(dom.log, ['create:textarea', 'setAttribute:readonly=', 'append', 'select', 'execCommand:copy', 'remove']);
    assert.equal(dom.textarea.value, 'Game: Fate Legion');
    assert.deepEqual(dom.textarea.style, { position: 'fixed', opacity: '0' });
  }
});

test('copyTextToClipboard reports false when nothing can copy', async (t) => {
  stubGlobals(t, { navigator: undefined, document: undefined });
  assert.equal(await copyTextToClipboard('x'), false);

  const refused = fakeDom(false);
  stubGlobals(t, { document: refused.document });
  assert.equal(await copyTextToClipboard('x'), false);
  assert.equal(refused.log.at(-1), 'remove', 'the textarea is removed again');

  stubGlobals(t, { document: fakeDom('throw').document });
  assert.equal(await copyTextToClipboard('x'), false);
});
