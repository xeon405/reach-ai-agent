// ============================================================================
// SUPPORT TOPIC ROUTER — pure, deterministic, zero model calls.
//
// It answers "which parts of the product manual does this message touch?", not
// "what does the user mean?". That distinction is the safety property: a
// multi-topic message returns every topic so no half of the question is dropped,
// and anything unrecognised returns UNKNOWN so the caller uses the full manual
// and the model instead of a thin guess. Explicit off-topic asks return
// OFF_TOPIC and get the boundary directive.
//
// Pure TS: no imports beyond the pure capability boundary, no Deno globals, no
// network. The Node suite runs this exact file.
// ============================================================================
import { isPersonalContactRequest } from "./support-boundary.ts";

/** Deterministic topic router (zero extra LLM cost). Classifies the newest
 *  user message and forces an ON-TOPIC directive so a real product question
 *  is never deflected. Order matters: the most specific/top-scoped checks run
 *  first (personal-data boundary, gmail before email, identity before all).
 *
 *  Returns EVERY topic the message touches, not just the first. A message like
 *  "my campaign is not sending" is a campaign question AND a sending question;
 *  answering only one half is a wrong answer even when each half is correct. */
export function supportTopicHits(text: string): string[] {
  const raw = String(text ?? "").trim().toLowerCase();
  const t = ` ${raw} `;
  // The capability boundary runs before every keyword rule. A message that
  // asks for private people's contact data must never be re-read as a
  // sending question just because it contains the word "emails".
  if (isPersonalContactRequest(raw)) return ["PERSONAL_DATA"];
  // Product keyword table (order = specificity: gmail before email, etc.).
  // These run FIRST so a greeting that also asks a product thing is a product ask.
  const table: Array<[RegExp, string]> = [
    [/(leads?|find (a |more |new )?leads?|get (a |more |new )?leads?|search (for |leads?|business)|save (a )?leads?|verif\w*)/i, "LEAD_FINDING"],
    [/(gmail|oauth|connect|disconnect|google account)/i, "GMAIL"],
    [/(campaigns?|launch|create (a )?campaign|ai write|autopilot)/i, "CAMPAIGNS"],
    [/(replies?|replied|respond\w*|response\w*|interested|booking|classif\w*)/i, "REPLIES"],
    [/follow[- ]?ups?|followups?|reminder\w*|sequence/i, "FOLLOWUPS"],
    [/(price\w*|pricing|plans?|upgrade|downgrade|billing|cancel\w*|refund\w*|subscription\w*|pay\w*|cost\w*|charge\w*|fees?|how much (is|does|do|would|for)|per month|one[- ]time|سعر|أسعار|تكلفة|خطة|خطط|ترقية|فاتورة|دفع|اشتراك|استرداد)/i, "BILLING"],
    [/(emails?|send(ing|s|t)?|spam|deliver\w*)/i, "EMAILS"],
    [/(\bstart(ed|ing)?\b|\bbegin(ner|ning)?\b|getting started|first (time|step)|how do i use|\btour\b)/i, "GETTING_STARTED"],
    [/(delete (my |the )?account|account\w*|data\w*|privacy|reset|password\w*|security)/i, "DATA_PRIVACY"],
  ];
  const hits: string[] = [];
  for (const [re, topic] of table) {
    if (re.test(t) && !hits.includes(topic)) hits.push(topic);
  }
  if (hits.length) return hits;
  // OVERVIEW ("what does outship do") must beat the bare "out-?ship" identity hit.
  const overviewRe = /(what (is|does) out.?ship|what (is|does) (this|the) (app|tool|product|platform|site|software)|what do (you|you all|guys) do|about out.?ship|overview|features)/i;
  if (overviewRe.test(t)) return ["OVERVIEW"];
  // SOCIAL only when the WHOLE message is pleasantry (no hidden ask): "hi", "ok",
  // "awesome", "nice". Multi-word check avoids hijacking "hi i'm opening a school".
  const pleasantries = new Set(["hi","hello","hey","yo","hi","there","good","morning","afternoon","evening","thanks","thank","you","thx","great","awesome","nice","cool","ok","okay","amazing","very","sounds","perfect","love","it","wow","lol","haha","yes","no","oh"]);
  const words = raw.split(/[^a-z]+/).filter(Boolean);
  if (words.length > 0 && words.length <= 6 && words.every((w) => pleasantries.has(w))) {
    return ["SOCIAL"];
  }
  const welcomeRe = /(why (am|is) i (here|on this|on the site)|why i am (here|on this|on the site)|what (is|was) this (site|place)|where am i|(am|is) this out.?ship)/i;
  if (welcomeRe.test(t)) return ["WELCOME"];
  const websiteRe = /(website|your site|domain|the site|url|site name|out-?ship)/i;
  const identityRe = /(who (are you|built|created|made)|what are you|are you (an? )?(ai|human|real|a bot|a person)|your name|company (based|located|address)|where (is|are) (you|this|the company)|location|country)/i;
  if (websiteRe.test(t) || identityRe.test(t)) return ["IDENTITY"];
  // Explicitly off-topic asks get the boundary directive. Everything else
  // unrecognised is UNKNOWN — neutral, full manual, and the model decides
  // whether it is a product question. Treating every unknown as off-topic
  // made real questions ("how much time does it take?") look like refusals.
  const offTopicRe = /(school name|name for (a|my) school|poem|homework|essay|\bmath\b|weather|recipe|\bcook(ing)?\b|health|medical|doctor|symptom|diagnos\w*|legal advice|lawyer|lawsuit|translate|translation|\bjoke\b|\bstory\b|write (me )?(a )?(poem|essay|story)|recommend (a |my )?(name|school|restaurant|movie|book)|what should i (eat|cook|watch))/i;
  if (offTopicRe.test(t)) return ["OFF_TOPIC"];
  return ["UNKNOWN"];
}

export function routeSupportTopic(text: string): string {
  return supportTopicDirective(supportTopicHits(text)[0] ?? "UNKNOWN");
}

/**
 * Every billing answer must carry two facts: paid plans are monthly
 * subscriptions that can be canceled anytime, and checkout is open. The model
 * usually includes them but has dropped one on live pricing questions. This
 * appends only the missing fact — it never rewrites the model's prose, and
 * nothing is cached.
 *
 * This used to require the opposite ("payment is one-time") while checkout
 * was one-time, then enforced "checkout is closed" during verification. Now
 * billing is a monthly PayPal subscription and checkout has been open since
 * PayPal went live, so the guard enforces the truth: a prospective buyer being
 * told they cannot pay — or that plans auto-renew forever with no way to
 * cancel — is the most expensive mistake on the site.
 */
export function ensureBillingFacts(reply: string, topics: readonly string[], arabic: boolean): string {
  if (!topics.includes("BILLING")) return reply;
  const hasMonthly = arabic
    ? /شهري|شهرية|اشتراك شهري|كل شهر|إلغاء/.test(reply)
    : /monthly|per month|\/month|subscription|recurring/i.test(reply);
  const hasOpen = (arabic
    ? /مفتوح|متاح|يمكنك الدفع|اشتر/
    : /checkout is (open|live)|you can (pay|buy|upgrade) (now|from)|buy buttons? (are|is) (visible|shown)|pay \$?\d|card or paypal/i
  ).test(reply);
  const missing: string[] = [];
  if (!hasMonthly) {
    missing.push(arabic
      ? "الخطط المدفوعة اشتراكات شهرية بالدولار — يمكنك الإلغاء في أي وقت من صفحة الفواتير."
      : "Paid plans are monthly subscriptions in USD — cancel anytime from Billing.");
  }
  if (!hasOpen) {
    missing.push(arabic
      ? "يمكنك الاشتراك الآن من صفحة الفواتير — بالبطاقة أو PayPal، وبدون حساب PayPal."
      : "You can subscribe now from Billing — card or PayPal, no PayPal account needed.");
  }
  if (missing.length === 0) return reply;
  return `${reply.replace(/\s+$/, "")}\n\n${missing.join(" ")}`;
}

function supportTopicDirective(topic: string): string {
  const map: Record<string, string> = {
    WELCOME: "## TOPIC: WELCOME & ORIENTATION — The user is asking why they are here / what this place is. Welcome them warmly and explain in 1-2 sentences: this is the OutshipAi website and you are the built-in Guide here to help with the app — how it works, finding & saving leads, campaigns, follow-ups, Gmail setup, billing. Invite them to ask anything about OutshipAi.",
    SOCIAL: "## TOPIC: SOCIAL PLEASANTRY — The user just greeted, thanked, or complimented. Reply briefly and warmly (1-2 sentences). If it is a compliment about the product/website, thank them sincerely. Then invite or continue a real OutshipAi topic. NO off-topic boundary speech needed — this is fine as-is.",
    OVERVIEW: "## TOPIC: PRODUCT OVERVIEW — The user asked what OutshipAi is/does. Answer DIRECTLY with the full product pitch from the manual: AI-powered cold-email agent that uses Lead Finder from Google Maps (the email each business publishes) or your own contacts, writes personalized cold emails, sends them from the user's OWN Gmail within safe daily limits, runs three follow-ups by default on day 3, day 7 and day 14, and classifies incoming replies. Website is https://out-ship.com. Be concrete and confident; do not ask what they meant. Do not claim it finds named decision-makers — the finder returns businesses, and keeps a person's name only when the website publishes one.",
    IDENTITY: "## TOPIC: WEBSITE & IDENTITY — The user asked about the website, the company, your identity, or who built this. This is ON-TOPIC: answer directly and confidently. The site is https://out-ship.com, you are the OutshipAi Guide, and OutshipAi is built by a small team focused on making cold outreach simple for small businesses — point to outshipai@gmail.com for anything deeper about the team or company. Give a real name/story only if genuinely known; otherwise keep it warm and honest. Never invent anything beyond that.",
    GMAIL: "## TOPIC: GMAIL SETUP — The user asked about connecting/disconnecting Gmail or OAuth. This is ON-TOPIC: answer DIRECTLY with the real steps (Settings → Connect Gmail via Google OAuth; tokens encrypted; revoke anytime from Google Account). If they mention an \"unverified app\" warning, explain it is Google's label for an app that has not completed Google's app-verification review yet — not a sign of account risk — and give the steps: Advanced → Go to OutshipAi (unsafe), then approve send email and read mailbox to find replies; never your password. Do not deflect.",
    LEAD_FINDING: "## TOPIC: LEAD FINDING — The user asked how to find/get/save leads. This is ON-TOPIC: answer DIRECTLY with the real steps (Contacts → Find Leads with AI → niche + country → Find Leads → select businesses → Add to Campaign; only email addresses marked verified). Be accurate about the limit: the finder returns businesses plus the address each business publishes on its own website. It is not a people database. Named addresses (sarah.chen@…) are used with the person's name; shared inboxes (info@, hello@, contact@, sales@) are marked and skipped at send time. If the user needs named decision-makers at scale, say plainly that this needs their own list, LinkedIn, or a people-data provider, which we do not bundle. Never deflect to generic advice.",
    PERSONAL_DATA: `## TOPIC: PERSONAL CONTACT DATA — THE USER IS ASKING FOR PRIVATE PEOPLE'S CONTACT DETAILS (parents, students, residents, patients, individuals, consumers). This is a HARD CAPABILITY BOUNDARY. Obey exactly:
1. Answer NO in the first sentence. Never bury the refusal.
2. State the real scope: OutshipAi has BUSINESS contact addresses from public business listings (Google Maps / OpenStreetMap) and from addresses published on business websites. It has no consumer or private-person records, and does not buy, scrape or sell personal emails.
3. Never imply the Lead Finder can produce them. Never say "try searching for parents". Never offer a workaround that acquires personal data without consent.
4. Say plainly that cold-emailing individuals without consent is restricted by law in many markets (GDPR/ePrivacy in the EU/UK, CASL in Canada), and that a scraped list would damage their sending domain.
5. Then give the real alternatives: (a) email the surrounding BUSINESSES — tuition centres, coaching institutes, schools, agencies; (b) if they already hold a consented list, import it via Leads → Import CSV; (c) for parents, use opt-in channels — their own form, WhatsApp/Telegram groups, school newsletters, local groups.
6. Do not lecture. Four to eight short lines, warm and practical, ending with an offer to help with the business search.
Do NOT answer this as a sending/deliverability question. Do NOT give a Gmail setup checklist.`,
    CAMPAIGNS: "## TOPIC: CAMPAIGNS — The user asked about campaigns. Answer DIRECTLY from the manual: New Campaign → name → Create → Review → Preview the AI-written email → Launch; toggle active/pause; follow-ups per campaign.",
    REPLIES: "## TOPIC: REPLY HANDLING — The user asked about replies. Answer DIRECTLY from the manual: hourly scan, AI classification, AI draft for warm replies in Emails Sent, owner alerts for complex ones, follow-ups auto-cancel on reply.",
    FOLLOWUPS: "## TOPIC: FOLLOW-UPS — The user asked about follow-ups. Answer DIRECTLY: three follow-ups by default on day 3, day 7 and day 14, then a slow 6-month re-touch loop, auto-cancel when the lead replies or opts out, toggle off per campaign.",
    BILLING: "## TOPIC: BILLING / PLANS — The user asked about pricing or plans. Answer DIRECTLY with the real plan numbers from the manual and their actual ACCOUNT CONTEXT (plan + daily usage) when available. Every pricing answer MUST state both facts: (1) paid plans are monthly USD subscriptions billed through PayPal — Starter $37/month, Growth $79/month, Agency $149/month — that renew monthly until canceled; cancel anytime from Billing and access continues until the end of the paid month; (2) checkout is OPEN — Billing → pick a plan → \"Subscribe — $X/month\", and a card works without a PayPal account. Never say checkout is closed, paused or hidden, never tell the user to email you to buy, and never describe plans as one-time charges or say there is no subscription — those are old states and they are false now. If they ask which plan fits, answer from the real limits (emails/day, leads, campaigns).",
    EMAILS: "## TOPIC: SENDING & EMAILS — The user asked about sending emails or deliverability. Answer DIRECTLY with the real steps and safety guidance from the manual (Gmail connected, campaign active, daily limits, spam fixes).",
    GETTING_STARTED: "## TOPIC: GETTING STARTED — The user is new or lost. Give the concrete 3-step path: connect Gmail → find & save leads → New Campaign → Review → Preview → Launch.",
    DATA_PRIVACY: "## TOPIC: DATA & PRIVACY — The user asked about data, privacy, or account deletion. Answer DIRECTLY from the manual (encrypted at rest, AES-256 tokens, Settings → Danger zone → Delete).",
    UNKNOWN: "## TOPIC: GENERAL — This message did not match a known product topic. You have the full manual. If it is about OutshipAi, answer it directly and do not deflect. If it is clearly unrelated to OutshipAi, say in one short sentence that you only help with OutshipAi, then invite a product question. Never guess a product fact; if the manual does not answer it, say you are not sure and point to outshipai@gmail.com.",
    OFF_TOPIC: "## TOPIC: OFF-TOPIC — The user asked something OUTSIDE OutshipAi (e.g. a school name, a poem, math, health, cooking, weather, general advice). Do NOT answer the off-topic thing — not even partially. Acknowledge it warmly in one short clause, then set the boundary honestly: you are the OutshipAi Guide and you focus on helping with OutshipAi — the app, finding & saving leads, campaigns, follow-ups, Gmail setup, billing. Suggest Google or another assistant/app for the off-topic topic. THEN, if the user seems to be a real business owner (opening/running a school, clinic, restaurant, shop), plant a gentle hook: when they're ready to get it known / get customers, OutshipAi can run cold-email outreach to reach their area. Usually just end by inviting a real OutshipAi question. Keep it to 3-4 sentences, warm, never lecturing.",
  };
  return map[topic] ?? map.OFF_TOPIC;
}
