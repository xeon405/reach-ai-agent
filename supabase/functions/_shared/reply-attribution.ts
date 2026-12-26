// ============================================================
// REPLY ATTRIBUTION — pure helpers for reply/OOO handling.
//
// One Gmail message_id must map to one classification row and one canonical
// outbound row (the latest emails_sent row sent at/before the reply). Automatic
// replies (out-of-office/vacation) are NOT human replies: they never mark a
// lead replied, never advance lifecycle, never cancel follow-ups and never
// produce a first_reply/handoff alert.
//
// No Supabase/Deno imports here so scripts can unit-test this module directly.
// ============================================================

import type { Classification } from "./policy.ts";

export const AUTORESPONDER_REASON = "automatic out-of-office reply";
export const AUTORESPONDER_SENTIMENT = "MAYBE" as const;

/** Small clock-skew tolerance between Gmail internalDate and our sent_at. */
export const ATTRIBUTION_SKEW_MS = 5 * 60 * 1000;

export interface GmailHeader {
  name?: string | null;
  value?: string | null;
}

export interface AutoresponderInput {
  headers?: ReadonlyArray<GmailHeader> | null;
  subject?: string | null;
  body?: string | null;
}

export interface OutboundRowLike {
  id: string;
  sent_at: string;
}

function headerValue(headers: ReadonlyArray<GmailHeader> | null | undefined, name: string): string {
  const wanted = name.toLowerCase();
  const hit = (headers ?? []).find((h) => String(h?.name ?? "").toLowerCase() === wanted);
  return String(hit?.value ?? "").trim();
}

function stripReplyPrefix(subject: string): string {
  let s = subject.trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(/^(?:re|fw|fwd)\s*[:：]\s*/i, "").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

// Header signals (RFC 3834 Auto-Submitted plus common auto-reply markers).
function hasAutoresponderHeaders(headers: ReadonlyArray<GmailHeader> | null | undefined): boolean {
  const autoSubmitted = headerValue(headers, "Auto-Submitted");
  if (autoSubmitted && !/^no$/i.test(autoSubmitted)) return true;

  for (const name of ["X-Autoreply", "X-Autorespond", "X-Auto-Reply", "X-Autoresponse"]) {
    const v = headerValue(headers, name);
    if (v && !/^(no|false|0)$/i.test(v)) return true;
  }
  const precedence = headerValue(headers, "Precedence");
  if (/^auto[_-]?reply$/i.test(precedence)) return true;
  return false;
}

const SUBJECT_AUTO_RE =
  /^(?:auto(?:matic)?[:\s-]*(?:reply|response|replied|answer)|automatic\s+(?:reply|response)|out\s+of\s+(?:the\s+)?office|away\s+from\s+(?:the\s+)?office|auto\s*[:：-]?\s*response|رد\s*(?:تلقائي|آلي|تلقائية)|إجابة\s*تلقائية|اجابة\s*تلقائية|خارج\s*المكتب|بعيد(?:ة)?\s*عن\s*المكتب)/i;

const BODY_EXPLICIT_AUTO_RE =
  /(?:this\s+is\s+(?:an?\s+)?)?auto(?:matic)?[-\s]?(?:reply|response|generated\s+(?:email|message|response))|auto(?:matically)?\s+generated\s+(?:email|message|response)|هذا\s+رد\s+تلقائي|رد\s+تلقائي|إجابة\s+تلقائية|اجابة\s+تلقائية/i;

const BODY_AWAY_RE =
  /\b(?:out\s+of\s+(?:the\s+)?office|away\s+from\s+(?:the\s+)?office|on\s+(?:annual\s+|paid\s+)?(?:leave|vacation|holiday|pto)|unavailable\s+until|limited\s+access\s+to\s+(?:email|e-mail))\b|خارج\s+المكتب|في\s+(?:إجازة|اجازة|عطلة)|بعيد(?:ة)?\s+عن\s+المكتب|لا\s+أستطيع\s+الوصول\s+إلى\s+البريد/i;

const BODY_RETURN_RE =
  /\b(?:will\s+(?:respond|reply|get\s+back|return)|get\s+back\s+to\s+you|on\s+my\s+return|return(?:ing)?\s+(?:on|to)|back\s+(?:on|in)\s+the\s+office|monitor(?:ing)?\s+(?:my\s+)?(?:email|inbox))\b|سأعود|سوف\s+أعود|سأرد|سأرجع|عند\s+عودتي|سأكون\s+متاحاً/i;

const BODY_AWAY_UNTIL_RE =
  /\b(?:out\s+of\s+(?:the\s+)?office|away\s+from\s+(?:the\s+)?office|on\s+(?:annual\s+|paid\s+)?(?:leave|vacation|holiday|pto)|unavailable)\s+(?:until|till|through)\b|خارج\s+المكتب\s+(?:حتى|إلى)|في\s+(?:إجازة|اجازة)\s+(?:حتى|إلى)/i;

/**
 * Deterministic out-of-office / vacation detector across headers, subject and
 * body (English + Arabic). Conservative on body-only wording: a bare away
 * phrase needs a return/monitoring phrase or an explicit "until" date unless
 * the message explicitly says it is an automatic reply.
 */
export function detectAutoresponder(input: AutoresponderInput): boolean {
  if (hasAutoresponderHeaders(input.headers)) return true;

  const subject = stripReplyPrefix(String(input.subject ?? ""));
  if (subject && SUBJECT_AUTO_RE.test(subject)) return true;

  const body = String(input.body ?? "").replace(/\s+/g, " ").trim();
  if (!body) return false;
  if (BODY_EXPLICIT_AUTO_RE.test(body)) return true;
  if (BODY_AWAY_RE.test(body) && (BODY_RETURN_RE.test(body) || BODY_AWAY_UNTIL_RE.test(body))) return true;
  return false;
}

function sentMs(row: OutboundRowLike): number {
  const t = new Date(row.sent_at).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Canonical outbound row for a lead reply: the latest emails_sent row whose
 * sent_at is at/before the reply time (small clock skew tolerated). Falls back
 * to the newest row, or the caller's fallback (the row being scanned).
 */
export function pickAttributionRow<T extends OutboundRowLike>(
  rows: ReadonlyArray<T>,
  replyDateMs: number,
  fallback?: T,
): T | undefined {
  if (!Number.isFinite(replyDateMs) || replyDateMs <= 0) {
    if (fallback) return fallback;
    if (!rows.length) return undefined;
    return rows.reduce((latest, r) => (sentMs(r) > sentMs(latest) ? r : latest), rows[0]);
  }
  const eligible = rows.filter((r) => sentMs(r) <= replyDateMs + ATTRIBUTION_SKEW_MS);
  if (eligible.length) {
    return eligible.reduce((latest, r) => (sentMs(r) > sentMs(latest) ? r : latest), eligible[0]);
  }
  if (fallback) return fallback;
  if (!rows.length) return undefined;
  return rows.reduce((latest, r) => (sentMs(r) > sentMs(latest) ? r : latest), rows[0]);
}

/** Canonical OOO classification: never interested, never human, never actioned. */
export function autoresponderClassification(base?: Partial<Classification>): Classification {
  return {
    intent: "autoresponder",
    confidence: Math.max(Number(base?.confidence ?? 0), 0.95),
    interested: false,
    booking_intent: false,
    unsubscribe: false,
    sentiment: AUTORESPONDER_SENTIMENT,
    requires_human: false,
    reason: AUTORESPONDER_REASON,
    suggested_action: "do_nothing",
  };
}

/** Deterministic opt-out classification: also safe when label was autoresponder. */
export function optOutClassification(base?: Partial<Classification>): Classification {
  return {
    intent: "unsubscribe",
    confidence: Math.max(Number(base?.confidence ?? 0), 0.95),
    interested: false,
    booking_intent: false,
    unsubscribe: true,
    sentiment: "NOT_INTERESTED",
    requires_human: false,
    reason: "explicit opt-out request",
    suggested_action: "suppress",
  };
}

/**
 * Normalize any classification that is (or was detected as) an autoresponder.
 * An explicit opt-out is preserved when detection was not deterministic, so
 * policy rule 1 (opt-out always wins) cannot be bypassed by a model label.
 */
export function normalizeClassification(
  cls: Classification,
  detectedAutoresponder = false,
): Classification {
  const isAuto = detectedAutoresponder || cls.intent === "autoresponder";
  if (!isAuto) {
    return cls.unsubscribe ? optOutClassification(cls) : cls;
  }
  if (!detectedAutoresponder && cls.unsubscribe) {
    // A real human opt-out should go through the suppress path, not OOO.
    return optOutClassification(cls);
  }
  return autoresponderClassification(cls);
}

/** Fields persisted on ai_classifications rows. */
export function classificationColumns(cls: Classification) {
  return {
    intent: cls.intent,
    confidence: cls.confidence ?? 0.5,
    interested: cls.interested,
    booking_intent: cls.booking_intent,
    unsubscribe: cls.unsubscribe,
    sentiment: cls.sentiment,
    requires_human: cls.requires_human,
    suggested_action: cls.suggested_action,
    reason: cls.reason,
  };
}

/** True for the unique-index violation on ai_classifications(user_id, message_id). */
export function isDuplicateKeyError(err: unknown): boolean {
  if (!err) return false;
  const anyErr = err as { code?: unknown; message?: unknown; details?: unknown };
  const text = `${anyErr.code ?? ""} ${anyErr.message ?? ""} ${anyErr.details ?? ""} ${String(err)}`;
  return /duplicate key|23505|unique constraint/i.test(text);
}
