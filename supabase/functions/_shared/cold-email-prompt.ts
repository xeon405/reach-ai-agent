// ============================================================
// COLD EMAIL PROMPT — the single prompt that writes a first-touch email.
//
// It lives here, not in send-worker, because Preview and Send must ask the
// model the same question. They used to build their own prompts: Preview used
// the fact-writer contract, Send used this one. So "Preview" showed a draft
// that was not the email the worker would generate, and the owner was told to
// approve an email he had never seen.
//
// Pure string building. No network, no Deno globals.
// ============================================================

import { sanitizeForPrompt } from "./groq.ts";
import { type Fact, factsToPromptBlock } from "./fact-layer.ts";
import { COLD_EMAIL_FEWSHOTS } from "./ai-lib.ts";
import { recipientPhrase } from "./fact-writer.ts";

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
  openerDirective?: string;
  /** Owner-written points from Settings; max two are used per email. */
  sellingPoints?: string[];
  arabic?: boolean;
}): string {
  const sender = sanitizeForPrompt(args.senderName, 60);
  const offer = sanitizeForPrompt(args.offer, 200);
  const recipient = recipientPhrase(args.leadName, args.leadCompany, args.leadJobTitle);
  const lang = args.arabic ? `
LANGUAGE REQUIREMENT — WRITE IN ARABIC:
- Write the subject and body in fluent Modern Standard Arabic with a professional Gulf business tone.
- The subject must be FULLY IN ARABIC with no English words — a foreign brand/company name may appear in Latin inside the Arabic subject, but never write an English subject or mix English and Arabic in the same phrase.
- Keep company names and technical terms in Latin script where natural.
- The JSON keys stay "subject" and "body"; values are Arabic.` : "";
  const tone = args.tone ? `\nTONE: ${args.tone}\n` : "";
  const voice = args.voice
    ? `\nTHE SENDER'S OWN VOICE — match its rhythm, sentence length and word choice. Never copy a sentence from it:\n"""\n${args.voice}\n"""\n`
    : "";
  const avoid = args.avoidHint
    ? `\nIMPORTANT — the previous draft was rejected for these reasons. ${args.avoidHint}\n`
    : "";
  const points = (args.sellingPoints ?? []).map((p) => p.trim()).filter(Boolean).slice(0, 5);
  const pointsBlock = points.length
    ? `\nTHE OWNER'S POINTS (use at most two, in the owner's meaning; never add a number, client name, guarantee or claim that is not written here):\n- ${points.join("\n- ")}\n`
    : "";

  return `${args.biContext ?? ""}${factsToPromptBlock(args.facts)}Write a short, PERSONALIZED cold email from ${sender} ("the sender") to ${recipient}.
Our offer: ${offer}
${tone}${voice}${pointsBlock}A booking link is added automatically AFTER your text — do NOT type any URL yourself.
${avoid}
${args.sequenceSuffix ?? ""}
${args.openerDirective ?? ""}

STRUCTURE — this order, no exceptions:
1. First sentence: THE PAIN. One plain statement about the work this kind of business does, not about us, and not a question. Make it true for their category (use the category from LEAD FACTS), e.g. "Cold email is the job that never gets easier at a search firm: every message typed by hand, every follow-up remembered by whoever has time."
2. Second sentence: ONE specific thing about this business that only applies to them — a specialism, a service they publish, the neighbourhood they work from, a review. Use LEAD FACTS only when it adds information.
3. Then one sentence on what we do, using at most two of the owner's points.
4. One clear call to action.
If the only facts you have are the business name, its industry and its city, skip sentence 2 — go straight from the pain to what we do. Restating their own name, industry or city back at them is filler and is banned: "X is a staffing agency in Denver", "the firm I'm reaching out to", "X is based in Chicago".

NEVER open with a question ("Are you still...?", "Do you...?", "Imagine...", "What if..."), never stack two questions, and never start with "I", "we", "our", the product name, "quick one", or a comment about the email itself.
NEVER say or imply that we find businesses, find leads, find prospects or customers, scrape or crawl the web, use Google Maps, or sell a database of contacts. The owner brings the list; we write the email and run the follow-ups. Discovery language is a factual claim about the product and is forbidden.
Do not name the product before the second paragraph.
If LEAD FACTS is empty, open with the pain sentence and keep the rest general — never a feature list about us.

${COLD_EMAIL_FEWSHOTS}

Rules for subject:
- Under 50 characters. CLEAR and concrete about the outcome we deliver — a busy person should know what we do from the subject alone.
- No riddles, no curiosity-only hooks like "what if...", no vague teasers.
- No spam words, no ALL CAPS words, no emojis, no "Re:"/"Fwd:" prefixes.
- Never form a possessive by adding "s" to a company name ("SumBridges", "Ambiarchs"). Write it correctly with an apostrophe ("SumBridge's") or leave the company name out of the subject.

Rules for body:
- 60-120 words max. Short paragraphs (1-3 sentences each).
- The greeting names the recipient as given above: the business, or the person's first name. Never greet an industry phrase, a job title, or a name you were not given.
- The opening sentence is the pain, never us: no product name, no "I", no "we", no question.
- Use ONLY the facts in the LEAD FACTS block above. NEVER invent a detail — not their city, not their industry, not a rating, not a problem they are known to have, not a company size or revenue, not an award or news item, not a personal life event. If a fact is not listed there, you do not know it — so do not write it.
- When no LEAD FACTS block is present, personalise using ONLY the person's name, company and job title as given, and nothing more. A vague but honest email beats a specific but invented one, always.
- NEVER claim to have researched, visited, reviewed or noticed anything about them, and never assert what they currently have, use, lack or are missing ("I noticed you don't have X").
- Never restate the lead's own name, industry or city as if it were a discovery. "X is a staffing agency in Denver" and "the firm I'm reaching out to" are filler — write the pitch instead, or nothing.
- The second paragraph is one plain sentence on what we do, using at most two owner points — no feature list, no discovery language.
- Sell plainly in this first message and end with one clear call-to-action pointing to the auto-added booking link, or a one-word reply ("yes") opening.
- Sign off with the sender's ACTUAL name, never a placeholder.
- Never use these words: free, guarantee, act now, limited time, risk-free, urgent, buy now, cheap, loan, click here, 100%, make money, congratulations, dear friend, instant.

Return ONLY a JSON object with this exact format:
{"subject":"...","body":"line1\\nline2\\nline3","claims":[{"sentence":"exact sentence from body","fact_ids":["f1"]}]}
The body must use \\n between paragraphs.
Every sentence that states a number, a name, a place, a rating, or anything about this specific business must cite at least one fact id from VERIFIED FACTS. If no fact supports a sentence, do not write the sentence. A shorter true email beats a richer invented one.${lang}`;
}
