// ============================================================
// COLD EMAIL STYLE — the owner's plain, honest cold-email rules in one place.
//
// Shared by Preview and Send so the subject rules, the free-sample proof, the
// pricing sentence, the follow-up arcs and the plain-text opt-out cannot drift
// apart. Pure TS, no imports, no Deno globals — runs in Deno and Node tests.
// ============================================================

export const DEFAULT_OFFER =
  "cold email written and sent from your own Gmail, with short follow-ups";

export const COLD_SUBJECT_MIN_WORDS = 2;
export const COLD_SUBJECT_MAX_WORDS = 4;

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

/** True when `subject` is a valid first-touch subject under the owner's rules:
 *  2-4 plain words, lowercase (Latin), no punctuation, no hype/free/AI. */
export function isColdSubject(subject: unknown, arabic = false): boolean {
  const raw = stripSubjectPrefix(String(subject ?? ""))
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .trim();
  if (!raw) return false;
  if (raw.length > 50) return false;
  if (/(.)\1{3,}/.test(raw)) return false;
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
  // Latin subjects are case-normalised before validation; the owner wants
  // all lowercase, and "Staffing Desk Followups" is a casing slip, not a
  // reason to discard a fine subject.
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

export function finalizeColdEmailBody(args: {
  body: string;
  signature?: string;
  arabic?: boolean;
  senderAddress?: string;
  followUp?: boolean;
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
  body = stripTrailingSignOff(body);
  const signature = String(args.signature ?? "").trim();
  const address = String(args.senderAddress ?? "").trim();
  const parts = [body];
  if (signature) parts.push(signature);
  const footerLines = [disclosure];
  if (address) footerLines.push(address);
  footerLines.push(optOut);
  const footer = (args.followUp ? "--\n" : "") + footerLines.join("\n");
  return `${parts.join("\n\n")}\n\n${footer}`.trim();
}

/** Human voice examples for the writer. Structure only, never copy. */
export const COLD_EMAIL_EXAMPLES = `REFERENCE VOICE EXAMPLES — match the plain, specific tone and exact structure. Write your own words; never copy these. Square brackets are slots for LEAD FACTS; never invent a value. The greeting is replaced automatically with the real one, so keep it on its own line.
--- Example A
Subject: staffing desk followups
Body: "Hi [first name],
[The specific niche pain in one sentence, e.g. Recruiters spend more time chasing clinics than placing nurses.]

We write and send the cold email from your own Gmail and handle the follow-ups. Reply "sample" and I'll send a free sample sequence written for your desk — first email plus two follow-ups — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price; no long contract, and no hard feelings either way."
--- Example B
Subject: agency new business
Body: "Hi [first name],
[Agency owners end up doing new business at night because the day belongs to clients.]

We write and send the cold email from your own Gmail and handle the follow-ups. Reply "sample" and I'll send a free sample sequence written for your desk — first email plus two follow-ups — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price; no long contract, and no hard feelings either way."
--- Example C
Subject: clinic inquiry followups
Body: "Hi [first name],
[Clinic front desks lose patient inquiries in the gap between the first message and the appointment.]

We write and send the cold email from your own Gmail and handle the follow-ups. Reply "sample" and I'll send a free sample sequence written for your desk — first email plus two follow-ups — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price; no long contract, and no hard feelings either way."`;
