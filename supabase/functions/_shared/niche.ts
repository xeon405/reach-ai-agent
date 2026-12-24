// ============================================================
// NICHE ADAPTATION — infer the lead's line of work and guide the writer.
//
// The owner used to rewrite the same cold email for every new list because the
// writer only knew the lead's category (often blank) and the sender's stale
// "ideal customer". This module infers the lead's niche from the best
// available signals (explicit niche, campaign name/target ICP, lead category,
// company name, website, job title) and returns a playbook: what this kind of
// business does, honest pain angles, vocabulary, and safe subject directions.
//
// It NEVER invents a fact about the specific business. The niche notes are
// background about the KIND of business; the prompt still requires LEAD FACTS
// for anything checkable about this particular lead.
//
// Pure TS. No imports, no network, no Deno globals — runs in Deno and tests.
// ============================================================

import { coldEmailOffer, coldEmailPoints, scrubStaleClaims } from "./cold-email-style.ts";

export type NicheSource = "explicit" | "lead" | "campaign" | "profile" | "fallback";

export interface NicheGuidance {
  key: string;
  label: string;
  /** What this KIND of business does — background, not a fact about the lead. */
  description: string;
  pains: string[];
  vocabulary: string[];
  avoid: string[];
  subjectIdeas: string[];
  /** False only when no niche signal existed at all (generic fallback). */
  specific: boolean;
  source: NicheSource;
}

interface NichePlaybook {
  key: string;
  label: string;
  description: string;
  pains: string[];
  vocabulary: string[];
  avoid: string[];
  subjectIdeas: string[];
  /** Regex source compiled fresh per match (no shared lastIndex state). */
  match: string;
}

const PLAYBOOKS: readonly NichePlaybook[] = [
  {
    key: "healthcare_staffing",
    label: "healthcare staffing and recruiting agency",
    description:
      "Staffing and recruiting firms that place clinicians and healthcare professionals — nurses, physicians, allied health and locum staff — with hospitals, clinics and care providers. The desk runs two pipelines at once: the facilities that need cover and the clinicians who take the roles.",
    pains: [
      "Credentialing, licenses and compliance slow every placement, and the desk only wins the ones that keep moving.",
      "Healthcare staffing runs two pipelines at once: the facilities that need cover and the clinicians who will take the role.",
      "Good clinicians go quiet and facilities rarely decide on the first call, so placements go to whoever follows up.",
      "Locum and permanent desks live on response speed; the first recruiter to reach a qualified clinician usually wins the file.",
    ],
    vocabulary: [
      "clinicians",
      "facilities",
      "credentialing",
      "locum and permanent roles",
      "placements",
      "time-to-fill",
      "candidate pipeline",
      "shift cover",
    ],
    avoid: [
      "Do not call them a marketing agency or a clinic — they recruit for care providers rather than treat patients",
      "Do not say we find, source or supply clinicians or candidates",
    ],
    subjectIdeas: [
      "staffing desk followups",
      "recruiter outreach followups",
      "clinic hiring outreach",
      "nurse recruiter emails",
    ],
    match:
      "healthcare|health care|medical|medstaff|med staff|clinical|clinician|nurs(?:e|es|ing)\\b|physicians?\\b|doctors?\\b|locums?\\b|allied health|credentialing|\\bhospitals?\\b|providers?\\b|patients?\\b|home health|hospice|therapists?\\b|pharmacy|anesthes\\w*|\\bspine\\b|\\bmed talent\\b|health\\s+(?:management|services?|solutions?|staffing|recruit\\w*|partners?|group|network|systems?|initiative|providers?)",
  },
  {
    key: "staffing_recruiting",
    label: "staffing or recruiting firm",
    description:
      "Staffing, recruiting and executive search firms that place candidates with client companies. The work runs on two sides — roles that need filling and candidates who need managing — and repeat clients and referrals drive most revenue.",
    pains: [
      "Recruiting is two jobs at once: keeping the client's role moving and keeping the right candidates warm until they sign.",
      "A placement usually takes several touches on both sides, and the desk only wins the ones someone remembers to follow up.",
      "Most search work comes from repeat clients and referrals, so quiet weeks are spent chasing the pipeline instead of filling it.",
    ],
    vocabulary: [
      "roles",
      "candidates",
      "clients",
      "placements",
      "pipeline",
      "follow-up",
      "time-to-fill",
    ],
    avoid: [
      "Do not call them a marketing agency or a clinic",
      "Do not claim we find candidates or clients",
    ],
    subjectIdeas: [
      "recruiting desk followups",
      "search firm outreach",
      "candidate pipeline emails",
      "recruiter followups",
    ],
    match:
      "\\bstaff(?:ing|ed)?\\b|recruit|talent\\b|executive search|search firm|search group|search partners|\\bsearch\\b|headhunt|employment agency|placement|manpower|workforce|\\bhire\\b|hiring\\b",
  },
  {
    key: "marketing_agency",
    label: "marketing, design or web agency",
    description:
      "Marketing, design, web and creative agencies that sell services to other businesses. Delivery work fills the calendar, so new business development and follow-up are usually what slips.",
    pains: [
      "Agency work is feast or famine: when client delivery is busy, new business development is the first thing to slip.",
      "Most agency work still arrives through referrals and repeat clients, and referrals do not come on a schedule.",
      "Proposals take time to write, and the ones that go quiet rarely come back without a follow-up.",
    ],
    vocabulary: [
      "clients",
      "projects",
      "retainers",
      "proposals",
      "new business",
      "referrals",
      "delivery",
    ],
    avoid: [
      "Do not describe them as a staffing firm or a clinic",
      "Do not claim we bring them clients or leads",
    ],
    subjectIdeas: [
      "agency new business",
      "agency outreach followups",
      "pitch followups",
      "new business emails",
    ],
    match:
      "marketing|advertis|branding|web design|web development|web studio|creative agency|design agency|design studio|\\bcreative\\b|\\bseo\\b|\\bppc\\b|social media|content marketing|media buying|growth agency|digital agency|copywriting|public relations",
  },
  {
    key: "consulting",
    label: "consulting or advisory firm",
    description:
      "Consultants and advisory firms that sell expertise and time to other businesses. The pipeline runs on referrals, repeat clients and conversations that take several follow-ups to close.",
    pains: [
      "Consulting runs on referrals and a handful of repeat clients, so the pipeline goes quiet whenever delivery gets busy.",
      "Every engagement starts with a conversation, and most qualified prospects go silent between the first call and the proposal.",
      "Selling expertise takes trust, and trust is built by staying in touch long before a client is ready to buy.",
    ],
    vocabulary: [
      "clients",
      "engagements",
      "proposals",
      "referrals",
      "advisory work",
      "discovery calls",
    ],
    avoid: ["Do not describe them as a software company or a staffing agency"],
    subjectIdeas: [
      "advisory outreach followups",
      "consulting pipeline emails",
      "prospect followups",
    ],
    match: "consult|advisory|coach(?:ing)?\\b|mentor",
  },
  {
    key: "legal",
    label: "law firm or legal practice",
    description:
      "Law firms and legal practices whose new work comes mostly from referrals, repeat clients and inquiries that need a fast, steady follow-up.",
    pains: [
      "Law firm growth still depends on referrals and word of mouth, and those do not fill a calendar evenly.",
      "Client inquiries go elsewhere when the first reply is slow, and most firms have no one whose job is following up.",
      "Billable work always comes before business development, so outreach only happens when the month is quiet.",
    ],
    vocabulary: [
      "clients",
      "matters",
      "inquiries",
      "referrals",
      "billable work",
      "consultations",
    ],
    avoid: [
      "Do not give legal advice or claim anything about their cases",
      "Do not describe them as a marketing agency",
    ],
    subjectIdeas: [
      "law firm followups",
      "legal outreach emails",
      "client inquiry followups",
    ],
    match:
      "law firm|\\blaw\\b|lawyer|attorney|legal\\b|solicitor|\\bcounsel\\b|litigation|paralegal",
  },
  {
    key: "accounting_finance",
    label: "accounting, bookkeeping or financial services firm",
    description:
      "Accounting, bookkeeping, tax and financial-services firms whose work is seasonal and referral-driven, leaving new business development to compete with client deadlines.",
    pains: [
      "Accounting and bookkeeping work is seasonal and referral-driven, so quiet months arrive before anyone plans for them.",
      "Clients go quiet during filing season and reappear when there is a problem, which makes steady new business hard to plan.",
      "Chasing new clients competes with deadlines and billable work, so outreach is the first task to be dropped.",
    ],
    vocabulary: [
      "clients",
      "returns",
      "deadlines",
      "bookkeeping",
      "advisory",
      "new business",
    ],
    avoid: [
      "Do not give tax or financial advice",
      "Do not claim we know their client base",
    ],
    subjectIdeas: [
      "accounting firm followups",
      "tax season outreach",
      "advisor followup emails",
    ],
    match:
      "accounting|accountant|bookkeep|\\bcpa\\b|\\btax(?:es)?\\b|payroll|wealth management|financial advisory|financial planning|insurance|mortgage|brokerage|financ(?:e|ial) services",
  },
  {
    key: "real_estate",
    label: "real estate agency or team",
    description:
      "Real estate agencies and teams that depend on fast replies, referrals and steady follow-up with buyers, sellers and past clients.",
    pains: [
      "Real estate runs on response speed: the first agent to reply usually wins the client.",
      "Most agents depend on referrals and repeat clients, and follow-up stops the moment showings get busy.",
      "Listings and buyers move fast, and the leads that go cold are the ones nobody followed up with.",
    ],
    vocabulary: [
      "buyers",
      "sellers",
      "listings",
      "viewings",
      "clients",
      "follow-up",
    ],
    avoid: ["Do not claim to know their listings, sales or local market numbers"],
    subjectIdeas: [
      "agent followup emails",
      "listing outreach followups",
      "buyer inquiry followups",
    ],
    match:
      "real estate|realtor|estate agent|property management|property group|properties\\b|leasing\\b|landlord",
  },
  {
    key: "saas_tech",
    label: "software or technology company",
    description:
      "Software and technology companies that sell to other businesses. Buyers evaluate slowly, so demos and trials need steady, thoughtful follow-up.",
    pains: [
      "Software sales runs on demos and follow-ups: most trials go quiet before anyone decides, and they rarely get a second nudge.",
      "Outbound competes with product and customer work, so pipeline gets attention only when the quarter is ending.",
      "Buyers evaluate slowly, and the deals won are usually the ones that kept showing up between demos.",
    ],
    vocabulary: [
      "demos",
      "trials",
      "pipeline",
      "buyers",
      "users",
      "onboarding",
      "product",
    ],
    avoid: ["Do not invent features, integrations or customer names"],
    subjectIdeas: [
      "software demo followups",
      "trial followup emails",
      "saas outreach emails",
    ],
    match:
      "\\bsaa\\s*s\\b|saas|software|technology|\\btech\\b|platform\\b|cloud\\b|\\bapps?\\b|analytics|cybersecurity|cyber security|devops|\\bapi\\b|it services|managed it|\\bmsp\\b",
  },
  {
    key: "healthcare_provider",
    label: "clinic or healthcare practice",
    description:
      "Clinics and healthcare practices that serve patients. The front desk is busy, so new-patient inquiries and recall follow-up are the first tasks to slip.",
    pains: [
      "Patient inquiries go elsewhere when the front desk cannot reply fast enough, and the recall list rarely gets worked.",
      "Practices run on referrals and repeat visits, so slow weeks show at the front desk before they show in the books.",
      "New patient outreach is always the first task dropped when the clinic is busy seeing people.",
    ],
    vocabulary: [
      "patients",
      "appointments",
      "recall",
      "inquiries",
      "front desk",
      "referrals",
    ],
    avoid: [
      "Do not give medical advice or make clinical claims",
      "Do not call them a staffing agency",
    ],
    subjectIdeas: [
      "patient inquiry followups",
      "clinic outreach followups",
      "appointment followup emails",
    ],
    match:
      "\\bclinic\\b|dental|dentist|chiropract|physiother|physical therapy|veterinar|optometr|dermatolog|medical practice|medical group|health system|wellness\\b|med spa|home care|care home|nursing home|pediatric|urgent care|family medicine",
  },
  {
    key: "construction_trades",
    label: "construction or trades business",
    description:
      "Construction firms and trades businesses that win work through quotes, referrals and repeat customers. When the crew is on site, chasing the next job is the first thing to slip.",
    pains: [
      "Quotes and estimates take time to prepare, and the ones that go quiet rarely get a second follow-up.",
      "Trades work runs on referrals and repeat customers, so the calendar can go from full to thin without much warning.",
      "When the crew is on site, nobody has time to chase the next job.",
    ],
    vocabulary: ["jobs", "quotes", "estimates", "crew", "customers", "site work"],
    avoid: ["Do not claim to know their licenses, insurance or project history"],
    subjectIdeas: [
      "quote followup emails",
      "contractor outreach followups",
      "estimate followups",
    ],
    match:
      "construction|contractor|plumb|roofing|roofer|electric(?:ian|al)|hvac|landscap|renovat|remodel|builder|cleaning|painting|painter|moving|movers|handyman|property maintenance|flooring|carpentry|fencing|paving",
  },
  {
    key: "ecommerce_retail",
    label: "ecommerce or retail business",
    description:
      "Retail and ecommerce businesses that live on repeat orders, wholesale relationships and steady customer outreach.",
    pains: [
      "Retail and ecommerce run on repeat orders, and past customers are the cheapest sale in the business.",
      "Between stock, orders and customers, marketing the next campaign is always the last thing done.",
      "Wholesale buyers and partners move slowly, and follow-up is usually what is missing.",
    ],
    vocabulary: [
      "customers",
      "orders",
      "repeat buyers",
      "wholesale",
      "stock",
      "campaigns",
    ],
    avoid: ["Do not invent product details, prices or sales numbers"],
    subjectIdeas: [
      "customer followup emails",
      "wholesale outreach followups",
      "repeat customer emails",
    ],
    match:
      "e-?commerce|e commerce|shopify|retail|wholesale|marketplace|storefront|online store|\\bstore\\b|\\bshop\\b",
  },
  {
    key: "education_training",
    label: "education or training provider",
    description:
      "Schools, training providers and course businesses whose enrollments come in waves, with quiet gaps between intakes.",
    pains: [
      "Enrolments come in waves, and the quiet gaps between intakes are hard to fill without steady outreach.",
      "Interested students or parents ask one question and disappear when nobody follows up.",
      "Running the programs takes all the time, so recruitment is left to referrals and word of mouth.",
    ],
    vocabulary: [
      "students",
      "enrollments",
      "intakes",
      "courses",
      "applicants",
      "programs",
    ],
    avoid: ["Do not invent course details, outcomes or accreditation"],
    subjectIdeas: [
      "student inquiry followups",
      "course enrollment followups",
      "training outreach emails",
    ],
    match:
      "training\\b|education|educator|\\bschool\\b|courses?\\b|academy|tutoring|tutor\\b|bootcamp|institute\\b|university|childcare|learning\\b|students?\\b",
  },
  {
    key: "manufacturing_industrial",
    label: "manufacturer, supplier or logistics business",
    description:
      "Manufacturers, suppliers, distributors and logistics businesses that sell through quotes, catalogues and long-standing trade relationships.",
    pains: [
      "Trade and industrial sales run on quotes and repeat orders, and the quiet inquiries rarely get a second follow-up.",
      "When production and dispatch are busy, new business development is the first task to slip.",
      "Buyers take time to approve a new supplier, so most deals are won by whoever stays in touch.",
    ],
    vocabulary: [
      "quotes",
      "orders",
      "suppliers",
      "buyers",
      "production",
      "dispatch",
    ],
    avoid: ["Do not invent certifications, capacity or product specifications"],
    subjectIdeas: [
      "supplier outreach emails",
      "trade inquiry followups",
      "quote followup emails",
    ],
    match:
      "manufactur|supplier|distributor|factory|industrial|equipment|logistics|freight|warehous|export|import|machining|fabrication",
  },
  {
    key: "hospitality_events",
    label: "restaurant, hotel or events business",
    description:
      "Restaurants, hotels, caterers and events businesses whose quiet periods are filled by repeat guests, group bookings and steady outreach.",
    pains: [
      "Hospitality runs on repeat guests and bookings, and the quiet weeks are hard to fill without steady outreach.",
      "Between service and events, following up with group and corporate inquiries is always the first task to slip.",
      "One-off inquiries rarely come back unless someone follows up.",
    ],
    vocabulary: [
      "guests",
      "bookings",
      "events",
      "group inquiries",
      "repeat visits",
    ],
    avoid: ["Do not invent menu, venue or pricing details"],
    subjectIdeas: [
      "event inquiry followups",
      "booking followup emails",
      "group booking followups",
    ],
    match:
      "restaurant|catering|\\bcafe\\b|coffee shop|hotel|hospitality|\\bvenue\\b|event planning|events company|travel|tourism|caterer",
  },
];

const GENERAL_PLAYBOOK = {
  key: "general",
  label: "unspecified business",
  description:
    "A business that sells to other businesses or clients. Its work is likely project- or client-driven, so outreach and follow-up compete with delivery.",
  pains: [
    "New business usually depends on referrals and whoever remembers to follow up, and follow-up is the first task to slip when delivery gets busy.",
    "The work is busy enough that chasing the next client is always the last thing on the list.",
    "Enquiries go quiet between the first conversation and the decision, and most only need a steady second touch.",
  ],
  vocabulary: ["clients", "customers", "inquiries", "follow-up", "new business"],
  avoid: [
    "Do not guess an industry from the sender's own profile or name another line of work",
  ],
  subjectIdeas: [
    "outreach followup emails",
    "cold email followups",
    "followup emails",
  ],
};

const SMALL_WORDS = new Set([
  "a",
  "an",
  "and",
  "as",
  "at",
  "by",
  "for",
  "in",
  "of",
  "on",
  "or",
  "the",
  "to",
  "with",
]);

const ACRONYMS = new Set([
  "ai",
  "b2b",
  "b2c",
  "cpa",
  "hr",
  "hvac",
  "it",
  "msp",
  "pr",
  "saas",
  "seo",
  "uk",
  "us",
  "usa",
]);

const GENERIC_LABELS = new Set([
  "",
  "service",
  "services",
  "company",
  "business",
  "local business",
  "other",
  "unknown",
  "general",
  "professional service",
  "professional services",
]);

function cleanText(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function flattenText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map(flattenText).filter(Boolean).join(" ");
  }
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map(flattenText)
      .filter(Boolean)
      .join(" ");
  }
  return "";
}

function normalizeText(value: unknown): string {
  return cleanText(value)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_/|.,;:()[\]{}<>"'!?-]+/g, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function prettyLabel(value: string): string {
  const words = cleanText(value).split(" ").filter(Boolean);
  if (words.length === 0) return "";
  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      if (index > 0 && SMALL_WORDS.has(lower)) return lower;
      if (/^[A-Z]{2,5}$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

function safeDerivedLabel(value: string): string {
  const cleaned = cleanText(value).replace(/[^A-Za-z0-9&'/ -]/g, " ");
  const pretty = prettyLabel(cleaned);
  if (pretty.length <= 48) return pretty;
  const head = pretty.slice(0, 48);
  const cut = head.lastIndexOf(" ");
  return (cut > 20 ? head.slice(0, cut) : head).trim();
}

function isGenericLabel(value: string): boolean {
  return GENERIC_LABELS.has(cleanText(value).toLowerCase());
}

function countMatches(text: string, playbook: { match: string }): number {
  if (!text) return 0;
  const re = new RegExp(playbook.match, "gi");
  let count = 0;
  for (const _ of text.matchAll(re)) {
    count += 1;
    if (count >= 4) break;
  }
  return count;
}

function bestPlaybook(
  fields: ReadonlyArray<{ text: string; weight: number }>,
  opts: { skip?: ReadonlySet<string>; bonus?: Readonly<Record<string, number>> } = {},
): { playbook: NichePlaybook; score: number } | null {
  let best: { playbook: NichePlaybook; score: number } | null = null;
  for (const playbook of PLAYBOOKS) {
    if (opts.skip?.has(playbook.key)) continue;
    let score = 0;
    for (const field of fields) {
      if (!field.text) continue;
      score += countMatches(field.text, playbook) * field.weight;
    }
    if (score > 0) score += opts.bonus?.[playbook.key] ?? 0;
    if (score <= 0) continue;
    // Strict > keeps the earlier playbook on ties (healthcare staffing before
    // generic staffing, staffing before marketing, etc.).
    if (!best || score > best.score) best = { playbook, score };
  }
  return best;
}

/** A clinic or practice that treats patients is not a staffing firm, even
 *  though both use healthcare words. Mirrors healthcare_provider's match. */
const PROVIDER_SIGNAL = new RegExp(
  "\\bclinic\\b|dental|dentist|chiropract|physiother|physical therapy|veterinar|optometr|dermatolog|medical practice|medical group|health system|wellness\\b|med spa|home care|care home|nursing home|pediatric|urgent care|family medicine",
  "i",
);

/** A role-filling / search business, used only to resolve the healthcare
 *  staffing-vs-provider ambiguity. */
const STAFFING_SIGNAL = new RegExp(
  "\\bstaff(?:ing|ed)?\\b|recruit|talent\\b|executive search|search firm|search group|search partners|\\bsearch\\b|headhunt|employment agency|placement|manpower|workforce|\\bhire\\b|hiring\\b|locums?\\b",
  "i",
);

const HEALTHCARE_SIGNAL = new RegExp(
  "healthcare|health care|medical|medstaff|med staff|clinical|clinician|nurs(?:e|es|ing)\\b|physicians?\\b|doctors?\\b|locums?\\b|allied health|credentialing|\\bhospitals?\\b|providers?\\b|patients?\\b|home health|hospice|therapists?\\b|pharmacy|anesthes\\w*|\\bspine\\b|\\bmed talent\\b|health\\s+(?:management|services?|solutions?|staffing|recruit\\w*|partners?|group|network|systems?|initiative)",
  "i",
);

function leadPlaybook(fields: ReadonlyArray<{ text: string; weight: number }>) {
  const combined = fields.map((f) => f.text).filter(Boolean).join(" ");
  const hasProvider = PROVIDER_SIGNAL.test(combined);
  const hasStaffing = STAFFING_SIGNAL.test(combined);
  const hasHealthcare = HEALTHCARE_SIGNAL.test(combined);
  // "Medical clinic" is a provider, not a staffing desk. When both healthcare
  // and staffing words appear ("healthcare staffing", "medical recruiters"),
  // the combination is decisive even if the website is a generic staffing domain.
  const skip = hasProvider && !hasStaffing ? new Set(["healthcare_staffing"]) : undefined;
  const bonus = hasHealthcare && hasStaffing ? { healthcare_staffing: 8 } : undefined;
  return bestPlaybook(fields, { skip, bonus });
}

function fromPlaybook(
  playbook: NichePlaybook,
  source: NicheSource,
): NicheGuidance {
  return {
    key: playbook.key,
    label: playbook.label,
    description: playbook.description,
    pains: [...playbook.pains],
    vocabulary: [...playbook.vocabulary],
    avoid: [...playbook.avoid],
    subjectIdeas: [...playbook.subjectIdeas],
    specific: true,
    source,
  };
}

function derivedGuidance(label: string, source: NicheSource): NicheGuidance {
  const safe = safeDerivedLabel(label);
  if (!safe) {
    return {
      ...GENERAL_PLAYBOOK,
      pains: [...GENERAL_PLAYBOOK.pains],
      vocabulary: [...GENERAL_PLAYBOOK.vocabulary],
      avoid: [...GENERAL_PLAYBOOK.avoid],
      subjectIdeas: [...GENERAL_PLAYBOOK.subjectIdeas],
      specific: false,
      source: "fallback",
    };
  }
  return {
    key: `derived:${safe.toLowerCase()}`,
    label: safe,
    description: `A ${safe.toLowerCase()} business. Use the lead's own name, category and website to make the pain true to that line of work; do not invent specifics.`,
    pains: [...GENERAL_PLAYBOOK.pains],
    vocabulary: [...GENERAL_PLAYBOOK.vocabulary],
    avoid: [
      ...GENERAL_PLAYBOOK.avoid,
      "Do not describe them as a different kind of business",
    ],
    subjectIdeas: [...GENERAL_PLAYBOOK.subjectIdeas],
    specific: true,
    source,
  };
}

export interface NicheInput {
  explicitNiche?: unknown;
  category?: unknown;
  company?: unknown;
  website?: unknown;
  jobTitle?: unknown;
  campaignName?: unknown;
  campaignTargetIcp?: unknown;
  profileNiche?: unknown;
}

/**
 * Infer the lead's niche from the signals that belong to the lead first, then
 * the campaign, then the owner's explicitly chosen autopilot niche. The saved
 * "ideal customer"/onboarding ICP is deliberately NOT used: it goes stale and
 * would stamp the previous niche (e.g. "marketing agency") onto a healthcare
 * staffing list.
 */
export function inferNiche(input: NicheInput = {}): NicheGuidance {
  const explicit = cleanText(input.explicitNiche);
  if (explicit) {
    const hit = leadPlaybook([{ text: normalizeText(explicit), weight: 1 }]);
    if (hit) return fromPlaybook(hit.playbook, "explicit");
    if (!isGenericLabel(explicit)) return derivedGuidance(explicit, "explicit");
  }

  const leadFields = [
    { text: normalizeText(input.category), weight: 5 },
    { text: normalizeText(input.company), weight: 3 },
    { text: normalizeText(input.website), weight: 3 },
    { text: normalizeText(input.jobTitle), weight: 1 },
  ];
  const leadHit = leadPlaybook(leadFields);
  // Company/category/website alone clear this bar; a lone generic job-title
  // word ("Marketing Director") does not define the business's niche.
  const definiteLeadHit = leadHit && leadHit.score >= 8 ? leadHit : null;
  const weakLeadHit = leadHit && leadHit.score >= 2 && !definiteLeadHit ? leadHit : null;
  if (definiteLeadHit) return fromPlaybook(definiteLeadHit.playbook, "lead");

  const category = cleanText(input.category);

  const campaignText = normalizeText(
    [cleanText(input.campaignName), flattenText(input.campaignTargetIcp)]
      .filter(Boolean)
      .join(" "),
  );
  if (campaignText) {
    const campaignHit = leadPlaybook([{ text: campaignText, weight: 1 }]);
    // A campaign that explicitly names the niche outranks a weak brand-name
    // match (e.g. "Bayview Consulting" in a Healthcare Staffing campaign)
    // while every unambiguous lead signal above still wins over the campaign.
    if (campaignHit) return fromPlaybook(campaignHit.playbook, "campaign");
  }

  if (weakLeadHit) return fromPlaybook(weakLeadHit.playbook, "lead");
  if (category && !isGenericLabel(category)) {
    return derivedGuidance(category, "lead");
  }

  const profileNiche = cleanText(input.profileNiche);
  if (profileNiche) {
    const profileHit = leadPlaybook([{ text: normalizeText(profileNiche), weight: 1 }]);
    if (profileHit) return fromPlaybook(profileHit.playbook, "profile");
    if (!isGenericLabel(profileNiche)) return derivedGuidance(profileNiche, "profile");
  }

  return {
    key: GENERAL_PLAYBOOK.key,
    label: GENERAL_PLAYBOOK.label,
    description: GENERAL_PLAYBOOK.description,
    pains: [...GENERAL_PLAYBOOK.pains],
    vocabulary: [...GENERAL_PLAYBOOK.vocabulary],
    avoid: [...GENERAL_PLAYBOOK.avoid],
    subjectIdeas: [...GENERAL_PLAYBOOK.subjectIdeas],
    specific: false,
    source: "fallback",
  };
}

/** Assemble the signals from a lead row, its campaign and the owner profile.
 *  Shared by Preview (generate-email) and Send (send-worker) so both infer the
 *  same niche for the same lead. */
export function inferNicheForLead(args: {
  lead?: Record<string, unknown> | null;
  campaign?: Record<string, unknown> | null;
  profile?: Record<string, unknown> | null;
  /** Values supplied by the caller when the lead row does not carry them. */
  fallbackLead?: {
    name?: unknown;
    company?: unknown;
    jobTitle?: unknown;
    website?: unknown;
    category?: unknown;
  };
  explicitNiche?: unknown;
}): NicheGuidance {
  const lead = args.lead ?? {};
  const fb = args.fallbackLead ?? {};
  const pick = (primary: unknown, fallback: unknown) =>
    cleanText(primary) ? primary : fallback;
  return inferNiche({
    explicitNiche: args.explicitNiche,
    category: pick(lead.category, fb.category),
    company: pick(lead.company, fb.company),
    website: pick(lead.website, fb.website),
    jobTitle: pick(lead.job_title, fb.jobTitle),
    campaignName: args.campaign?.name,
    campaignTargetIcp: args.campaign?.target_icp,
    profileNiche: args.profile?.autopilot_niche,
  });
}

/** Sender profile filtered for cold-email business context. Shared by Preview
 *  and Send: the saved "ideal customer" is stale by design, and the saved
 *  "chosen niche" must not override the lead's own niche unless it is what the
 *  niche was actually inferred from. */
export function coldEmailProfile(
  profile: Record<string, unknown> | null | undefined,
  niche: NicheGuidance | null | undefined,
): Record<string, unknown> {
  return {
    ...(profile ?? {}),
    // Every free-text business field can be months stale. Scrub the same
    // discovery claims, old schedules and "you bring the list" language from
    // the description and problem statement too, not just the offer/points.
    business_description: scrubStaleClaims(profile?.business_description) || null,
    problem_solved: scrubStaleClaims(profile?.problem_solved) || null,
    target_customer: null,
    offer: coldEmailOffer(profile?.offer),
    selling_points: coldEmailPoints(profile?.selling_points).join("\n"),
    // The writer never writes links: the sending layer appends the owner's
    // booking/website CTA deterministically, so the saved URL has no business
    // being in the prompt at all.
    website_url: null,
    ...(niche?.source === "profile" ? {} : { autopilot_niche: null }),
  };
}

/** Prompt block for the first-touch writer. */
export function nichePromptBlock(niche: NicheGuidance | null | undefined): string {
  if (!niche) return "";
  const lines: string[] = [];
  lines.push("## THIS LEAD'S NICHE — write for this specific kind of business");
  lines.push(`- Their niche: ${niche.label}.`);
  if (niche.description) {
    lines.push(
      `- What this kind of business does (background for choosing the pain, NOT a verified fact about this specific lead — never present it as something you researched or know about them): ${niche.description}`,
    );
  }
  lines.push(
    "- The first sentence must state a pain that is true for THIS line of work. Pick ONE angle and write it in your own words (use a more accurate one only if a verified fact says so):",
  );
  for (const pain of niche.pains.slice(0, 4)) lines.push(`  • ${pain}`);
  if (niche.vocabulary.length) {
    lines.push(
      `- Use the vocabulary of this work where it fits naturally: ${niche.vocabulary.join(", ")}.`,
    );
  }
  if (niche.avoid.length) {
    lines.push(`- Avoid: ${niche.avoid.join("; ")}.`);
  }
  if (niche.subjectIdeas.length) {
    lines.push(
      `- Subject reference angles for this niche (context only — the sending layer sets the subject to "<Company> cold outbound" when the lead company is known; if no company is known, use 2-4 plain lowercase words like these in your own words and never the person's name. Never use hype, "free", "AI", "quick question", and never imply we find or supply contacts, candidates or clients): ${niche.subjectIdeas.join(" | ")}`,
    );
  }
  if (!niche.specific) {
    lines.push(
      "- The lead data does not state their industry. Do NOT guess one from the sender's profile; keep the pain universal and true for any B2B service business, and do not name an industry they did not give you.",
    );
  }
  lines.push(
    "- If the sender's saved business context mentions a different audience (for example \"agencies\" or another industry), ignore that for this email: this lead's niche wins.",
  );
  return `${lines.join("\n")}\n\n`;
}

/** Compact prompt block for follow-ups and re-touches. */
export function nicheFollowUpBlock(niche: NicheGuidance | null | undefined): string {
  if (!niche || !niche.specific) return "";
  const lines: string[] = [];
  lines.push(
    `THEIR NICHE — keep this follow-up in their world: ${niche.label}.`,
  );
  lines.push(
    "- If you need a fresh reason to write, use ONE truthful angle from their line of work (never repeat the first email's wording), in your own words:",
  );
  for (const pain of niche.pains.slice(0, 2)) lines.push(`  • ${pain}`);
  if (niche.vocabulary.length) {
    lines.push(
      `- Use language that fits: ${niche.vocabulary.slice(0, 5).join(", ")}. Never drift into another industry or claim we find or supply contacts.`,
    );
  }
  return `${lines.join("\n")}\n\n`;
}

/** Exported for tests: every playbook must stay well-formed. */
export function nichePlaybooks(): ReadonlyArray<{
  key: string;
  label: string;
  subjectIdeas: string[];
}> {
  return PLAYBOOKS.map((p) => ({
    key: p.key,
    label: p.label,
    subjectIdeas: p.subjectIdeas,
  }));
}
