// ============================================================
// COLD EMAIL STYLE — the owner's plain, honest cold-email rules in one place.
//
// Shared by Preview and Send so the subject rules, the CTA line, the
// follow-up arcs and the plain-text opt-out cannot drift apart. Pure TS, no
// imports, no Deno globals — runs in Deno and Node tests.
// ============================================================

export const DEFAULT_OFFER =
  "cold email written and sent from your own Gmail, with automatic follow-ups";

// ---- OutshipAi's own offer / brand defaults --------------------------------
// The product sells itself to every niche. Settings is the source of truth for
// every profile, including OutshipAi's own account: the saved offer, selling
// points, business description, voice and signature are all used. These
// canonical facts are only the fallback when a Settings field is blank or so
// stale it scrubs away, so the pitch can never drift back to one-time pricing
// or a missing reply-agent promise.

export const OUTSHIPAI_WEBSITE = "https://out-ship.com";

export const OUTSHIPAI_OFFER =
  "OutshipAi writes and sends cold emails from your Gmail with automatic follow-ups; it answers replies, stops and hands off when a human is needed, and flags those as Needs Human Attention on your dashboard";

export const OUTSHIPAI_OFFER_AR =
  "تكتب OutshipAi وترسل رسائل بريد إلكتروني باردة من بريدك في Gmail مع متابعات تلقائية، وترد على الردود، وتتوقف وتترك الأمر لك عندما يحتاج الرد إلى إنسان، وتضع تلك الردود تحت Needs Human Attention على لوحة التحكم";

export const OUTSHIPAI_POINTS = [
  "Start with 100 emails free — no card needed",
  "Monthly plans: $37, $79 or $149",
];

export const OUTSHIPAI_POINTS_AR = [
  "ابدأ بـ 100 رسالة بريد إلكتروني مجاناً — بدون بطاقة",
  "الخطط الشهرية: 37$ و79$ و149$",
];

function lowerField(v: unknown): string {
  return String(v ?? "").trim().toLowerCase();
}

/** True for the OutshipAi-owned sender profiles (the product selling itself).
 *  Other tenants never inherit OutshipAi's pitch, pricing or website. */
export function isOutshipAiProfile(profile: Record<string, unknown> | null | undefined): boolean {
  if (!profile) return false;
  const fields = [profile.name, profile.company].map(lowerField);
  if (fields.some((v) => /^outship\s*ai$/.test(v) || v.includes("outshipai") || v.includes("outship ai"))) {
    return true;
  }
  if (/out-ship\.com/i.test(lowerField(profile.website_url))) return true;
  if (lowerField(profile.gmail_email) === "outshipai@gmail.com") return true;
  return false;
}

/** Saved Settings offer first (scrubbed of stale claims); canonical
 *  OutshipAi fallback only when Settings has no usable offer. */
export function profileEmailOffer(
  profile: Record<string, unknown> | null | undefined,
  arabic = false,
): string {
  const saved = scrubStaleClaims(profile?.offer);
  if (saved && saved !== DEFAULT_OFFER) return saved;
  if (isOutshipAiProfile(profile)) return arabic ? OUTSHIPAI_OFFER_AR : OUTSHIPAI_OFFER;
  return coldEmailOffer(profile?.offer);
}

/** Saved Settings selling points first (scrubbed, max five); canonical
 *  OutshipAi fallback only when Settings has no usable points. */
export function profileEmailPoints(
  profile: Record<string, unknown> | null | undefined,
  arabic = false,
): string[] {
  const saved = coldEmailPoints(profile?.selling_points);
  if (saved.length) return saved;
  if (isOutshipAiProfile(profile)) {
    return arabic ? [...OUTSHIPAI_POINTS_AR] : [...OUTSHIPAI_POINTS];
  }
  return [];
}

/** The sender name shown in the signature. Owned OutshipAi profiles are
 *  brand-only, never a founder's personal name. */
export function profileEmailSenderName(profile: Record<string, unknown> | null | undefined): string {
  if (isOutshipAiProfile(profile)) return "OutshipAi";
  return String(profile?.name ?? "").trim() || "OutshipAi";
}

/** Saved Settings signature is honoured (a brand-only signature block for
 *  OutshipAi; a founder's name is never allowed on an OutshipAi-owned
 *  profile). Falls back to the canonical brand sign-off. */
export function profileEmailSignature(
  profile: Record<string, unknown> | null | undefined,
  arabic = false,
): string {
  if (isOutshipAiProfile(profile)) {
    const saved = String(profile?.signature ?? "").trim();
    const brand = /outship\s*ai/i;
    if (saved && brand.test(saved)) {
      const lines = saved.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const signOff = /^(?:best|kind)\s+regards\b|^(?:regards|sincerely|warmly|cheers|thanks|thank you|best)[,!]?$|^(?:مع التحية|تحياتي)/i;
      if (lines.length <= 3 && lines.every((l) => brand.test(l) || signOff.test(l))) return saved;
    }
    return resolveColdEmailSignature(null, "OutshipAi", arabic);
  }
  return resolveColdEmailSignature(profile?.signature, profile?.name ?? "OutshipAi", arabic);
}

/** The one CTA link comes from Settings (booking link preferred, then the
 *  website URL). OutshipAi-owned profiles fall back to the OutshipAi website
 *  when Settings has no valid link. */
export function profileCtaLink(profile: Record<string, unknown> | null | undefined): string {
  const saved = selectCtaLink(profile);
  if (saved) return saved;
  if (isOutshipAiProfile(profile)) return OUTSHIPAI_WEBSITE;
  return "";
}

// ---- CTA link -------------------------------------------------------------
// The model never writes a link. The sending layer appends one deterministic
// CTA line — a short question plus the owner's booking link (preferred) or
// website URL — to every email, first touch and follow-up alike.

/** Validate and normalise a user-supplied booking/website URL. Accepts an
 *  ordinary public http(s) address (adding https:// when the scheme is
 *  omitted) and rejects anything else, including credentials or spaces. */
export function normalizeCtaLink(raw: unknown): string {
  let s = String(raw ?? "").trim();
  if (!s) return "";
  s = s.replace(/^[<("'“”‘’]+|[>)"'“”‘’]+$/g, "").replace(/[.,;]+$/g, "").trim();
  if (!s || s.length > 300 || /\s/.test(s)) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    if (!/^[\w-]+(?:\.[\w-]+)+(?:[/?#]|$)/i.test(s)) return "";
    s = `https://${s}`;
  }
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    if (!u.hostname || !u.hostname.includes(".")) return "";
    if (u.username || u.password) return "";
    return s;
  } catch {
    return "";
  }
}

/** Booking link takes priority over website URL; first valid one wins. */
export function selectCtaLink(profile: Record<string, unknown> | null | undefined): string {
  if (!profile) return "";
  return normalizeCtaLink(profile.booking_link) || normalizeCtaLink(profile.website_url) || "";
}

/** The deterministic CTA line: plain question + link when one is set. */
export function coldCtaLine(link: unknown, arabic = false): string {
  const url = normalizeCtaLink(link);
  const question = arabic ? "هل ترغب في إلقاء نظرة؟" : "Want to take a look?";
  return url ? `${question} ${url}` : question;
}

export const COLD_SUBJECT_MIN_WORDS = 2;
export const COLD_SUBJECT_MAX_WORDS = 6;
export const COLD_SUBJECT_MAX_CHARS = 80;

export const DEFAULT_EN_SUBJECT_IDEAS = [
  "cold email follow ups",
  "outreach follow ups",
  "email follow ups",
  "new client outreach",
];

export const DEFAULT_AR_SUBJECT_IDEAS = [
  "متابعة التواصل",
  "رسائل المتابعة",
  "متابعة العملاء",
  "تواصل قصير",
];

/** Words/phrases the owner never wants in a subject: hype, urgency, AI,
 *  "free", "quick question", or obvious sales jargon. */
const SUBJECT_BANNED =
  /\b(?:free|ai|quick|question|idea|guarantee|guaranteed|urgent|limited|risk|risk-free|buy|cheap|loan|click|make money|congratulations|dear|instant|boost|supercharge|revolutionary|unlock|skyrocket|exclusive|amazing|incredible|best|top|win|scale|grow|help|helping|reaching|checking|touching|circling)\b/i;

const SUBJECT_BANNED_PHRASES = [
  /\bquick question\b/i,
  /\bjust checking in\b/i,
  /\btouching base\b/i,
  /\bcircling back\b/i,
  /\bchecking in\b/i,
  /\bcold outbound\b/i,
  /\bgame[- ]?chang\w*\b/i,
  /\bpurple cow\b/i,
];

const ARABIC_SUBJECT_BANNED =
  /(?:سؤال\s+سريع|فكرة|مجان[ًاa]?|ضمان|عاجل|محدود|اشتري|رخيص|تخفيض|حصري|مذهل|أفضل|افضل)/;

const ARABIC_SUBJECT_BANNED_PHRASES = [/سؤال\s+سريع/, /فكرة\s+سريعة/, /تواصل\s+بارد/];

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordCount(s: string): number {
  return s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

/** Strip the thread prefix that follow-up delivery adds later. */
export function stripSubjectPrefix(subject: string): string {
  return String(subject ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:re|fwd|fw)\s*:\s*/i, "")
    .trim();
}

/** First-touch subject shared by Preview, Send, fallback and re-touch: keep a
 *  valid natural model-written subject, otherwise pick a plain niche subject. */
export function firstTouchSubject(
  company: unknown,
  opts: {
    arabic?: boolean;
    offer?: string;
    nicheIdeas?: string[];
    avoid?: string[];
    seed?: string;
  } = {},
): string {
  return resolveFirstTouchSubject({
    company,
    arabic: opts.arabic,
    offer: opts.offer,
    nicheIdeas: opts.nicheIdeas,
    avoid: opts.avoid,
    seed: opts.seed,
  });
}

/** Resolve the subject every first-touch path sends. A valid natural
 *  model-written subject wins; if it is missing or breaks a rule, pick a clean
 *  curated niche subject. A thread prefix ("Re:") is never emitted on a first
 *  touch. */
export function resolveFirstTouchSubject(args: {
  company?: unknown;
  aiSubject?: unknown;
  offer?: string;
  arabic?: boolean;
  nicheIdeas?: string[];
  avoid?: string[];
  seed?: string;
}): string {
  const arabic = Boolean(args.arabic);
  const companyText = String(args.company ?? "").trim();
  const avoid = [companyText, ...(args.avoid ?? [])].filter(Boolean);
  const raw = stripSubjectPrefix(String(args.aiSubject ?? ""))
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (raw && isColdSubject(raw, arabic) && !mentionsAvoidName(raw, avoid)) {
    return raw;
  }
  return normalizeColdSubject("", {
    arabic,
    nicheIdeas: args.nicheIdeas ?? [],
    seed: args.seed ?? `${companyText}|${args.offer ?? ""}`,
    avoid,
  });
}

/** True when `subject` is a valid natural first-touch subject:
 *  2-6 plain words, no thread prefix, no hype/free/AI/quick-question wording,
 *  no shouting and no punctuation spam. Arabic subjects use the same rules in
 *  Arabic script. */
export function isColdSubject(subject: unknown, arabic = false): boolean {
  const raw = String(subject ?? "")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return false;
  if (raw.length > COLD_SUBJECT_MAX_CHARS) return false;
  if (/^(?:re|fwd|fw)\s*:/i.test(raw)) return false;
  if (/(.)\1{3,}/.test(raw)) return false;
  if (/[!?؟$%<>{}]/.test(raw)) return false;
  if (arabic) {
    if (!/[\u0600-\u06FF]/.test(raw)) return false;
    if (ARABIC_SUBJECT_BANNED.test(raw)) return false;
    if (ARABIC_SUBJECT_BANNED_PHRASES.some((r) => r.test(raw))) return false;
    if (!/^[\u0600-\u06FF\p{L}\p{M}\p{N}\s'’-]+$/u.test(raw)) return false;
    const n = wordCount(raw);
    return n >= COLD_SUBJECT_MIN_WORDS && n <= COLD_SUBJECT_MAX_WORDS;
  }
  if (!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s'’-]*$/u.test(raw)) return false;
  // Real words in normal case only; never SHOUT.
  if (/\b[A-Z]{4,}\b/.test(raw)) return false;
  if (SUBJECT_BANNED.test(raw)) return false;
  if (SUBJECT_BANNED_PHRASES.some((r) => r.test(raw))) return false;
  const n = wordCount(raw);
  return n >= COLD_SUBJECT_MIN_WORDS && n <= COLD_SUBJECT_MAX_WORDS;
}

const GENERIC_AVOID_NAMES = new Set([
  "your company",
  "your business",
  "your service",
  "our service",
  "our services",
  "the team",
  "there",
]);

function mentionsAvoidName(candidate: string, avoid: string[] = []): boolean {
  const c = candidate.toLowerCase();
  for (const item of avoid) {
    const full = String(item ?? "").toLowerCase().replace(/\s+/g, " ").trim();
    if (!full || full.length < 4 || GENERIC_AVOID_NAMES.has(full)) continue;
    if (c.includes(full)) return true;
    const token = full.split(/\s+/).find((w) => /[\p{L}]{4,}/u.test(w)) ?? "";
    if (token && new RegExp(`(^|[^\\p{L}])${escapeRe(token)}s?($|[^\\p{L}])`, "u").test(c)) {
      return true;
    }
  }
  return false;
}

/** Return a clean natural subject (keeping its normal case) or the best valid
 *  fallback from the niche ideas. Arabic subjects stay Arabic. */
export function normalizeColdSubject(
  subject: unknown,
  opts: { arabic?: boolean; nicheIdeas?: string[]; seed?: string; avoid?: string[] } = {},
): string {
  const arabic = Boolean(opts.arabic);
  const raw = stripSubjectPrefix(String(subject ?? ""))
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (raw && isColdSubject(raw, arabic) && !mentionsAvoidName(raw, opts.avoid)) {
    return raw;
  }
  const ideas = (opts.nicheIdeas ?? [])
    .map((s) => String(s ?? "").replace(/\s+/g, " ").trim())
    .filter((s) => isColdSubject(s, arabic) && !mentionsAvoidName(s, opts.avoid));
  const pool = ideas.length
    ? ideas
    : (arabic ? DEFAULT_AR_SUBJECT_IDEAS : DEFAULT_EN_SUBJECT_IDEAS);
  return pool[hashString(String(opts.seed ?? raw ?? "subject")) % pool.length];
}

export const OPT_OUT_EN = 'Reply "no" if you\'d rather not hear from me.';
export const OPT_OUT_AR = 'رد بكلمة "لا" إذا كنت تفضل ألا أتواصل معك.';

export const DISCLOSURE_EN =
  "PS: I use OutshipAi to help write and follow up on these emails.";
export const DISCLOSURE_AR =
  "ملاحظة: أستخدم OutshipAi للمساعدة في كتابة هذه الرسائل ومتابعتها.";

/** What "our offer" is allowed to include in a cold email. The saved profile
 *  offer can be months stale; strip discovery claims, "you bring the list",
 *  old day-3/10/21/45 schedules and "unsubscribe link in every email" so they
 *  never reach the writer or the guard. */
const STALE_CLAIM =
  /\b(?:you(?:'|’)?ll?\s+bring\s+(?:the\s+|your\s+)?list|you\s+bring\s+(?:the\s+|your\s+)?list|bring\s+(?:the\s+|your\s+)?list|find(?:s|ing)?\s+(?:the\s+|your\s+|new\s+|more\s+)?(?:business(?:es)?|leads?|prospects?|customers?|clients?|contacts?)|finds?\s+qualified\s+leads?|google\s+maps|scrap(?:e|es|ing|ed)|crawl(?:s|ing|ed)?|database\s+of\s+contacts?|unsubscribe\s+link\s+in\s+every\s+email)\b/i;

const SCHEDULE_LIST =
  /\b(?:day\s*3\s*,\s*(?:day\s*)?10\s*,\s*(?:day\s*)?21\s*(?:,|and)\s*(?:day\s*)?45|3\s*,\s*10\s*,\s*21\s*(?:,|and)\s*45|day\s*3\s+and\s+(?:day\s+)?10)\b/i;

function scrubLine(line: string): string {
  let s = String(line ?? "");
  // Drop a parenthetical schedule list, e.g. "(day 3, 10, 21, 45)".
  s = s.replace(/\s*\([^)]*(?:day\s*\d|fixed\s+schedule)[^)]*\)/gi, "");
  // Drop an inline "follows up on a fixed schedule" clause.
  s = s.replace(/,?\s*follows?\s+up\s+on\s+a\s+fixed\s+schedule/gi, "");
  // Drop an inline "follow-ups on day 3, 10..." clause.
  s = s.replace(/[,\s]+(?:and\s+)?follow[-\s]?ups?\s+on\s+day\s*\d[\d,\s\w]*/gi, "");
  s = s
    .replace(/\s+([,.;:])/g, "$1")
    .replace(/,\s*,+/g, ",")
    .replace(/\s{2,}/g, " ")
    .trim();
  // Removing an inline clause can leave a dangling connector ("..., with").
  let prev = "";
  while (prev !== s) {
    prev = s;
    s = s
      .replace(/[,\s]+(?:with|and|plus|including|on|for|then|to|by|from|that|which)\s*$/i, "")
      .replace(/[,;:]\s*$/, "")
      .trim();
  }
  const sentences = s
    .split(/(?<=[.!?])\s+/)
    .map((x) => x.trim())
    .filter(Boolean);
  return sentences
    .filter((x) => !STALE_CLAIM.test(x) && !SCHEDULE_LIST.test(x))
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function scrubStaleClaims(input: unknown): string {
  return String(input ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map(scrubLine)
    .filter(Boolean)
    .join("\n")
    .trim();
}

/** Owner-written selling points, scrubbed of stale schedules/discovery and
 *  capped at five. */
export function coldEmailPoints(raw: unknown): string[] {
  return String(raw ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim().replace(/^[-•*]\s*/, ""))
    .map((s) => scrubStaleClaims(s))
    .filter(Boolean)
    .slice(0, 5);
}

export function coldEmailOffer(raw: unknown): string {
  return scrubStaleClaims(raw) || DEFAULT_OFFER;
}

/** Follow-up arc for the owner's short 3/7/14 ladder. `step` is the sequence
 *  number (first email is 1, so follow-ups start at 2). */
export function shortFollowUpArc(step: number, totalSteps: number): string {
  if (step >= totalSteps) {
    return "ARC — FINAL NOTE: This is the last email in the thread. One or two short sentences. Say you will leave it here and leave the door open (they can reply if it is useful); do not pitch again or sound disappointed.";
  }
  if (step <= 2) {
    return "ARC — FIRST FOLLOW-UP: One or two short sentences. A gentle nudge on the note you sent. Briefly restate what we do and, if the owner's points mention a free start or pricing, repeat that one plain line with the same facts. No pressure and no new feature list. The sending layer adds the CTA link.";
  }
  return "ARC — MIDDLE FOLLOW-UP: One or two short sentences. A brief, low-pressure reminder that stays useful rather than nagging. Do not repeat the first email, do not apologise and do not add links. The sending layer adds the CTA link.";
}

/** Signature block used by Preview and Send: the profile's own signature when
 *  set (it may already include "Best regards"), otherwise a plain sign-off
 *  with the sender's display name. Never invents a person's name. */
export function resolveColdEmailSignature(
  signature: unknown,
  senderName: unknown,
  arabic = false,
): string {
  const sig = String(signature ?? "").trim();
  if (sig) return sig;
  const name = String(senderName ?? "").trim() || "OutshipAi";
  return arabic ? `مع التحية،\n${name}` : `Best regards,\n${name}`;
}

/** The greeting must stand on its own line. The writer is asked for that, but
 *  a model can fuse it into the opening sentence; enforced in one shared place
 *  so Preview and Send agree. Mirrors the old send-worker helper (including
 *  the "TriTek Staffing, Inc. team," company-suffix case). */
export function separateGreetingLine(body: string, arabic: boolean): string {
  const re = arabic
    ? /^((?:السلام عليكم|مرحباً|مرحبا|أهلاً|تحياتي)[^،\n]{0,50}[،,])([ \t]*)/u
    : /^((?:Hi|Hello|Hey|Dear|Good\s+morning|Good\s+afternoon|Greetings)\b[^,!\n]{0,50}[,!])([ \t]*)/i;
  const m = String(body ?? "").match(re);
  if (!m) return body;
  let greeting = m[1];
  let rest = String(body).slice(m[0].length);
  if (!arabic) {
    const suffix = /^[ \t]+((?:inc|llc|ltd|co|corp|plc|gmbh|pvt|llp)\b\.?)([^,!\n]{0,40}[,!])/i;
    let sm = rest.match(suffix);
    while (sm) {
      greeting += rest.slice(0, sm[0].length);
      rest = rest.slice(sm[0].length);
      sm = rest.match(suffix);
    }
  }
  if (greeting.split(/\s+/).length > 6) return body;
  if (!rest.trim()) return body;
  if (/^\r?\n\r?\n/.test(rest)) return body;
  return `${greeting}\n\n${rest.replace(/^\r?\n+/, "")}`;
}

/** Drop a model-written sign-off at the very end of the body so the sending
 *  layer's signature is the only one. */
function stripTrailingSignOff(body: string): string {
  const lines = body.split("\n");
  // Trim trailing blank lines to inspect the last non-empty line(s).
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return "";
  const signOffRe =
    /^(?:best|kind)\s+regards|^(?:regards|sincerely|warmly|cheers|thanks|thank you|best)[,!]?$/i;
  const arabicSignOffRe = /^(?:مع التحية|تحياتي|أطيب التحيات|مع خالص التحية)[،,!]?$/;
  const isSign = (line: string) =>
    signOffRe.test(line.trim()) || arabicSignOffRe.test(line.trim());
  let cut = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    if (isSign(line)) {
      cut = i;
      break;
    }
    // A sign-off line immediately followed by a name, e.g. "Best regards,\nSam".
    if (i + 1 < lines.length) {
      const prev = lines[i].trim();
      if (isSign(prev) || /^(?:best|kind)\s+regards,?$/i.test(prev)) {
        cut = i;
        break;
      }
    }
    // Only scan upward past a possible name line (short, no sentence end)
    const gap = lines.slice(i + 1).filter((l) => l.trim());
    if (gap.length > 2 || /[.!?]$/.test(line)) break;
  }
  return cut === -1 ? body.trim() : lines.slice(0, cut).join("\n").trim();
}

/** Any URL or bare domain a model might try to write. The sending layer owns
 *  the single CTA link, so model-written link lines are dropped outright. */
const LINK_IN_LINE =
  /(?:https?:\/\/|www\.)|(?<![\w@.-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|ai|app|me|dev|xyz|info)(?![\w-])/i;

/** Drop every line carrying a URL/bare domain. The deterministic CTA line is
 *  added later, after this scrub, so Preview and Send can never show a second
 *  link or a link the model invented. */
function dropUrlLines(body: string): string {
  return body
    .split("\n")
    .filter((line) => !LINK_IN_LINE.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** A model-written closing question ("Want to take a look?") is replaced by
 *  the deterministic CTA line so the link can be attached in one place. */
function stripTrailingQuestion(body: string): string {
  const lines = body.split("\n");
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return body;
  let start = lines.length - 1;
  while (start > 0 && lines[start - 1].trim()) start--;
  const para = lines.slice(start).join("\n").trim();
  if (!para || /\n/.test(para)) return body;
  if (!/\?\s*$/.test(para) || para.length > 120) return body;
  if (para.split(/\s+/).length > 14) return body;
  return lines.slice(0, start).join("\n").trim();
}

export function finalizeColdEmailBody(args: {
  body: string;
  signature?: string;
  arabic?: boolean;
  senderAddress?: string;
  /** Kept for caller compatibility. Follow-ups carry the same CTA line and
   *  footer as the first touch; there is no separate hidden-link variant. */
  followUp?: boolean;
  /** Owner's booking link or website URL; appended once as the CTA on every
   *  email — first touch, follow-up and re-touch. */
  ctaLink?: string;
}): string {
  const arabic = Boolean(args.arabic);
  const optOut = arabic ? OPT_OUT_AR : OPT_OUT_EN;
  const disclosure = arabic ? DISCLOSURE_AR : DISCLOSURE_EN;
  let body = String(args.body ?? "").replace(/\r\n/g, "\n").trim();
  // Remove an opt-out or disclosure the model may have written itself so each
  // appears once, at the very bottom, and cannot be duplicated.
  const ownLines = new Set([optOut.trim().toLowerCase(), disclosure.trim().toLowerCase()]);
  body = body
    .split("\n")
    .filter((line) => !ownLines.has(line.trim().toLowerCase()))
    .join("\n")
    .trim();
  body = dropUrlLines(body);
  body = stripTrailingSignOff(body);
  body = stripTrailingQuestion(body);
  const cta = coldCtaLine(args.ctaLink, arabic);
  if (cta) body = body ? `${body}\n\n${cta}` : cta;
  const signature = String(args.signature ?? "").trim();
  const address = String(args.senderAddress ?? "").trim();
  const parts = body ? [body] : [];
  if (signature) parts.push(signature);
  const footerLines = [disclosure];
  if (address) footerLines.push(address);
  footerLines.push(optOut);
  return `${parts.join("\n\n")}\n\n${footerLines.join("\n")}`.trim();
}

/** Human voice examples for the writer. Structure only, never copy. Square
 *  brackets are slots for LEAD FACTS or the owner's points; never invent a
 *  value. The greeting is replaced automatically with the real one, so keep it
 *  on its own line. The sending layer validates the subject and appends the
 *  CTA line with the owner's link, signature, disclosure and opt-out. */
export const COLD_EMAIL_EXAMPLES = `REFERENCE VOICE EXAMPLES — match the plain, specific tone and exact structure. Write your own words; never copy these. Square brackets are slots for LEAD FACTS or the owner's points; never invent a value. The greeting is replaced automatically with the real one, so keep it on its own line. The sending layer appends the CTA line (with the owner's link), signature, disclosure and opt-out, so the body stops after the free-start/pricing sentence.
--- Example A
Subject: outreach follow ups for recruiters
Body: "Hi [first name],
[The specific niche pain in one plain sentence, e.g. Recruiters spend more time chasing new clients than filling open roles.]
[One or two plain sentences on what the sender does — the offer, plus at most two of the owner's points, in your own words.]
[If the owner's points mention a free start, free emails or prices, one plain sentence with those exact facts and numbers; otherwise omit this sentence.]"
--- Example B
Subject: cold email for agency owners
Body: "Hi [first name],
[Agency owners end up doing new business at night because the day belongs to clients.]
[One or two plain sentences on what the sender does — the offer, plus at most two of the owner's points, in your own words.]
[If the owner's points mention a free start, free emails or prices, one plain sentence with those exact facts and numbers; otherwise omit this sentence.]"`;
