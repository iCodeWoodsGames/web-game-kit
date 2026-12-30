import type { KitLang, PortalProvider, PortalTarget } from './portal.js';

export const DEFAULT_FEEDBACK_REPO = 'https://github.com/iCodeWoodsGames/feedback';
export const DEFAULT_FEEDBACK_EMAIL = 'icodewoods@gmail.com';

/** Feedback UI languages are independent of the portal SDK's supported languages. */
export type FeedbackLang = KitLang | 'th' | 'vi';

export interface FeedbackStrings {
  btn: string;
  title: string;
  leadWithLinks: string;
  leadNoLinks: string;
  privacyNote: string;
  copyBtn: string;
  copied: string;
  githubBugBtn: string;
  githubIdeaBtn: string;
  emailBtn: string;
  closeBtn: string;
  lblGame: string;
  lblPortal: string;
  lblEnv: string;
  lblState: string;
  lblErrors: string;
  none: string;
}

export const FEEDBACK_STRINGS: Record<FeedbackLang, FeedbackStrings> = {
  en: {
    btn: 'Feedback',
    title: 'Feedback & Diagnostics',
    leadWithLinks: 'Copy this privacy-safe slip or report a bug / suggest an idea directly:',
    leadNoLinks: 'Copy this privacy-safe slip and paste it into the game page comments to report a bug or share feedback:',
    privacyNote: 'Zero personal data — never includes saves, accounts, emails, or IP addresses.',
    copyBtn: 'Copy Diagnostics',
    copied: 'Copied!',
    githubBugBtn: 'Report Bug (GitHub) ↗',
    githubIdeaBtn: 'Suggest Idea ↗',
    emailBtn: 'Email Us',
    closeBtn: 'Close',
    lblGame: 'Game',
    lblPortal: 'Portal',
    lblEnv: 'Browser / Screen',
    lblState: 'Progress',
    lblErrors: 'Recent Errors',
    none: 'None',
  },
  zh: {
    btn: '反馈',
    title: '问题反馈与诊断信息',
    leadWithLinks: '复制下方无隐私诊断信息，或直接提交 Bug / 玩法建议：',
    leadNoLinks: '复制下方无隐私诊断信息，贴到游戏页面评论区即可报 Bug 或提建议：',
    privacyNote: '不含任何个人隐私、账号、邮箱或完整存档，复制仅存入剪贴板。',
    copyBtn: '复制诊断信息',
    copied: '已复制！',
    githubBugBtn: 'GitHub 报 Bug（公开）↗',
    githubIdeaBtn: '提建议 ↗',
    emailBtn: '发邮件反馈',
    closeBtn: '关闭',
    lblGame: '游戏版本',
    lblPortal: '运行平台',
    lblEnv: '浏览器 / 画面',
    lblState: '当前进度',
    lblErrors: '近期报错',
    none: '无',
  },
  ru: {
    btn: 'Отзыв',
    title: 'Отзыв и диагностика',
    leadWithLinks: 'Скопируйте сводку без личных данных или отправьте баг / идею:',
    leadNoLinks: 'Скопируйте сводку и вставьте в комментарии на странице игры:',
    privacyNote: 'Без личных данных, сохранений и почты.',
    copyBtn: 'Скопировать сводку',
    copied: 'Скопировано!',
    githubBugBtn: 'Сообщить о баге (GitHub) ↗',
    githubIdeaBtn: 'Предложить идею ↗',
    emailBtn: 'Написать на почту',
    closeBtn: 'Закрыть',
    lblGame: 'Версия',
    lblPortal: 'Платформа',
    lblEnv: 'Браузер / Экран',
    lblState: 'Прогресс',
    lblErrors: 'Ошибки',
    none: 'Нет',
  },
  es: {
    btn: 'Opinión',
    title: 'Comentarios y diagnóstico',
    leadWithLinks: 'Copia este resumen sin datos personales o envía un error / sugerencia:',
    leadNoLinks: 'Copia este resumen y pégalo en los comentarios de la página del juego:',
    privacyNote: 'Sin datos personales ni partidas guardadas.',
    copyBtn: 'Copiar diagnóstico',
    copied: '¡Copiado!',
    githubBugBtn: 'Reportar error (GitHub) ↗',
    githubIdeaBtn: 'Sugerir idea ↗',
    emailBtn: 'Enviar correo',
    closeBtn: 'Cerrar',
    lblGame: 'Juego',
    lblPortal: 'Portal',
    lblEnv: 'Navegador / Pantalla',
    lblState: 'Progreso',
    lblErrors: 'Errores recientes',
    none: 'Ninguno',
  },
  pt: {
    btn: 'Feedback',
    title: 'Feedback e diagnóstico',
    leadWithLinks: 'Copie este resumo sem dados pessoais ou envie um bug / sugestão:',
    leadNoLinks: 'Copie este resumo e cole nos comentários da página do jogo:',
    privacyNote: 'Zero dados pessoais, sem saves nem e-mail.',
    copyBtn: 'Copiar diagnóstico',
    copied: 'Copiado!',
    githubBugBtn: 'Reportar bug (GitHub) ↗',
    githubIdeaBtn: 'Sugerir ideia ↗',
    emailBtn: 'Enviar e-mail',
    closeBtn: 'Fechar',
    lblGame: 'Jogo',
    lblPortal: 'Portal',
    lblEnv: 'Navegador / Tela',
    lblState: 'Progresso',
    lblErrors: 'Erros recentes',
    none: 'Nenhum',
  },
  th: {
    btn: 'ความคิดเห็น',
    title: 'ความคิดเห็นและข้อมูลวินิจฉัย',
    leadWithLinks: 'คัดลอกข้อมูลวินิจฉัยที่ปลอดภัย หรือรายงานข้อผิดพลาด / เสนอไอเดีย:',
    leadNoLinks: 'คัดลอกข้อมูลวินิจฉัยนี้ไปวางในความคิดเห็นที่หน้าเกม เพื่อรายงานข้อผิดพลาดหรือเสนอไอเดีย:',
    privacyNote: 'ไม่มีข้อมูลส่วนบุคคล ไม่รวมข้อมูลบันทึกเกม บัญชี อีเมล หรือที่อยู่ IP',
    copyBtn: 'คัดลอกข้อมูลวินิจฉัย',
    copied: 'คัดลอกแล้ว!',
    githubBugBtn: 'รายงานข้อผิดพลาด (GitHub) ↗',
    githubIdeaBtn: 'เสนอไอเดีย ↗',
    emailBtn: 'ส่งอีเมลถึงเรา',
    closeBtn: 'ปิด',
    lblGame: 'เกม',
    lblPortal: 'แพลตฟอร์ม',
    lblEnv: 'เบราว์เซอร์ / หน้าจอ',
    lblState: 'ความคืบหน้า',
    lblErrors: 'ข้อผิดพลาดล่าสุด',
    none: 'ไม่มี',
  },
  vi: {
    btn: 'Góp ý',
    title: 'Góp ý và thông tin chẩn đoán',
    leadWithLinks: 'Sao chép thông tin chẩn đoán an toàn hoặc báo lỗi / đề xuất ý tưởng:',
    leadNoLinks: 'Sao chép thông tin chẩn đoán và dán vào bình luận trên trang trò chơi để báo lỗi hoặc góp ý:',
    privacyNote: 'Không chứa dữ liệu cá nhân, bản lưu trò chơi, tài khoản, email hay địa chỉ IP.',
    copyBtn: 'Sao chép thông tin',
    copied: 'Đã sao chép!',
    githubBugBtn: 'Báo lỗi (GitHub) ↗',
    githubIdeaBtn: 'Đề xuất ý tưởng ↗',
    emailBtn: 'Gửi email',
    closeBtn: 'Đóng',
    lblGame: 'Trò chơi',
    lblPortal: 'Nền tảng',
    lblEnv: 'Trình duyệt / Màn hình',
    lblState: 'Tiến độ',
    lblErrors: 'Lỗi gần đây',
    none: 'Không có',
  },
};

export function getFeedbackStrings(lang: string): FeedbackStrings {
  return Object.prototype.hasOwnProperty.call(FEEDBACK_STRINGS, lang) ? FEEDBACK_STRINGS[lang as FeedbackLang] : FEEDBACK_STRINGS.en;
}

/** Labels for the in-game "type and Send" form (`@icodewoods/web-game-kit/feedback-send`). */
export interface FeedbackFormStrings {
  formLead: string;
  kindBug: string;
  kindIdea: string;
  kindPraise: string;
  placeholder: string;
  noPersonalData: string;
  sendBtn: string;
  sending: string;
  sent: string;
  failed: string;
  empty: string;
  cooldown: string;
  sessionLimit: string;
}

export const FEEDBACK_FORM_STRINGS: Record<FeedbackLang, FeedbackFormStrings> = {
  en: {
    formLead: 'Or send us a short note right here:',
    kindBug: 'Bug',
    kindIdea: 'Idea',
    kindPraise: 'Praise',
    placeholder: 'What happened, or what would you like?',
    noPersonalData: 'Please no names, e-mails or other personal data. Sent only when you press Send.',
    sendBtn: 'Send',
    sending: 'Sending…',
    sent: 'Thanks! We read every message.',
    failed: 'Could not send. Please copy the slip instead.',
    empty: 'Type a message first.',
    cooldown: 'Please wait a minute before sending again.',
    sessionLimit: 'Message limit reached for this session.',
  },
  zh: {
    formLead: '也可以在这里直接给我们留言：',
    kindBug: 'Bug',
    kindIdea: '建议',
    kindPraise: '夸夸',
    placeholder: '遇到了什么问题，或者希望加点什么？',
    noPersonalData: '请勿填写姓名、邮箱等个人信息。只有点「发送」才会发出。',
    sendBtn: '发送',
    sending: '发送中…',
    sent: '谢谢！每条留言我们都会看。',
    failed: '发送失败，请改用复制诊断信息。',
    empty: '请先写几句话。',
    cooldown: '请稍等一分钟再发。',
    sessionLimit: '本次游戏的留言次数已用完。',
  },
  ru: {
    formLead: 'Или напишите нам прямо здесь:',
    kindBug: 'Баг',
    kindIdea: 'Идея',
    kindPraise: 'Похвала',
    placeholder: 'Что случилось или чего не хватает?',
    noPersonalData: 'Без имён, почты и других личных данных. Отправится только по кнопке.',
    sendBtn: 'Отправить',
    sending: 'Отправка…',
    sent: 'Спасибо! Мы читаем каждое сообщение.',
    failed: 'Не удалось отправить. Скопируйте сводку.',
    empty: 'Сначала напишите сообщение.',
    cooldown: 'Подождите минуту перед новой отправкой.',
    sessionLimit: 'Лимит сообщений на эту сессию исчерпан.',
  },
  es: {
    formLead: 'O envíanos una nota aquí mismo:',
    kindBug: 'Error',
    kindIdea: 'Idea',
    kindPraise: 'Elogio',
    placeholder: '¿Qué pasó o qué te gustaría?',
    noPersonalData: 'Sin nombres, correos ni datos personales. Solo se envía al pulsar Enviar.',
    sendBtn: 'Enviar',
    sending: 'Enviando…',
    sent: '¡Gracias! Leemos cada mensaje.',
    failed: 'No se pudo enviar. Copia el resumen.',
    empty: 'Escribe un mensaje primero.',
    cooldown: 'Espera un minuto antes de enviar otro.',
    sessionLimit: 'Límite de mensajes de esta sesión alcanzado.',
  },
  pt: {
    formLead: 'Ou envie uma nota aqui mesmo:',
    kindBug: 'Bug',
    kindIdea: 'Ideia',
    kindPraise: 'Elogio',
    placeholder: 'O que aconteceu ou o que você gostaria?',
    noPersonalData: 'Sem nomes, e-mails ou dados pessoais. Só é enviado ao tocar em Enviar.',
    sendBtn: 'Enviar',
    sending: 'Enviando…',
    sent: 'Obrigado! Lemos cada mensagem.',
    failed: 'Não foi possível enviar. Copie o resumo.',
    empty: 'Escreva uma mensagem primeiro.',
    cooldown: 'Aguarde um minuto para enviar de novo.',
    sessionLimit: 'Limite de mensagens desta sessão atingido.',
  },
  th: {
    formLead: 'หรือส่งข้อความสั้น ๆ ถึงเราที่นี่:',
    kindBug: 'ข้อผิดพลาด',
    kindIdea: 'ไอเดีย',
    kindPraise: 'คำชม',
    placeholder: 'เกิดอะไรขึ้น หรืออยากให้เพิ่มอะไร?',
    noPersonalData: 'ไม่ใส่ชื่อ อีเมล หรือข้อมูลส่วนบุคคลอื่น ส่งเมื่อกดส่งเท่านั้น',
    sendBtn: 'ส่ง',
    sending: 'กำลังส่ง…',
    sent: 'ขอบคุณ! เราอ่านข้อความทุกข้อความ',
    failed: 'ส่งไม่สำเร็จ กรุณาคัดลอกข้อมูลวินิจฉัยแทน',
    empty: 'พิมพ์ข้อความก่อน',
    cooldown: 'กรุณารอหนึ่งนาทีก่อนส่งอีกครั้ง',
    sessionLimit: 'ส่งข้อความครบจำนวนที่กำหนดในรอบนี้แล้ว',
  },
  vi: {
    formLead: 'Hoặc gửi lời nhắn ngắn cho chúng tôi tại đây:',
    kindBug: 'Báo lỗi',
    kindIdea: 'Ý tưởng',
    kindPraise: 'Khen ngợi',
    placeholder: 'Có chuyện gì xảy ra, hay bạn muốn thêm điều gì?',
    noPersonalData: 'Không ghi tên, email hay dữ liệu cá nhân khác. Chỉ gửi khi bạn bấm Gửi.',
    sendBtn: 'Gửi',
    sending: 'Đang gửi…',
    sent: 'Cảm ơn! Chúng tôi đọc mọi tin nhắn.',
    failed: 'Không gửi được. Vui lòng sao chép thông tin chẩn đoán.',
    empty: 'Hãy nhập lời nhắn trước.',
    cooldown: 'Vui lòng đợi một phút trước khi gửi lại.',
    sessionLimit: 'Đã đạt giới hạn tin nhắn của phiên này.',
  },
};

export function getFeedbackFormStrings(lang: string): FeedbackFormStrings {
  return Object.prototype.hasOwnProperty.call(FEEDBACK_FORM_STRINGS, lang) ? FEEDBACK_FORM_STRINGS[lang as FeedbackLang] : FEEDBACK_FORM_STRINGS.en;
}

/** Strictly disables outbound links on Y8, GamePix, GameDistribution and other ad portals; GameMonetize allows them. */
export function supportsExternalLinks(target: PortalTarget, provider: PortalProvider): boolean {
  if (provider === 'gamemonetize') return true;
  if (provider !== 'standalone') return false;
  return target === 'itch' || target === 'dev' || target === 'gamejolt' || target === 'gamemonetize';
}

export function detectBrowserOs(
  ua = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  touchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0,
): string {
  const browsers: ReadonlyArray<readonly [RegExp, string]> = [
    [/Edg(e|A|iOS)?\//, 'Edge'],
    [/OPR\/|Opera/, 'Opera'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/CriOS|Chrome\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ];
  const systems: ReadonlyArray<readonly [RegExp, string]> = [
    [/iPhone|iPod/, 'iOS'],
    [/iPad/, 'iPadOS'],
    [/Android/, 'Android'],
    [/CrOS/, 'ChromeOS'],
    [/Windows/, 'Windows'],
    [/Macintosh|Mac OS X/, 'macOS'],
    [/Linux/, 'Linux'],
  ];
  const b = browsers.find(([re]) => re.test(ua))?.[1] ?? 'Browser';
  let s = systems.find(([re]) => re.test(ua))?.[1] ?? 'OS';
  if (s === 'macOS' && touchPoints > 1) s = 'iPadOS';
  return `${b} · ${s}`;
}

export interface FeedbackSlip {
  versionTag: string;
  envSummary: string;
  rows: Array<[string, string]>;
  text: string;
}

export interface FeedbackSlipParams {
  gameTitle: string;
  version: string;
  lang: string;
  target: PortalTarget;
  provider: PortalProvider;
  stateSummary: string;
  recentErrors: readonly string[];
  viewport?: string;
  browserOs?: string;
}

export function buildFeedbackSlip(params: FeedbackSlipParams): FeedbackSlip {
  const s = getFeedbackStrings(params.lang);
  const vp =
    params.viewport ??
    (typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown');
  const envSummary = `${params.browserOs ?? detectBrowserOs()} · ${vp}`;
  const versionTag = `v${params.version} · ${params.target}`;
  const errVal = params.recentErrors.length > 0 ? params.recentErrors.join(' | ') : s.none;
  const rows: Array<[string, string]> = [
    [s.lblGame, `${params.gameTitle} v${params.version} (${params.lang})`],
    [s.lblPortal, `${params.target} (${params.provider})`],
    [s.lblEnv, envSummary],
    [s.lblState, params.stateSummary],
    [s.lblErrors, errVal],
  ];
  const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
  return { versionTag, envSummary, rows, text };
}

export interface FeedbackLinkOptions {
  /** Exact dropdown option string in iCodeWoodsGames/feedback bug.yml / idea.yml. */
  gameOption: string;
  target: PortalTarget;
  provider: PortalProvider;
  repoUrl?: string;
}

export function buildGitHubBugUrl(slip: FeedbackSlip, opts: FeedbackLinkOptions): string | null {
  if (!supportsExternalLinks(opts.target, opts.provider)) return null;
  const repo = (opts.repoUrl ?? DEFAULT_FEEDBACK_REPO).replace(/\/$/, '');
  const url = new URL(`${repo}/issues/new`);
  url.searchParams.set('template', 'bug.yml');
  url.searchParams.set('game', opts.gameOption);
  url.searchParams.set('version', slip.versionTag);
  url.searchParams.set('env', slip.envSummary);
  url.searchParams.set('diagnostics', slip.text);
  return url.href;
}

export function buildGitHubIdeaUrl(opts: FeedbackLinkOptions): string | null {
  if (!supportsExternalLinks(opts.target, opts.provider)) return null;
  const repo = (opts.repoUrl ?? DEFAULT_FEEDBACK_REPO).replace(/\/$/, '');
  const url = new URL(`${repo}/issues/new`);
  url.searchParams.set('template', 'idea.yml');
  url.searchParams.set('game', opts.gameOption);
  return url.href;
}

export function buildMailtoUrl(
  slip: FeedbackSlip,
  opts: { gameTitle: string; target: PortalTarget; provider: PortalProvider; email?: string },
): string | null {
  if (!supportsExternalLinks(opts.target, opts.provider)) return null;
  const to = opts.email ?? DEFAULT_FEEDBACK_EMAIL;
  const subject = `[Feedback] ${opts.gameTitle} (${slip.versionTag})`;
  const body = `${slip.text}\n\nYour message / 补充说明:\n`;
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // sandboxed iframe fallback
  }
  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
