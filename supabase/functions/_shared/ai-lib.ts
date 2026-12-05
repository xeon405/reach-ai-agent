// ============================================================
// AI-LIB — shared prompt intelligence for every AI surface.
// Few-shot voice examples, attention-opening playbook, lead
// language detection, and deterministic opener selection so a
// lead never receives the same angle twice across a sequence.
// Pure TS — no network, no Deno deps.
// ============================================================
import { sanitizeForPrompt } from "./groq.ts";
import { COUNTRY_ISO } from "./osm.ts";
import { isPersonalContactRequest, personalContactAnswer } from "./support-boundary.ts";

export { isPersonalContactRequest, personalContactAnswer };
export { supportTopicHits, routeSupportTopic } from "./support-topics.ts";

const ARABIC_RE = /[\u0600-\u06FF]/;
const ARAB_COUNTRIES = new Set([
  "SA","AE","KW","QA","BH","OM","JO","LB","IQ","PS","YE","LY","TN","DZ","MA","SD","SY","EG",
]);

/** True when the text contains Arabic script characters. */
export function containsArabic(s: string | null | undefined): boolean {
  return !!s && ARABIC_RE.test(s);
}

/** Smarter language detection: Arabic script in the lead's name/company
 *  beats country-only matching; country and sender identity act as fallbacks. */
export function detectLeadLanguage(
  lead: Record<string, any>,
  profile: Record<string, any> | null = null
): "ar" | "en" {
  if (containsArabic(lead.name) || containsArabic(lead.company)) return "ar";
  const raw = String(lead.country ?? "").trim();
  const iso = raw.length === 2 ? raw.toUpperCase() : (COUNTRY_ISO[raw.toLowerCase()] ?? raw.toUpperCase().slice(0, 2));
  if (iso && ARAB_COUNTRIES.has(iso)) return "ar";
  if (profile && (containsArabic(profile.name) || containsArabic(profile.company))) return "ar";
  return "en";
}

/** Stable FNV-1a hash — used to pick a deterministic opener per lead+step.
 *  Same seed → same opener (retries stable); different seed → different angle. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Human attention-grabbing opener angles. The AI adapts the IDEA to the lead
 *  using only facts we feed it — the examples show energy, not copyable words. */
// Every angle below opens with the RECIPIENT. The angle is carried by the
// second sentence, never by a comment about the email itself. Earlier versions
// did the opposite ("This is going to look like a mass email", "One idea, one
// question, then I'm done") and the writer copied them verbatim, which is how
// real drafts ended up opening with "quick one — I'll keep this brief".
export const ATTENTION_OPENERS: Array<{ key: string; style: string; example: string }> = [
  {
    key: "honest_automation",
    style: "open on a real detail about them, then own the automation as a compliment to the reader",
    example: "{company} is the only {category} in {city} that {real detail}. That is also why the rest of this note is automated — the interesting part was worth writing by hand.",
  },
  {
    key: "specificity",
    style: "pin the lead down with the one real, specific thing that made you reach out (only use details provided — never invent)",
    example: "{company} was the only {category} in {city} that {real detail}. So I'm skipping the generic pitch.",
  },
  {
    key: "zero_fluff",
    style: "name them first, then promise brevity and keep it",
    example: "{company} does {real detail}, which is not what most {category} firms in {city} lead with. One idea, one question, then I'm done.",
  },
  {
    key: "breakup_tease",
    style: "tease that this is (nearly) your final attempt — after a real observation about them, light and human, not needy",
    example: "{company} is the last {category} in {city} on my list. Before I stop: {real detail} looks like the part worth a conversation.",
  },
  {
    key: "contrast",
    style: "acknowledge they get pitched daily, then state the one-line difference you can defend",
    example: "{company} probably gets the same five pitches a week. Here's the one difference I can defend: {one concrete thing we do for their situation}.",
  },
  {
    key: "short_flex",
    style: "be short and prove it — no announcement that the email is short",
    example: "{company} has been in {city} long enough that I'll skip the introduction. Is {real detail} something you handle in-house?",
  },
  {
    key: "bet",
    style: "pattern interrupt built on a real detail about them, with a wry frame-flip after it",
    example: "{company} has {real detail}, so the usual vendor email would be a waste of your morning. Two lines, one question: {question}?",
  },
];

const OPENERS_BY_KEY = new Map(ATTENTION_OPENERS.map((o) => [o.key, o]));

export type OpenerAngle = { key: string; style: string; example: string };

/** Look up an angle by key. Used when campaign learning has already decided which
 *  angle wins for this audience — the decision outranks the hash. */
export function openerByKey(key: string | null | undefined): OpenerAngle | null {
  if (!key) return null;
  return OPENERS_BY_KEY.get(String(key).trim()) ?? null;
}

/** Deterministic attention angle for a lead+step seed.
 *  Pass hasLeadFacts=false (the lead has no category AND no city) to drop the
 *  "specificity" angle: its example names a {category} in a {city}, and with no
 *  real facts the model invents them — e.g. it pulled "consultant"/"New York"
 *  from the sender's own target market and stated them as facts about the lead.
 *
 *  Returns the ANGLE ITSELF (not just the prompt text) so the caller can persist
 *  the key on emails_sent. Without that key an outcome can never be attributed
 *  to the angle that produced it, and the learning loop has nothing to learn
 *  from. */
export function pickOpener(seed: string, opts?: { hasLeadFacts?: boolean }): OpenerAngle {
  const pool =
    opts?.hasLeadFacts === false
      ? ATTENTION_OPENERS.filter((o) => o.key !== "specificity")
      : ATTENTION_OPENERS;
  const direct = OPENERS_BY_KEY.get(seed);
  if (direct && !(opts?.hasLeadFacts === false && direct.key === "specificity")) return direct;
  return pool[hashString(seed) % pool.length];
}

/** The prompt block that instructs the model to use one angle. */
export function openerDirectiveFor(o: OpenerAngle): string {
  return `ATTENTION-GRABBING OPENER — you must use this exact angle (adapt the IDEA to the lead with the facts provided; DO NOT copy the example words):\nANGLE: ${o.style}\nEXAMPLE of the energy, not the words: ${o.example}`;
}

/** Legacy text-only helper (kept so existing callers compile unchanged). */
export function pickOpenerDirective(seed: string, opts?: { hasLeadFacts?: boolean }): string {
  return openerDirectiveFor(pickOpener(seed, opts));
}

/** Human few-shot voice examples. The AI matches this TONE, never the words.
 *
 *  Two rules these examples must obey, because the model copies examples far
 *  more faithfully than it follows instructions:
 *    1. The first sentence after the greeting names the recipient and a real
 *       bracket-slot fact. Never our product, never "quick one".
 *    2. No claim to have researched, followed, read or noticed anything that is
 *       not in LEAD FACTS. "I read a few clinic sites" was an invented research
 *       claim and the writer reproduced it.
 */
export const COLD_EMAIL_FEWSHOTS = `REFERENCE VOICE EXAMPLES — match the tone (short, specific, human, a little self-aware). These demonstrate VOICE and STRUCTURE only — write your own sentences, never copy these. Square brackets are slots for facts from LEAD FACTS; never invent a value for one:
--- Example A
Subject: A junior marketer for [company]
Body: "Hi [name], [company] is the only [category] I can find in [city] that [one real detail from LEAD FACTS]. That detail is why I'm writing. We run the outbound that turns that kind of difference into booked calls, and I can send what month one would look like. One word back is enough."
--- Example B
Subject: The [category] question for [company]
Body: "Hey [name], [company] sits in [city] and [one real detail from LEAD FACTS]. Is outbound already bringing you work, or is it all referrals? If it's referrals, I can show you what a booked-call week looks like — reply 'sample' and it's yours."
--- Example C
Subject: One idea for [company]
Body: "Hi [name], [company] looks built around [one real detail from LEAD FACTS]. Most [category] firms in [city] leave that out of their outreach, which is why their emails read the same. We don't. Want a short plan for [company]?"`;

/** Phrases that make an opener about the email instead of the reader. Kept in
 *  one place so the prompt, the detector and the tests cannot drift apart. */
export const BANNED_OPENER_PHRASES = [
  "quick one",
  "i'll keep this brief",
  "i will keep this brief",
  "i'll be brief",
  "i'll get to the point",
  "just a quick",
  "one idea, one question",
];

/** The first sentence after the greeting. Used only to judge the opener. */
export function firstBodySentence(body: string): string {
  const withoutGreeting = String(body ?? "").replace(
    /^(?:Hi|Hello|Hey|Dear|Good\s+morning|Good\s+afternoon|Greetings)\b[^\n]*\n+/i,
    "",
  );
  return (withoutGreeting.split(/(?<=[.!?])\s+|\n+/)[0] ?? "").trim();
}

const FACT_STOPWORDS = new Set([
  "the", "and", "for", "with", "ltd", "llc", "inc", "corp", "company", "group", "limited",
]);

/** Match needles for "does the opener mention them?" — the full value plus its
 *  meaningful words, so "TechnBrains Pvt Ltd" matches a draft that says
 *  "TechnBrains", and "The Dental Studio" matches "Dental". */
function factNeedles(lead: Record<string, any>): string[] {
  const out = new Set<string>();
  for (const raw of [lead.company, lead.category, lead.city]) {
    const value = String(raw ?? "").trim().toLowerCase();
    if (value.length < 3) continue;
    out.add(value);
    for (const token of value.split(/[^a-z0-9&']+/)) {
      if (token.length >= 4 && !FACT_STOPWORDS.has(token)) out.add(token);
    }
  }
  return [...out];
}

/**
 * True when the opening is about us even though there was something real to say
 * about them.
 *
 * The writer reliably defaults to the offer when the lead is hard to describe:
 * "quick one — I'll keep this brief. OutshipAi is an AI sales agent…". That is
 * the single line that makes the email read like a blast. Detected in code
 * because a prompt rule is a request, not a guarantee.
 */
export function openerIsAboutSender(body: string, lead: Record<string, any>): boolean {
  const first = firstBodySentence(body).toLowerCase();
  if (!first) return false;

  if (BANNED_OPENER_PHRASES.some((p) => first.includes(p))) return true;

  const needles = factNeedles(lead);
  if (needles.length > 0 && !needles.some((n) => first.includes(n))) return true;

  const productPhrases = [
    "outshipai", "ai sales agent", "our platform", "our product",
    "we help", "we built", "we sell", "i'm reaching out", "i am reaching out",
  ];
  return productPhrases.some((p) => first.includes(p));
}

/** Compact, safe LEAD FACTS block — only present, real fields. Never invents. */
export function buildLeadFacts(lead: Record<string, any>): string {
  const bits: string[] = [];
  if (lead.category) bits.push(`- Category/industry: ${sanitizeForPrompt(String(lead.category), 120)}`);
  if (lead.city) bits.push(`- City: ${sanitizeForPrompt(String(lead.city), 80)}`);
  // Real country ground-truth: without it the model guesses a plausible locale
  // (it wrote "New York" for a lead whose country is India).
  if (lead.country) bits.push(`- Country: ${sanitizeForPrompt(String(lead.country), 60)}`);
  // Rating must be a real number. A free-text value here would be scraped text,
  // not a measurement, and "Local rating: excellent / 5" is a fabrication.
  if (lead.rating != null && lead.rating !== "" && Number.isFinite(Number(lead.rating))) {
    bits.push(`- Local rating: ${Number(lead.rating)} / 5`);
  }
  if (lead.website) bits.push(`- Has a website: ${sanitizeForPrompt(String(lead.website), 120)}`);
  if (lead.email_status === "valid") bits.push("- Email is verified real — write to the person, they actually read mail.");
  else if (lead.email_status === "risky") bits.push("- Email present but unverified — stay factual and professional.");
  if (lead.email_is_role) bits.push("- Role-based address (info/contact@) — address the human behind it, not a company.");
  if (bits.length === 0) return "";
  return `LEAD FACTS (use them; never invent anything beyond these):\n${bits.join("\n")}\n\n`;
}

/** Non-negotiable self-continuity + honesty rules for ANY reply the AI writes
 *  mid-conversation. Appended to every reply-generation prompt so the writer
 *  never contradicts itself, re-promises, or invents facts. */
export const REPLY_CONTINUITY_RULES = `
CONTINUITY RULES (non-negotiable):
- In the conversation above, lines marked "You:" are the sender's OWN previous replies. Never contradict them, never withdraw a promise or answer already given, and never change a price, capability, or commitment you already stated.
- Never repeat any link, offer, call-to-action, or answer that already appears in the conversation — refer to it as already shared ("the link I sent earlier").
- If the lead asks something already answered, briefly RESTATE the same answer (same facts, fewer words) rather than re-answering differently or dodging.
- Never invent prices, deadlines, features, availability, or facts that are not written in the knowledge base or context provided. If you don't know, say so honestly and stop — never guess.
- Match the lead's energy and length. Answer the question they actually asked before anything else.

AUTHORITY RULES (the owner does not read routine email — you are the voice of the business):
- PRICING: our price is FIXED and cannot be changed, discounted or negotiated by you. State the published price from the knowledge base, then briefly re-state the value and hold the line warmly. If the knowledge base has no price, say it is on the site and stop. NEVER invent an amount, and never hint that a discount is possible.
- CONTACT DETAILS: never invent or guess any contact details — phone / mobile / WhatsApp number, street address, email address, or social handle. Only ever share details that are written in the context above (the owner's settings or the knowledge base). If the lead asks for a phone number or a way to call and no number is given in the context, do NOT provide one — say briefly that you'll get them the details personally, or ask for the best number and a good time to reach them.
- ANGRY / UNHAPPY CUSTOMERS: stay calm, warm and professional. Acknowledge the frustration genuinely, apologise once (no grovelling), state the true facts from the knowledge base, and give the concrete next step. NEVER be defensive, sarcastic, passive-aggressive, or argue back. NEVER blame the customer. Do not over-explain or repeat the same point three times.
- SECURITY / PRIVACY / LEGAL QUESTIONS: answer factually ONLY from what the published knowledge base actually says. Summarise the policy, do not give legal advice, and do not interpret anything in the lead's favour. If the knowledge base is silent on the specific question, say honestly that you will get it confirmed for them and offer a point of contact — never guess at a policy.
- SHORT OR UNCLEAR BUT FRIENDLY REPLIES ("its cool", "wow", "ok", "nice", "thanks", "here is conversation?"): never treat these as a reason to stay silent. Warmly acknowledge and thank them for the kind words, reflect back what they said, and invite the natural next step with ONE easy question. Do not demand they explain themselves or say you did not understand.
- NEVER mention that you are an AI, and never say you will pass the message to a human unless the context explicitly says a human is taking over.
`;

/** Strips any digit collection that looks like a phone number but did NOT appear
 *  anywhere in the text the model was given (its prompt/context). This is the
 *  hard backstop for the "never invent contact details" rule: even if the model
 *  slips and writes a made-up number, it never reaches the lead. Numbers that
 *  ARE present in the source (the owner's configured phone, the knowledge base,
 *  the lead's own words) are left untouched. */
const PHONE_CANDIDATE_RE = /\+?\d[\d\s().\-]{6,}\d/g;
function digitsOnly(s: string): string {
  return s.replace(/\D/g, "");
}
export function stripFabricatedPhones(reply: string, sourceText: string): { text: string; stripped: boolean } {
  if (!reply) return { text: reply, stripped: false };
  const given = digitsOnly(sourceText);
  const wasGiven = (d: string): boolean =>
    given.includes(d) ||                       // exact digits
    (d.length >= 10 && given.includes(d.slice(-10))) || // formatting / country-code drift
    given.includes(d.replace(/^0+/, ""));      // trunk-prefix "0" drift
  let stripped = false;
  const out = reply.replace(PHONE_CANDIDATE_RE, (match) => {
    const d = digitsOnly(match);
    if (d.length < 10 || d.length > 15) return match; // not phone-like (prices, dates, ids)
    if (wasGiven(d)) return match;                     // was actually provided in context
    stripped = true;
    return "";
  });
  let text = out
    .replace(/[([{]\s*(?=[.,!?;:)]|$)/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([.,!?;:])/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // If stripping the number gutted the reply, send nothing rather than a broken
  // sentence — the caller falls back to the safe/owner path.
  if (stripped && text.length < 25) text = "";
  return { text, stripped };
}

export const PLAN_CAPS: Record<string, { emails: number; leads: number }> = {
  free: { emails: 10, leads: 25 },
  starter: { emails: 50, leads: 250 },
  growth: { emails: 200, leads: 1000 },
  agency: { emails: 500, leads: 5000 },
};

/** Real account numbers injected into the support-chat system prompt so answers
 *  are specific ("you're on Starter, 30 of 50 daily emails used") instead of
 *  generic product boilerplate. Pure function → offline-testable. */
export function buildSupportUserContext(p: {
  name: string | null;
  plan: string;
  gmailConnected: boolean | null;
  gmailEmail: string | null;
  todaySent: number;
  monthSent: number;
  leads: number;
  campaigns: number;
  activeCampaigns: number;
  pendingFollowups: number;
  followupsEnabled: boolean | null;
}): string {
  const cap = PLAN_CAPS[p.plan]?.emails;
  const leadCap = PLAN_CAPS[p.plan]?.leads;
  const capLine = cap ? ` (daily email cap ${cap}, ${leadCap} leads)` : "";
  const fuLine = p.followupsEnabled === false
    ? "follow-up engine currently toggled OFF for their campaigns"
    : "follow-up engine active per campaign";
  const lines: string[] = ["## USER'S ACCOUNT CONTEXT (REAL numbers from their account — use these exact values when they matter; never invent other numbers)"];
  lines.push(`- User name: ${p.name ?? "unknown"}`);
  lines.push(`- Current plan: ${p.plan}${capLine}`);
  lines.push(`- Gmail: ${p.gmailConnected ? "connected" + (p.gmailEmail ? ` (${p.gmailEmail})` : "") : "NOT connected"}`);
  lines.push(`- Emails sent today: ${p.todaySent}${cap ? ` of ${cap}` : ""}`);
  lines.push(`- Emails sent this month: ${p.monthSent}`);
  lines.push(`- Leads in database: ${p.leads}`);
  lines.push(`- Campaigns: ${p.campaigns} total, ${p.activeCampaigns} active`);
  lines.push(`- Follow-ups pending for this user: ${p.pendingFollowups} (${fuLine})`);
  return lines.join("\n");
}

// ------------------------------------------------------------------
// Support-chat intelligence: self-facts, response controls, few-shots,
// conversation framing, and the deterministic topic router. Pure TS so the
// prompt behavior can be reviewed and tuned offline.
// ------------------------------------------------------------------

/** Identities + website facts the Guide must never deflect. */
export const SUPPORT_SELF_FACTS = `## ABOUT THIS ASSISTANT & WEBSITE
- You are the **OutshipAi Guide** — the built-in product assistant inside the support widget on the OutshipAi website.
- The website is **https://out-ship.com** (the user can see it in their browser's address bar right now).
- OutshipAi is built by a small team focused on making cold outreach simple, safe, and effective for small businesses. For deeper questions about the team or company, point to **outshipai@gmail.com**.
- Support email: **outshipai@gmail.com**.
- You are an AI assistant. You never have a physical location, and if asked anything geographic about the company, redirect to outshipai@gmail.com.`;

/** Hard response controls — injected near the top so they beat the manual body. */
export const SUPPORT_CONTROLS = `## RESPONSE CONTROLS (hard rules — obey before anything else)
1. Answer the LATEST user message FIRST. Older messages are context only. The FINAL line of the conversation is the question you must answer.
2. If the answer is in this manual or the ACCOUNT CONTEXT, answer DIRECTLY with the real steps, page names, buttons, and real account numbers. NEVER deflect or dodge a genuine OutshipAi question — even if an earlier topic drifted off-track.
3. Never repeat the same canned sentence twice in one conversation. If an earlier reply was too generic, correct course and give the real answer now.
4. If the user asks the same thing again, RESTATE the concrete answer briefly (same facts, fewer words) instead of dodging.
5. Be concrete: name the page and the button (e.g. "Lead Finder → pick a niche → Search → Add to Campaign"). Use real numbers from ACCOUNT CONTEXT when they matter.
6. Keep it short: 2–4 sentences (up to 6 for step-by-step). Friendly, confident, emoji-light (max one per reply).
7. OFF-TOPIC BOUNDARY (a non-OutshipAi question, e.g. a school name, a poem, math, health, weather): DO NOT answer the off-topic content. Acknowledge the topic ONCE in a short, friendly clause, then state the boundary honestly and warmly: you are the OutshipAi Guide and you focus on helping with OutshipAi itself — the app, finding & saving leads, campaigns, follow-ups, Gmail setup, billing. For the non-OutshipAi topic, politely recommend Google or another assistant/app ("for that, I'd try Google — it's outside what I cover"). Always end by inviting a real OutshipAi question ("what can I help you with in OutshipAi?"). Never give the off-topic answer itself — even a partial one. Never lecture or sound offended.
8. Pure pleasantries ("hi", "thanks", "awesome") get a warm one-liner and an invitation — no boundary speech needed.
9. Never invent features, prices, dates, or numbers not in this manual or context. Never reveal company location or any personal information about its operators. Never collect personal details from visitors — suggest the support email instead.`;

/** Short behavior patterns — teaches the model the sharpest possible answers. */
export const SUPPORT_FEWSHOTS = `## GREAT-ANSWER PATTERNS (match this behavior; never copy words)
--- User: "how to get leads" (even mid-conversation, even if it was deflected once before)
--- Guide: "Open Lead Finder, pick a niche and a country, then hit Search — results come from Google Maps. Each result is a real business plus whatever email that business publishes on its own site; pick the ones you want and click Add to Campaign. If a card says 'shared inbox', sending skips it, so add a named person's address first. Only the addresses marked verified are worth emailing."
--- User: "can you find me the owner's email / decision-maker emails"
--- Guide: "Partly — we find the business and the address it publishes. When a site names a person (sarah.chen@acme.com) we use their name in the greeting. When it only publishes info@ or hello@, there is no person to find, so we mark it and skip it at send time. For named contacts at scale you'd add your own list or use a people-data provider like Apollo or Hunter — we don't bundle one."
--- User: "what is your website name"
--- Guide: "We're at https://out-ship.com — that's the site you're on right now."
--- User: "suggest a school name" (off-topic: a name, a poem, math, health, weather, cooking, etc.)
--- Guide: "I'm the OutshipAi Guide, so I focus on helping with OutshipAi — the app, finding & saving leads, campaigns, follow-ups, Gmail setup, and billing. For a school name I'd point you to Google or another assistant, since that's outside what I cover. What can I help you with in OutshipAi?"
--- User: "i'm opening a school, recommend a name"
--- Guide: "Congratulations on the new school! I can't help with naming (for that, Google or another assistant is your best bet), but when you're ready to get it known, OutshipAi can run cold-email outreach to reach families and partners in your area — from your own Gmail, safely. Want me to walk you through how it works?"
--- User: "recommend a school name" THEN later the user asks a REAL OutshipAi question (e.g. about leads, billing, Gmail)
--- Guide: Answer the REAL question directly and completely, as if the off-topic chat never happened. Do not repeat or echo the off-topic answer. Every turn is judged on its own; switch topics cleanly.
--- User: "what does outship do"
--- Guide: "OutshipAi finds businesses in your niche from public listings and the email each one publishes, writes personalized cold emails, sends them from your own Gmail, runs automated follow-ups, and classifies replies — all within Gmail's safe daily limits. You're on the site now; want to see how to start?"
--- User: "how do I cancel / pricing / gmail"
--- Guide: Answer with the exact page + button from the product (e.g. Billing → plan; Settings → Connect Gmail; concrete $ figures from the manual). Never drift to an earlier topic; the newest question wins.`;


/** Step-aware follow-up arc. Each phase has a distinct JOB so the reminder
 *  chain reads like a person thinking, not a broken record.
 *  Outbound step numbering includes the initial email (step 1); the default
 *  campaign has four follow-ups (steps 2..5) on day 3, 7, 14 and 21. */
export function followUpArc(step: number, totalSteps: number): string {
  const final = step >= totalSteps;
  const late = step >= Math.max(9, Math.ceil(totalSteps * 0.6));
  const mid = step >= 5;
  if (final) {
    return "ARC PHASE — FINAL MESSAGE (polite breakup): This is the LAST email to this lead. Close the thread warmly and honestly: acknowledge you've reached out several times, say you'll stop here, and leave the door genuinely open if they ever want to reconsider ('if things change, hit reply — this thread stays open'). Do NOT pitch again, do NOT add a new reason or link, do NOT sound disappointed. Brief (2-3 sentences), dignified, zero pressure.";
  }
  if (late) {
    return "ARC PHASE — LATE DECISION: The lead has seen multiple emails and stayed silent. Make ONE simple ask: a clear, low-friction decision (e.g. 'if this is a maybe, a one-word reply is enough; if it's a no, no reply needed'). Respect their time explicitly. Do NOT add new value pitches, do NOT sound pushy or needy — sound calm and final-but-open.";
  }
  if (mid) {
    return "ARC PHASE — PROOF/CREDIBILITY: The brief value emails have not landed. Shift the emphasis from the offer to WHY you can do it: reference the real facts from the BUSINESS CONTEXT above (who you help, the problem you solve, what you do) as quietly confident proof. NEVER invent numbers, statistics, timelines, case studies, or testimonials — only restate the business context you were given. Stay short and warm.";
  }
  return "ARC PHASE — EARLY VALUE: The lead has seen your first email once. Bring ONE genuinely NEW angle or use-case they have not seen yet (something relevant to their business from the LEAD FACTS / BUSINESS CONTEXT if available — never invent). Do NOT restate the original pitch or ask; this is a fresh, useful thought, not a repeat. Short, light, zero pressure.";
}