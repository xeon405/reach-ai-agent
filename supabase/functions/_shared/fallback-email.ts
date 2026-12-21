// ============================================================
// FALLBACK EMAIL — the deterministic cold email used when the writer's
// output cannot be sent: no verified facts, no parseable draft, or a draft
// that survived enforcement as a fragment.
//
// It states only what the sender typed into their own profile and never
// claims anything about the prospect. Grammar matters most here, because
// this is the email that goes out when the AI path fails. It used to read
// "Hi Door No. 3, an AI sales agent that finds leads…" — a noun phrase where
// a sentence belongs — because the offer was pasted in bare.
//
// Pure TS. No network, no LLM, no ledger.
// ============================================================

import { sanitizeForPrompt } from "./groq.ts";
import { recipientGreeting } from "./fact-writer.ts";
import { type NicheGuidance } from "./niche.ts";

/** Curated, boring, deliverable fallback subjects — used when AI generation
 *  produces something unusable (gibberish, repeated characters, spammy caps). */
export function pickFallbackSubject(offer: string, company: string): string {
  const short = sanitizeForPrompt(String(offer || "my services"), 60).replace(/[,;:].*$/s, "").trim();
  const companyShort = sanitizeForPrompt(String(company || "your company"), 40);
  const list = [
    `Quick question about ${companyShort}`,
    `Idea for ${companyShort}`,
    short ? `Helping with ${short}` : `An idea for ${companyShort}`,
    `Reaching out to ${companyShort}`,
  ];
  return list[Math.floor(Math.random() * list.length)].slice(0, 60);
}

/** Arabic-curated fallback subjects — used when an Arabic email's subject
 *  can't be salvaged, so we never ship an English title stuck onto Arabic. */
export function arabicFallbackSubject(company: string): string {
  const companyShort = sanitizeForPrompt(String(company || "شركتكم"), 40);
  const list = [
    `فكرة سريعة خاصة بـ ${companyShort}`,
    `سؤال سريع عن ${companyShort}`,
    `عرض قصير لـ ${companyShort}`,
    `تواصل حول ${companyShort}`,
  ];
  return list[Math.floor(Math.random() * list.length)].slice(0, 60);
}

/** Makes any AI-produced subject professional and deliverable: preserves all
 *  scripts (Arabic emoji-free), rejects gibberish / repeated-character runs /
 *  spammy caps, and falls back to a curated subject when it can't be salvaged. */
export function sanitizeSubject(subject: string, offer = "our services", company = "your company", arabic = false): string {
  const fb = arabic ? arabicFallbackSubject(company) : pickFallbackSubject(offer, company);
  let s = String(subject ?? "").replace(/\s+/g, " ").trim();
  if (/(.)\1{2,}/.test(s)) return fb;                                        // "csssss" / "SSSS"
  const words = s.split(/\s+/).filter(Boolean);
  const wordy = words.filter((w) => /[\p{L}]{2,}/u.test(w)).length;          // letters in ANY script
  if (words.length >= 2 && wordy < 2) return fb;                             // symbol/number salad
  if (/\b[A-Z]{4,}\b/.test(s) || /[!]{2,}/.test(s) || /[$€₹£]/.test(s)) return fb;
  s = s.replace(/[^\p{L}\p{M}\p{N}_ .,!?&'@#+%:;-]/gu, "").replace(/[\uFE00-\uFE0F\u200D]/g, "").replace(/\s{2,}/g, " ").trim(); // strips emojis, keeps Arabic
  if (s.length < 4 || s === "" || !/[\p{L}]{2,}/u.test(s)) return fb;
  // "Boost Ridgelines outreach": the model tried to form a possessive by
  // bolting an "s" onto the company name. Live subjects shipped as
  // "Boost SumBridges Lead Flow" and "Boost Ambiarchs Outreach". Guessing the
  // apostrophe is worse than a plain curated subject, so this is a reject.
  const core = String(company ?? "").trim().split(/\s+/)[0] ?? "";
  if (core.length >= 4 && !s.includes("'")) {
    const glued = new RegExp(`\\b${escapeRe(core)}s\\b`, "i");
    if (glued.test(s)) return fb;
  }
  if (/^[A-Za-z]/.test(s) && /^[a-z]/.test(s)) s = s.charAt(0).toUpperCase() + s.slice(1);
  return s.slice(0, 60);
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The fixed template. `openerKey` is null on purpose: the template uses no
 *  attention angle, and claiming one would corrupt the opener statistics with
 *  rows no model ever saw. */
export function fallbackEmail(args: {
  senderName: string;
  lead: Record<string, unknown>;
  offer: string;
  arabic?: boolean;
  /** When known, opens with one honest pain angle for the lead's niche. */
  niche?: NicheGuidance | null;
}): { subject: string; body: string; openerKey: null } {
  const company = sanitizeForPrompt(args.lead.company ?? args.lead.category ?? "", 120);
  const greeting = recipientGreeting(args.lead.name, args.lead.company);
  const offer = sanitizeForPrompt(args.offer, 200).replace(/[.\s]+$/, "");
  const sign = sanitizeForPrompt(args.senderName, 60) || "Best regards";
  const subject = args.arabic
    ? arabicFallbackSubject(company)
    : pickFallbackSubject(args.offer, company);
  const pain = args.arabic ? "" : sanitizeForPrompt(args.niche?.pains?.[0] ?? "", 240);

  // "What we do: {offer}." keeps any free-text offer grammatical. Offers are
  // typed by the user, so they arrive as noun phrases ("an AI sales agent…"),
  // gerunds ("helping agencies book calls") or full clauses — only a label
  // reads correctly for all three. The niche pain line is a generic truth about
  // the kind of business, never a claim about the specific prospect.
  const body = args.arabic
    ? `السلام عليكم ${company || "فريقكم"}،\n\nما نقوم به: ${offer}.\n\nإن كان ذلك مفيدًا لـ ${company}، ردّ عليّ وسأرسل التفاصيل.\n\nمع التحية،\n${sign}`
    : `${greeting}\n\n${pain ? `${pain}\n\n` : ""}What we do: ${offer}.\n\nIf that is useful for ${company || "your team"}, reply and I will send the details.\n\nBest regards,\n${sign}`;

  return { subject, body, openerKey: null };
}
