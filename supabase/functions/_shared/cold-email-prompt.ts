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

  return `${args.biContext ?? ""}${factsToPromptBlock(args.facts)}Write a short, PERSONALIZED cold email from ${sender} ("the sender") to ${recipient}.
Our offer: ${offer}
${tone}${voice}A booking link is added automatically AFTER your text — do NOT type any URL yourself.
${avoid}
${args.sequenceSuffix ?? ""}
${args.openerDirective ?? ""}

HARD RULE — THE FIRST SENTENCE IS ABOUT THE RECIPIENT:
- The sentence immediately after the greeting must name their business (or, when there is no company, their category and city) and one real fact from LEAD FACTS.
- Never open with the product name ("OutshipAi"), "I", "we", "our", "quick one", "I'll keep this brief", or any comment about the email itself.
- Do not say what we sell until at least the second paragraph.
- If LEAD FACTS is empty, open with one honest sentence about the kind of business you help — never a feature list about us.

${COLD_EMAIL_FEWSHOTS}

Rules for subject:
- Under 50 characters. CLEAR and concrete about the outcome we deliver — a busy person should know what we do from the subject alone.
- No riddles, no curiosity-only hooks like "what if...", no vague teasers.
- No spam words, no ALL CAPS words, no emojis, no "Re:"/"Fwd:" prefixes.

Rules for body:
- 60-120 words max. Short paragraphs (1-3 sentences each).
- The greeting names the recipient as given above: the business, or the person's first name. Never greet an industry phrase, a job title, or a name you were not given.
- Use the ATTENTION angle, but the HARD RULE wins: the opening sentence must be about them, never about us.
- Use ONLY the facts in the LEAD FACTS block above. NEVER invent a detail — not their city, not their industry, not a rating, not a problem they are known to have, not a company size or revenue, not an award or news item, not a personal life event. If a fact is not listed there, you do not know it — so do not write it.
- When no LEAD FACTS block is present, personalise using ONLY the person's name, company and job title as given, and nothing more. A vague but honest email beats a specific but invented one, always.
- NEVER claim to have researched, visited, reviewed or noticed anything about them, and never assert what they currently have, use, lack or are missing ("I noticed you don't have X").
- Never announce their own name as a discovery ("you are the person behind the name X"). Naming the business on its own is not a fact about them — pair it with a real detail from LEAD FACTS.
- Explain our offer in one clear sentence tied to THEIR pain.
- Sell plainly in this first message and end with one clear call-to-action pointing to the auto-added booking link, or a one-word reply ("yes") opening.
- Sign off with the sender's ACTUAL name, never a placeholder.
- Never use these words: free, guarantee, act now, limited time, risk-free, urgent, buy now, cheap, loan, click here, 100%, make money, congratulations, dear friend, instant.

Return ONLY a JSON object with this exact format:
{"subject":"...","body":"line1\\nline2\\nline3","claims":[{"sentence":"exact sentence from body","fact_ids":["f1"]}]}
The body must use \\n between paragraphs.
Every sentence that states a number, a name, a place, a rating, or anything about this specific business must cite at least one fact id from VERIFIED FACTS. If no fact supports a sentence, do not write the sentence. A shorter true email beats a richer invented one.${lang}`;
}
