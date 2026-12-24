// ============================================================
// COLD EMAIL PROMPT — the single prompt that writes a first-touch email.
//
// It lives here, not in send-worker, because Preview and Send must ask the
// model the same question. They used to build their own prompts: Preview used
// the fact-writer contract, Send used this one. So "Preview" showed a draft
// that was not the email the worker would generate, and the owner was told to
// approve an email he had never seen.
//
// The shape is the owner's plain, honest cold-email structure:
//   personalized subject "<Company> cold outbound" (sending layer sets it)
//   greeting on its own line
//   problem first (one truthful sentence about their line of work)
//   solution second (what we do + finished free sample proof upfront)
//   honest flat monthly price on reply, no number, no long contract
//   then stop; the sending layer adds the CTA question + booking/website link,
//   signature, disclosure and opt-out.
//
// Pure string building. No network, no Deno globals.
// ============================================================

import { sanitizeForPrompt } from "./groq.ts";
import { type Fact, factsToPromptBlock } from "./fact-layer.ts";
import { recipientGreeting, recipientPhrase } from "./fact-writer.ts";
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
  /** Owner-written points from Settings; scrubbed and max two used per email. */
  sellingPoints?: string[];
  /** Inferred from the lead/campaign so the copy adapts to the lead's niche. */
  niche?: NicheGuidance | null;
  arabic?: boolean;
}): string {
  const sender = sanitizeForPrompt(args.senderName, 60);
  const arabic = Boolean(args.arabic);
  // Never let a stale saved offer or schedule inject old claims.
  const offer = sanitizeForPrompt(coldEmailOffer(args.offer), 220);
  const recipient = arabic
    ? sanitizeForPrompt(String(args.leadCompany ?? args.leadName ?? "العميل"), 120)
    : recipientPhrase(args.leadName, args.leadCompany, args.leadJobTitle);
  const greeting = recipientGreeting(args.leadName, args.leadCompany, arabic);
  const lang = arabic ? `
LANGUAGE REQUIREMENT — WRITE IN ARABIC:
- Write the subject and body in fluent Modern Standard Arabic with a professional Gulf business tone, keeping the lead's company name exactly as given in Latin or Arabic script.
- The sending layer sets the subject deterministically to "<company name> تواصل بارد" (for example "Ally Healthcare Staffing تواصل بارد"). Return that exact subject in the JSON when the company is known; if no company name is given, use 2-4 plain Arabic words with no English words, no title casing, no hype, no "free", no "AI", no "quick question", and no person name.
- Keep the same structure: greeting on its own line, one truthful niche-pain sentence, 1-2 plain sentences on what we do plus the finished free sample offer (نموذجاً مجانياً جاهزاً لمكتبك — الرسالة الأولى ومتابعتان، مقابل رد بكلمة "عينة"), then one honest sentence that you will share the flat monthly price on reply, with no long contract and no hard feelings either way. Do not quote any price number, do not write a closing question, and do not include any link. The sending layer adds the CTA question with the owner's link when set, plus the signature, disclosure and opt-out.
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
    ? `\nTHE OWNER'S POINTS (use at most two, in the owner's meaning; never add a number, client name, guarantee or claim that is not written here):\n- ${points.join("\n- ")}\n`
    : "";
  const nicheBlock = nichePromptBlock(args.niche);

  return `${args.biContext ?? ""}${factsToPromptBlock(args.facts)}${nicheBlock}Write a short, honest cold email from ${sender} ("the sender") to ${recipient}.
Our offer: ${offer}
${tone}${voice}${pointsBlock}
Do NOT add any URL, booking link, website address, signature, sign-off, opt-out line, PS disclosure or closing CTA question — the sending layer adds the CTA line ("Want to take a look?" plus the owner's booking or website link when set), the signature, a plain-text disclosure and the plain-text opt-out at the bottom automatically.
Do NOT write a subject prefix like "Re:", "Fwd:" or "Fw:".
${avoid}
${args.sequenceSuffix ?? ""}

STRUCTURE — this exact order, no exceptions:
1. GREETING: "${greeting}" on its own line. The sending layer replaces it with the real greeting; never greet a job title, an industry phrase, or a name you were not given.
2. PROBLEM FIRST: First sentence: THE PAIN. One plain, specific, truthful sentence about a real pain in THIS lead's line of work (for example: boutique staffing founders spend their day chasing clinics instead of placing nurses). It must be true for this kind of business, about their work and not about us, not a question, and with no fake compliment, flattery, or "I hope this finds you well".
3. SOLUTION SECOND: One or two plain sentences. State plainly what we do (the offer, using at most two of the owner's points — never a feature list). Then offer the small, finished, free proof upfront: reply "sample" and I'll send a free sample sequence written for their desk — the first email plus two follow-ups — so they can judge the writing before paying anything. No exaggerated claims, no guarantees, no promised results or numbers, and never offer clinic-hiring lists, candidate lists or "5 clinics hiring now" — we only deliver the sample sequence itself.
4. HONEST PRICING / ZERO PRESSURE: One plain sentence: if it's useful, I'll send the flat monthly price to handle it every week; no long contract, and no hard feelings either way. Do NOT quote a price number, do NOT mention any website price or plan, and do NOT include any link.
5. After the pricing sentence, STOP. Do not write a CTA question, a sign-off, address, opt-out line or PS disclosure; the sending layer appends the CTA line, signature, disclosure and opt-out.

If the only facts you have are the business name, its industry and its city, skip extra personalisation — go straight from the pain to what we do. Restating their own name, industry or city back at them is filler and is banned: "X is a staffing agency in Denver", "the firm I'm reaching out to", "X is based in Chicago". Do NOT put the lead's person name in the subject or in the reply/sample CTA; the lead's company name belongs in the subject's deterministic "<Company> cold outbound" form.
NEVER open with a question ("Are you still...?", "Do you...?", "Imagine...", "What if..."), never stack two questions, and never start with "I", "we", "our", the product name, "quick one", or a comment about the email itself.
NEVER say or imply that we find businesses, find leads, find prospects or customers, scrape or crawl the web, use Google Maps, or sell a database of contacts. This email is written for a contact the owner already has; we write the email and run the follow-ups. Discovery language is a factual claim about the product and is forbidden.
Do not name the product at all unless one of the owner's points explicitly names it; never open with it.
If LEAD FACTS is empty, open with the niche pain sentence and keep the rest general — never a feature list about us.

${COLD_EMAIL_EXAMPLES}

Rules for subject:
- The sending layer sets the subject deterministically to "<lead company> cold outbound" — put the lead's company name exactly as given plus " cold outbound" (e.g. "Ally Healthcare Staffing cold outbound") in the JSON subject when the company is known. Never invent a company name; if no company is given, use 2-4 plain lowercase niche words (e.g. "staffing desk followups").
- No extra punctuation, emojis, ALL CAPS words beyond the company's real name, exclamation marks, or "Re:"/"Fwd:" prefixes.
- Never use hype, "free", "AI", "quick question", "idea", "guarantee", "urgent", "limited", "buy", "cheap", "best", "top", "grow", "help", "reaching out", or obvious sales jargon.
- The subject must describe outreach, never imply we find or supply contacts, candidates or clients.

Rules for body:
- 45-85 words total. Short paragraphs, one to three sentences each. Plain text.
- The greeting names the recipient as given above: the business team, or the person's first name. Never greet an industry phrase, a job title, or a name you were not given.
- The opening sentence is the pain, never us: no product name, no "I", no "we", no question. It must be true for THIS LEAD'S NICHE, written in your own words — never copy a niche line word for word.
- Write in the vocabulary of THIS LEAD'S NICHE above and never describe them as another kind of business (not an "agency" for a clinic, not a clinic for a staffing firm, not a staffing firm for an agency).
- Use ONLY the facts in the LEAD FACTS block above. NEVER invent a detail — not their city, not their industry, not a rating, not a problem they are known to have, not a company size or revenue, not an award or news item, not a personal life event. If a fact is not listed there, you do not know it — so do not write it.
- When no LEAD FACTS block is present, address them by the given greeting only and personalise nothing beyond it — a vague but honest email beats a specific but invented one, always.
- NEVER claim to have researched, visited, reviewed or noticed anything about them, and never assert what they currently have, use, lack or are missing ("I noticed you don't have X").
- Never restate the lead's own name, industry or city as if it were a discovery. "X is a staffing agency in Denver" and "the firm I'm reaching out to" are filler — write the pitch instead, or nothing.
- Sell plainly, offer the free sample, mention the flat monthly price on reply without a number, then stop. No closing question, no booking link, no URL — the sending layer adds the CTA line with the owner's booking or website link when set.
- Never use these words: guarantee, act now, limited time, risk-free, urgent, buy now, cheap, loan, click here, 100%, make money, congratulations, dear friend, instant, or the word "free" except in the exact phrase "free sample" (never in the subject). Never promise results, clients, meetings, revenue, awards, or data.

Return ONLY a JSON object with this exact format:
{"subject":"...","body":"line1\\nline2\\nline3","claims":[{"sentence":"exact sentence from body","fact_ids":["f1"]}]}
The body must use \\n between paragraphs.
Every sentence that states a number, a name, a place, a rating, or anything about this specific business must cite at least one fact id from VERIFIED FACTS. If no fact supports a sentence, do not write the sentence. Generic sentences about their line of work (the niche pain), what we do, the free sample and the pricing line do not need a fact id — keep them generic and truthful. A shorter true email beats a richer invented one.${lang}`;
}
