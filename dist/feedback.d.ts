import type { KitLang, PortalProvider, PortalTarget } from './portal.js';
export declare const DEFAULT_FEEDBACK_REPO = "https://github.com/iCodeWoodsGames/feedback";
export declare const DEFAULT_FEEDBACK_EMAIL = "icodewoods@gmail.com";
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
export declare const FEEDBACK_STRINGS: Record<FeedbackLang, FeedbackStrings>;
export declare function getFeedbackStrings(lang: string): FeedbackStrings;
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
export declare const FEEDBACK_FORM_STRINGS: Record<FeedbackLang, FeedbackFormStrings>;
export declare function getFeedbackFormStrings(lang: string): FeedbackFormStrings;
/** Strictly disables outbound links on Y8, GamePix, GameDistribution and other ad portals; GameMonetize allows them. */
export declare function supportsExternalLinks(target: PortalTarget, provider: PortalProvider): boolean;
export declare function detectBrowserOs(ua?: string, touchPoints?: number): string;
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
export declare function buildFeedbackSlip(params: FeedbackSlipParams): FeedbackSlip;
export interface FeedbackLinkOptions {
    /** Exact dropdown option string in iCodeWoodsGames/feedback bug.yml / idea.yml. */
    gameOption: string;
    target: PortalTarget;
    provider: PortalProvider;
    repoUrl?: string;
}
export declare function buildGitHubBugUrl(slip: FeedbackSlip, opts: FeedbackLinkOptions): string | null;
export declare function buildGitHubIdeaUrl(opts: FeedbackLinkOptions): string | null;
export declare function buildMailtoUrl(slip: FeedbackSlip, opts: {
    gameTitle: string;
    target: PortalTarget;
    provider: PortalProvider;
    email?: string;
}): string | null;
export declare function copyTextToClipboard(text: string): Promise<boolean>;
