// ============================================================
// COLD EMAIL PROMPT — the single prompt that writes a first-touch email.
//
// It lives here, not in send-worker, because Preview and Send must ask the
// model the same question. They used to build their own prompts: Preview used
// the fact-writer contract, Send used this one. So "Preview" showed a draft
// that was not the email the worker would generate, and the owner was told to
// approve an email he had never seen.
//
// The shape is the plain, honest structure, tenant-generic through the offer
// and the owner's points:
//   natural 2-6 word subject (sending layer validates it)
//   greeting on its own line (first name if known, else "Hi [Company] team,")
//   problem first (one truthful sentence about their line of work)
//   what we do (the offer + at most two of the owner's points)
//   free start / pricing only when the owner's points provide those facts
//   then stop; the sending layer adds the CTA line with the owner's link,
//   signature, disclosure and opt-out to every email, follow-ups included.
//
// Pure string building. No network, no Deno globals.
// ============================================================

import { sanitizeForPrompt } from "./groq.ts";
import { type Fact, factsToPromptBlock } from "./fact-layer.ts";
import { recipientGreeting, recipientPhrase } from "./fact-writer.ts";
import { contactName } from "./contact-name.ts";
import { type NicheGuidance, nichePromptBlock } from "./niche.ts";
import {
  COLD_EMAIL_EXAMPLES,
  coldEmailOffer,
  coldEmailPoints,
} from "./cold-email-style.ts";

/** Campaign tone, allowlisted so a stored value can never inject prompt text.
 *  Shared by Preview and Send (it used to live only in send-worker, so a
 *  campaign's tone never reached the preview). */
export function toneInstruction(tone: string): string {
  switch (tone) {
    case "warm":
      return "Warm and friendly, like a helpful neighbor. No hype, no flattery.";
    case "direct":
      return "Direct and brisk. Short sentences, no small talk, one clear ask.";
    case "formal":
      return "Formal and professional. No slang, no exclamation marks.";
    case "neutral":
      return "Neutral and professional.";
    default:
      return "";
  }
}

/** The owner's voice sample is a style cue, never a source of product claims.
 *  The live profile still says "finding the businesses" from before discovery
 *  claims were retired; copying that would put a forbidden factual claim in
 *  every email. Drop only sentences that make discovery/scraping claims, keep
 *  the rest of the voice intact. */
const FORBIDDEN_VOICE_CLAIM =
  /\b(?:find|finds|finding|found)\s+(?:(?:the|your|ideal|new|more)\s+)*(?:business(?:es)?|compan(?:y|ies)|leads?|prospects?|customers?|clients?|contacts?)\b|\bgoogle\s+maps\b|\bscrap(?:e|es|ing|ed)\b|\bcrawl(?:s|ing|ed)?\b|\bdatabase\s+of\s+contacts?\b/i;

export function scrubVoiceClaims(voice: unknown): string {
  const text = String(voice ?? "").trim();
  if (!text) return "";
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => !FORBIDDEN_VOICE_CLAIM.test(s));
  return keptJoin(sentences);
}

function keptJoin(parts: string[]): string {
  return parts.join(" ").trim().slice(0, 600);
}

export function buildColdEmailPrompt(args: {
  facts: Fact[];
  senderName: string;
  leadName: unknown;
  leadCompany: unknown;
  leadJobTitle?: unknown;
  leadEmail?: unknown;
  offer: string;
  /** Business context block, already assembled by the caller. */
  biContext?: string;
  tone?: string;
  voice?: string;
  avoidHint?: string;
  sequenceSuffix?: string;
  /** Kept for caller compatibility; the old attention-angle directive is not
   *  injected because it conflicted with the pain-first structure. */
  openerDirective?: string;
  /** Owner-written points from Settings; scrubbed and max three used per email. */
  sellingPoints?: string[];
  /** Inferred from the lead/campaign so the copy adapts to the lead's niche. */
  niche?: NicheGuidance | null;
  arabic?: boolean;
}): string {
  const sender = sanitizeForPrompt(args.senderName, 60);
  const arabic = Boolean(args.arabic);
  // Never let a stale saved offer or schedule inject old claims.
  const offer = sanitizeForPrompt(coldEmailOffer(args.offer), 320);
  const contact = contactName(args.leadName, args.leadCompany, args.leadEmail);
  const recipient = arabic
    ? sanitizeForPrompt(String(args.leadCompany || contact || "العميل"), 120)
    : recipientPhrase(contact, args.leadCompany, args.leadJobTitle);
  const greeting = recipientGreeting(contact, args.leadCompany, arabic);
  const lang = arabic ? `
LANGUAGE REQUIREMENT — WRITE IN ARABIC:
- Write the subject and body in fluent Modern Standard Arabic with a professional Gulf business tone, keeping the lead's company name exactly as given in Latin or Arabic script.
- Write a natural 2-6 word Arabic subject about their work or the outreach topic. No English words unless part of a name already given, no title casing, no "Re:" prefix, no hype, no "free", no "AI", no "quick question", and never the lead's person or company name in the subject.
- Keep the same structure: greeting on its own line, one truthful niche-pain sentence, 1-2 plain sentences on what we do from the offer and at most two of the owner's points, then one plain sentence carrying ALL the free-start and pricing facts the owner's points provide (every price number, skip this sentence if the points do not mention free or pricing). If the offer mentions answering replies, handing off when a human is needed or Needs Human Attention, keep those facts in the what-we-do sentence. Do not write a closing question, sign-off or link. The sending layer adds the CTA question with the owner's link when set, plus the signature, disclosure and opt-out.
- Keep company names and technical terms in Latin script where natural.
- The JSON keys stay "subject" and "body"; values are Arabic.` : "";
  const tone = args.tone ? `\nTONE: ${args.tone}\n` : "";
  const cleanVoice = scrubVoiceClaims(args.voice ?? "");
  const voice = cleanVoice
    ? `\nTHE SENDER'S OWN VOICE — match its rhythm, sentence length and word choice. Never copy a sentence from it, and never repeat any claim in it that conflicts with the rules below:\n"""\n${cleanVoice}\n"""\n`
    : "";
  const avoid = args.avoidHint
    ? `\nIMPORTANT — the previous draft was rejected for these reasons. ${args.avoidHint}\n`
    : "";
  const points = coldEmailPoints((args.sellingPoints ?? []).join("\n")).slice(0, 5);
  const pointsBlock = points.length
    ? `\nTHE OWNER'S POINTS (the only facts you may state about us beyond the offer; use them in the owner's meaning, at most two woven in naturally; if they state a free start or prices, carry every one of those exact numbers in the pricing sentence; never add a number, client name, guarantee or claim that is not written here):\n- ${points.join("\n- ")}\n`
    : "";
  const nicheBlock = nichePromptBlock(args.niche);

  return `${args.biContext ?? ""}${factsToPromptBlock(args.facts)}${nicheBlock}Write a short, honest cold email from ${sender} ("the sender") to ${recipient}.
Our offer: ${offer}
The BUSINESS CONTEXT block above comes from the owner's Settings and is the source of truth about their business; use only those saved facts, the offer and the owner's points — never invent or fall back to an older pitch.
${tone}${voice}${pointsBlock}
Do NOT add any URL, booking link, website address, signature, sign-off, opt-out line, PS disclosure or closing CTA question — the sending layer adds the CTA line ("Want to take a look?" plus the owner's booking or website link when set), the signature, a plain-text disclosure and the plain-text opt-out at the bottom automatically.
Do NOT write a subject prefix like "Re:", "Fwd:" or "Fw:".
${avoid}
${args.sequenceSuffix ?? ""}

STRUCTURE — this exact order, no exceptions:
1. GREETING: "${greeting}" on its own line. The sending layer replaces it with the real greeting; never greet a job title, an industry phrase, or a name you were not given.
2. PROBLEM FIRST: First sentence: THE PAIN. One plain, specific, truthful sentence about a real pain in THIS lead's line of work, written in your own words for this lead's niche. It must be true for this kind of business, about their work and not about us, not a question, and with no fake compliment, flattery, or "I hope this finds you well".
3. WHAT WE DO: One or two plain sentences. State what we do plainly from the offer, plus at most two of the owner's points woven in naturally. If the offer says we answer replies, stop and hand off when a human is needed, or flag replies as Needs Human Attention, keep all of those facts in this sentence (keep the label "Needs Human Attention" recognisable). Never a feature list, no exaggerated claims, no guarantees, and no promised results or numbers.
4. FREE START / PRICING — ONLY when the owner's points provide it: if the owner's points mention a free start, free emails or prices, add ONE plain sentence carrying ALL those exact facts and numbers from the owner's points — free emails and every price number. Do not omit the monthly prices when the points list them. If the owner's points do not mention free or pricing, skip this step completely — never invent a free offer, price or number.
5. After that sentence, STOP. Do not write a CTA question, a sign-off, address, opt-out line, link or PS disclosure; the sending layer appends the CTA line, signature, disclosure and opt-out.

If the only facts you have are the business name, its industry and its city, skip extra personalisation — go straight from the pain to what we do. Restating their own name, industry or city back at them is filler and is banned: "X is a staffing agency in Denver", "the firm I'm reaching out to", "X is based in Chicago". Do NOT put the lead's person name in the subject or in the CTA; do not put the company name in the subject either.
NEVER open with a question ("Are you still...?", "Do you...?", "Imagine...", "What if..."), never stack two questions, and never start with "I", "we", "our", the product name, "quick one", or a comment about the email itself.
NEVER say or imply that we find businesses, find leads, find prospects or customers, scrape or crawl the web, use Google Maps, or sell a database of contacts. This email is written for a contact the owner already has; we write the email and run the follow-ups. Discovery language is a factual claim about the product and is forbidden.
Do not name the product unless the offer or one of the owner's points names it; never open with it.
Never offer lists of contacts, leads, candidates, clinics or buyers, and never promise a number of replies, meetings or clients.
If LEAD FACTS is empty, open with the niche pain sentence and keep the rest general — never a feature list about us.

${COLD_EMAIL_EXAMPLES}

Rules for subject:
- Write a natural, specific subject of 2-6 plain words about the lead's work or the outreach topic, in normal capitalization (for example "outreach follow ups for recruiters").
- Never start with "Re:", "Fwd:" or "Fw:" on a first email.
- Never use the lead's person name or company name in the subject.
- No punctuation other than spaces, hyphens and apostrophes; no emojis, exclamation marks, question marks, "$", "%" or brackets; no ALL-CAPS words.
- Never use hype, "free", "AI", "quick question", "idea", "guarantee", "urgent", "limited", "buy", "cheap", "best", "top", "grow", "help", "reaching out", or obvious sales jargon.
- The subject must describe outreach or their work, never imply we find or supply contacts, candidates or clients.

Rules for body:
- 40-90 words total. Short paragraphs, one to three sentences each. Plain text.
- The greeting names the recipient as given above: the business team, or the person's first name. Never greet an industry phrase, a job title, or a name you were not given.
- The opening sentence is the pain, never us: no product name, no "I", no "we", no question. It must be true for THIS LEAD'S NICHE, written in your own words — never copy a niche line word for word.
- Write in the vocabulary of THIS LEAD'S NICHE above and never describe them as another kind of business (not an "agency" for a clinic, not a clinic for a staffing firm, not a staffing firm for an agency).
- Use ONLY the facts in the LEAD FACTS block above. NEVER invent a detail — not their city, not their industry, not a rating, not a problem they are known to have, not a company size or revenue, not an award or news item, not a personal life event. If a fact is not listed there, you do not know it — so do not write it.
- When no LEAD FACTS block is present, address them by the given greeting only and personalise nothing beyond it — a vague but honest email beats a specific but invented one, always.
- NEVER claim to have researched, visited, reviewed or noticed anything about them, and never assert what they currently have, use, lack or are missing ("I noticed you don't have X").
- Never restate the lead's own name, industry or city as if it were a discovery. "X is a staffing agency in Denver" and "the firm I'm reaching out to" are filler — write the pitch instead, or nothing.
- Sell plainly: pain, what we do from the offer and owner's points, any free-start/pricing sentence from the owner's points, then stop. No closing question, no booking link, no URL — the sending layer adds the CTA line with the owner's booking or website link when set.
- Never use these words: guarantee, act now, limited time, risk-free, urgent, buy now, cheap, loan, click here, 100%, make money, congratulations, dear friend, instant, or the word "free" except in the exact free-start fact written in the owner's points (never in the subject). Never promise results, clients, meetings, revenue, awards, or data.

Return ONLY a JSON object with this exact format:
{"subject":"...","body":"line1\\nline2\\nline3","claims":[{"sentence":"exact sentence from body","fact_ids":["f1"]}]}
The body must use \\n between paragraphs.
Every sentence that states a number, a name, a place, a rating, or anything about this specific business must cite at least one fact id from VERIFIED FACTS. If no fact supports a sentence, do not write the sentence. Generic sentences about their line of work (the niche pain), what we do, and the free-start/pricing facts written in the owner's points do not need a fact id — keep them generic and truthful, and quote only numbers written in the owner's points. A shorter true email beats a richer invented one.${lang}`;
}
