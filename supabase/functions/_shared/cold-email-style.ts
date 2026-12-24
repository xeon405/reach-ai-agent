// ============================================================
// COLD EMAIL STYLE — the owner's plain, honest cold-email rules in one place.
//
// Shared by Preview and Send so the subject rules, the free-sample proof, the
// pricing sentence, the follow-up arcs and the plain-text opt-out cannot drift
// apart. Pure TS, no imports, no Deno globals — runs in Deno and Node tests.
// ============================================================

export const DEFAULT_OFFER =
  "cold email written and sent from your own Gmail, with short follow-ups";

// ---- CTA link -------------------------------------------------------------
// The model never writes a link. The sending layer appends one deterministic
// CTA line: a short question plus the owner's booking link (preferred) or
// website URL. Follow-ups stay link-free.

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
export const COLD_SUBJECT_MAX_WORDS = 4;
export const COLD_SUBJECT_MAX_CHARS = 80;
export const COLD_OUTBOUND_SUFFIX_EN = "cold outbound";
export const COLD_OUTBOUND_SUFFIX_AR = "تواصل بارد";

export const DEFAULT_EN_SUBJECT_IDEAS = [
  "cold email followups",
  "outreach followup emails",
  "reply followups",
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
  /\bgame[- ]?chang\w*\b/i,
  /\bpurple cow\b/i,
];

const ARABIC_SUBJECT_BANNED =
  /(?:سؤال\s+سريع|فكرة|مجان[ًاa]?|ضمان|عاجل|محدود|اشتري|رخيص|تخفيض|حصري|مذهل|أفضل|افضل)/;

const ARABIC_SUBJECT_BANNED_PHRASES = [/سؤال\s+سريع/, /فكرة\s+سريعة/];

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

/** Placeholder values that are not a real company name to personalise with. */
const GENERIC_COMPANY = new Set([
  "your company",
  "your business",
  "your service",
  "your services",
  "our company",
  "our service",
  "our services",
  "the business",
  "the company",
  "the team",
  "there",
  "unknown",
  "n/a",
  "na",
  "none",
  "null",
  "company",
  "business",
  "client",
  "customer",
  "prospect",
  "lead",
  "employer",
]);

/** Clean a lead company name for the deterministic subject prefix. Returns ""
 *  for blank/placeholder values, URLs, emails or control characters, so a
 *  bogus "your company cold outbound" subject can never be produced. */
export function subjectCompanyName(company: unknown): string {
  let s = String(company ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/[.,;:!?]+$/g, "")
    .trim();
  if (!s || s.length < 2) return "";
  if (GENERIC_COMPANY.has(s.toLowerCase())) return "";
  if (/[@<>]|https?:\/\/|www\./i.test(s)) return "";
  if (/^(?:re|fwd|fw)\s*:/i.test(s)) return "";
  if (!/^[\p{L}\p{M}\p{N}]/u.test(s)) return "";
  if (!/^[\p{L}\p{M}\p{N}\s&'’.,()\-]+$/u.test(s)) return "";
  // Keep a long legal name readable inside the 80-char subject limit.
  if (s.length > 48) s = s.slice(0, 48).trimEnd().replace(/[.,;:!?&'’.\-()]+$/g, "").trim();
  return /[\p{L}]{2,}/u.test(s) ? s : "";
}

function personalizedPrefix(raw: string, arabic: boolean): string | null {
  if (arabic) {
    const m = raw.match(new RegExp(`^(.+?)\\s+${escapeRe(COLD_OUTBOUND_SUFFIX_AR)}$`, "u"));
    return m ? m[1].trim() : null;
  }
  const m = raw.match(/^(.+?)\s+cold outbound$/i);
  return m ? m[1].trim() : null;
}

function isPersonalizedColdSubject(raw: string, arabic: boolean): boolean {
  const prefix = personalizedPrefix(raw, arabic);
  if (!prefix || raw.length > COLD_SUBJECT_MAX_CHARS) return false;
  const suffix = arabic ? COLD_OUTBOUND_SUFFIX_AR : COLD_OUTBOUND_SUFFIX_EN;
  if (!raw.endsWith(` ${suffix}`)) return false;
  if (/(.)\1{3,}/.test(raw)) return false;
  if (/[!?؟$%<>{}]/.test(raw)) return false;
  // The prefix is the lead's real company name, so real names like "Best Care"
  // or "Top Stack" stay allowed; only placeholders, URLs and punctuation spam
  // are rejected. Hype words are banned only in model-written niche subjects.
  if (GENERIC_COMPANY.has(prefix.toLowerCase())) return false;
  if (/[@<>]|https?:\/\/|www\./i.test(prefix)) return false;
  if (/^(?:re|fwd|fw)\s*:/i.test(prefix)) return false;
  if (!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s&'’.,()\-]*$/u.test(prefix)) return false;
  if (!/[\p{L}\p{M}]{2,}/u.test(prefix)) return false;
  return true;
}

/** Deterministic personalised first-touch subject: "<Company> cold outbound"
 *  (Arabic: "<Company> تواصل بارد"). Returns "" when the company is blank or a
 *  placeholder, so callers fall back to a valid niche subject. */
export function personalizedColdSubject(company: unknown, arabic = false): string {
  const clean = subjectCompanyName(company);
  if (!clean) return "";
  const subject = arabic ? `${clean} ${COLD_OUTBOUND_SUFFIX_AR}` : `${clean} ${COLD_OUTBOUND_SUFFIX_EN}`;
  return isColdSubject(subject, arabic) && isPersonalizedColdSubject(subject, arabic) ? subject : "";
}

/** First-touch subject shared by Preview, Send, fallback and re-touch: the
 *  personalised "<Company> cold outbound" when the lead has a real company
 *  name, otherwise a valid curated niche subject. */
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

/** Resolve the subject every first-touch path sends. A real company name
 *  always wins with the deterministic "<Company> cold outbound" (Arabic:
 *  "<Company> تواصل بارد"); otherwise keep a valid model-written niche subject
 *  or pick a curated one. A model-invented "<Company> cold outbound" is never
 *  accepted when the lead has no real company name. */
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
  const personalized = personalizedColdSubject(companyText, arabic);
  if (personalized) return personalized;
  const raw = stripSubjectPrefix(String(args.aiSubject ?? ""))
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const candidate = arabic ? raw : raw.toLowerCase();
  if (
    candidate &&
    isColdSubject(candidate, arabic) &&
    !personalizedPrefix(candidate, arabic) &&
    !mentionsAvoidName(candidate, avoid)
  ) {
    return candidate;
  }
  return normalizeColdSubject("", {
    arabic,
    nicheIdeas: args.nicheIdeas ?? [],
    seed: args.seed ?? `${companyText}|${args.offer ?? ""}`,
    avoid,
  });
}

/** True when `subject` is a valid first-touch subject under the owner's rules:
 *  either the deterministic personalised "<Company> cold outbound" (Arabic
 *  "<Company> تواصل بارد"), or the legacy 2-4 plain lowercase niche words.
 *  Hype/free/AI/quick-question wording is banned in both forms. */
export function isColdSubject(subject: unknown, arabic = false): boolean {
  const raw = stripSubjectPrefix(String(subject ?? ""))
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return false;
  if (raw.length > COLD_SUBJECT_MAX_CHARS) return false;
  if (/(.)\1{3,}/.test(raw)) return false;
  if (isPersonalizedColdSubject(raw, arabic)) return true;
  if (arabic) {
    if (!/[\u0600-\u06FF]/.test(raw)) return false;
    if (ARABIC_SUBJECT_BANNED.test(raw)) return false;
    if (ARABIC_SUBJECT_BANNED_PHRASES.some((r) => r.test(raw))) return false;
    if (/[!?؟!$%<>{}]/.test(raw)) return false;
    if (!/^[\u0600-\u06FF\p{L}\p{M}\p{N}\s'’-]+$/u.test(raw)) return false;
    const n = wordCount(raw);
    return n >= COLD_SUBJECT_MIN_WORDS && n <= COLD_SUBJECT_MAX_WORDS;
  }
  if (/[A-Z]/.test(raw)) return false;
  const lower = raw.toLowerCase();
  if (!/^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N}\s'’-]*$/u.test(lower)) return false;
  if (/[!?$%]/.test(lower)) return false;
  if (SUBJECT_BANNED.test(lower)) return false;
  if (SUBJECT_BANNED_PHRASES.some((r) => r.test(lower))) return false;
  const n = wordCount(lower);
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

/** Return a clean subject or the best valid fallback from the niche ideas.
 *  Latin subjects are lowercased. Arabic subjects stay Arabic. */
export function normalizeColdSubject(
  subject: unknown,
  opts: { arabic?: boolean; nicheIdeas?: string[]; seed?: string; avoid?: string[] } = {},
): string {
  const arabic = Boolean(opts.arabic);
  const raw = stripSubjectPrefix(String(subject ?? ""))
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  // Canonicalise the personalised suffix before validation. The company name
  // keeps its real casing (it is a proper name); the suffix is lowercase Latin
  // or exact Arabic.
  const pEn = !arabic ? raw.match(/^(.+?)\s+cold\s+outbound$/i) : null;
  const pAr = arabic ? raw.match(/^(.+?)\s+تواصل\s+بارد$/) : null;
  if (pEn || pAr) {
    const prefix = (pEn ? pEn[1] : pAr![1]).trim();
    const candidate = arabic
      ? `${prefix} ${COLD_OUTBOUND_SUFFIX_AR}`
      : `${prefix} ${COLD_OUTBOUND_SUFFIX_EN}`;
    if (isColdSubject(candidate, arabic)) return candidate;
  }
  // Legacy niche subjects are lowercased before validation; a casing slip
  // like "Staffing Desk Followups" is not a reason to discard a fine subject.
  const candidate = arabic ? raw : raw.toLowerCase();
  if (isColdSubject(candidate, arabic) && !mentionsAvoidName(candidate, opts.avoid)) {
    return candidate;
  }
  const ideas = (opts.nicheIdeas ?? [])
    .map((s) => String(s ?? "").replace(/\s+/g, " ").trim())
    .filter((s) => isColdSubject(s, arabic) && !mentionsAvoidName(s, opts.avoid));
  const pool = ideas.length
    ? ideas
    : (arabic ? DEFAULT_AR_SUBJECT_IDEAS : DEFAULT_EN_SUBJECT_IDEAS);
  const pick = pool[hashString(String(opts.seed ?? raw ?? "subject")) % pool.length];
  return arabic ? pick : pick.toLowerCase();
}

/** Plain-text proof/pricing disclosure, also used by the deterministic
 *  fallback so Preview, Send and the fallback say the same thing. */
export const FREE_SAMPLE_EN =
  "a free sample sequence written for your desk — first email plus two follow-ups";
export const FREE_SAMPLE_AR =
  "نموذجاً مجانياً جاهزاً لمكتبك — الرسالة الأولى ومتابعتان";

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
    return "ARC — FINAL NOTE: This is the last email in the thread. One or two short sentences. Say you will leave it here, leave the door open with the free sample (reply \"sample\"), and do not pitch again or sound disappointed.";
  }
  if (step <= 2) {
    return "ARC — FIRST FOLLOW-UP: One or two short sentences. A gentle nudge on the note you sent. Restate the free sample offer in one plain line (reply \"sample\" and I'll send the free sample sequence for their desk). No pressure, no new feature list.";
  }
  return "ARC — MIDDLE FOLLOW-UP: One or two short sentences. A brief, low-pressure reminder. Offer the free sample once more in one plain line. Do not repeat the first email, do not apologise, do not add links.";
}

/** Everything after the written body: optional signature, a plain AI
 *  disclosure, optional postal address, and the plain-text opt-out LAST.
 *  No HTML link and no unsubscribe URL in the visible email. */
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
  followUp?: boolean;
  /** Owner's booking link or website URL; appended once as the CTA on
   *  first-touch emails and re-touches. Ignored on follow-ups (link-free). */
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
  if (!args.followUp) {
    body = stripTrailingQuestion(body);
    const cta = coldCtaLine(args.ctaLink, arabic);
    if (cta) body = body ? `${body}\n\n${cta}` : cta;
  }
  const signature = String(args.signature ?? "").trim();
  const address = String(args.senderAddress ?? "").trim();
  const parts = body ? [body] : [];
  if (signature) parts.push(signature);
  const footerLines = [disclosure];
  if (address) footerLines.push(address);
  footerLines.push(optOut);
  const footer = (args.followUp ? "--\n" : "") + footerLines.join("\n");
  return `${parts.join("\n\n")}\n\n${footer}`.trim();
}

/** Human voice examples for the writer. Structure only, never copy. The
 *  subject is set by the sending layer to "<Lead company> cold outbound"; the
 *  CTA line with the owner's link is appended by the sending layer too, so the
 *  body stops after the pricing sentence. Square brackets are slots for LEAD
 *  FACTS; never invent a value. The greeting is replaced automatically with
 *  the real one, so keep it on its own line.
 */
export const COLD_EMAIL_EXAMPLES = `REFERENCE VOICE EXAMPLES — match the plain, specific tone and exact structure. Write your own words; never copy these. Square brackets are slots for LEAD FACTS; never invent a value. The greeting is replaced automatically with the real one, so keep it on its own line. The subject is set by the sending layer to "<Lead company> cold outbound"; the CTA line with the owner's link is appended by the sending layer too, so the body stops after the pricing sentence.
--- Example A
Subject: [Lead company] cold outbound
Body: "Hi [first name],
[The specific niche pain in one sentence, e.g. Recruiters spend more time chasing clinics than placing nurses.]

We write and send the cold email from your own Gmail and handle the follow-ups. Reply "sample" and I'll send a free sample sequence written for your desk — first email plus two follow-ups — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price; no long contract, and no hard feelings either way."
--- Example B
Subject: [Lead company] cold outbound
Body: "Hi [first name],
[Agency owners end up doing new business at night because the day belongs to clients.]

We write and send the cold email from your own Gmail and handle the follow-ups. Reply "sample" and I'll send a free sample sequence written for your desk — first email plus two follow-ups — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price; no long contract, and no hard feelings either way."
--- Example C
Subject: [Lead company] cold outbound
Body: "Hi [first name],
[Clinic front desks lose patient inquiries in the gap between the first message and the appointment.]

We write and send the cold email from your own Gmail and handle the follow-ups. Reply "sample" and I'll send a free sample sequence written for your desk — first email plus two follow-ups — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price; no long contract, and no hard feelings either way."`;
