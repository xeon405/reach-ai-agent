// ============================================================
// FALLBACK EMAIL — the deterministic cold email used when the writer's
// output cannot be sent: no verified facts, no parseable draft, or a draft
// that survived enforcement as a fragment.
//
// It follows the same plain, honest structure as the writer prompt:
// personalised subject "<Company> cold outbound" (or a niche subject when the
// company is missing), greeting, one niche pain sentence, what we do plus the
// finished free sample, flat monthly price on reply with no number, then stop.
// finalizeColdEmailBody appends the CTA line with the owner's booking/website
// link, then the signature/disclosure/opt-out — exactly as for an AI email.
//
// Pure TS. No network, no LLM, no ledger.
// ============================================================

import { sanitizeForPrompt } from "./groq.ts";
import { recipientGreeting } from "./fact-writer.ts";
import { type NicheGuidance } from "./niche.ts";
import {
  FREE_SAMPLE_AR,
  FREE_SAMPLE_EN,
  coldEmailOffer,
  firstTouchSubject,
  resolveFirstTouchSubject,
} from "./cold-email-style.ts";

/** Deterministic first-touch subject: personalised "<Company> cold outbound"
 *  when the lead company is real, otherwise a plain niche subject. Never
 *  hypes, never includes "free"/"AI"/"quick question". */
export function pickFallbackSubject(
  offer: string,
  company: string,
  nicheIdeas: string[] = [],
  arabic = false,
): string {
  return firstTouchSubject(company, {
    arabic,
    offer,
    nicheIdeas,
    seed: `${company || ""}|${offer || ""}`,
  });
}

/** Arabic-curated fallback subject — Arabic personalised when the company is
 *  known, otherwise 2-4 plain Arabic words. */
export function arabicFallbackSubject(company: string, nicheIdeas: string[] = []): string {
  return firstTouchSubject(company, {
    arabic: true,
    nicheIdeas,
    seed: company || "subject",
  });
}

/** Makes any subject fit the owner's rules: a real lead company always gets
 *  the deterministic "<Company> cold outbound" (Arabic: "<Company> تواصل
 *  بارد"); without a company, a valid 2-4 word niche subject is kept or a
 *  curated one is picked. Hype/free/AI/quick-question wording never survives. */
export function sanitizeSubject(
  subject: string,
  offer = "our services",
  company = "your company",
  arabic = false,
  nicheIdeas: string[] = [],
  avoidNames: string[] = [],
): string {
  return resolveFirstTouchSubject({
    company,
    aiSubject: subject,
    offer,
    arabic,
    nicheIdeas,
    avoid: avoidNames,
    seed: `${company || ""}|${offer || ""}`,
  });
}

const ARABIC_PAINS: Record<string, string> = {
  healthcare_staffing:
    "وكالات التوظيف الصغيرة في الرعاية الصحية تقضي يومها في مطاردة العيادات بدلاً من إتمام التعاقدات.",
  staffing_recruiting:
    "فرق التوظيف الصغيرة تقضي وقتها في البحث عن العملاء بدلاً من إغلاق الوظائف.",
  marketing_agency:
    "أصحاب وكالات التسويق يتركون تطوير أعمالهم الجديدة لآخر الليل لأن النهار مخصص للعملاء.",
  consulting:
    "المستشارون المستقلون يقضون ساعات في البحث عن العملاء بدلاً من خدمة من يدفعون لهم.",
  legal:
    "مكاتب المحاماة الصغيرة تعتمد على الإحالات وتفقد فرص العملاء الجدد بصمت.",
  accounting_finance:
    "مكاتب المحاسبة تنشغل بمواسم الإقرارات ولا يبقى لها وقت للتواصل مع العملاء المحتملين.",
  real_estate:
    "الوكلاء العقاريون يطاردون الاستفسارات المتكررة بدلاً من متابعة المشترين الجادين.",
  saas_tech:
    "فرق البرمجيات الصغيرة تجذب التجارب المجانية ثم تفقدها قبل أن تتحول إلى اشتراكات.",
  healthcare_provider:
    "عيادات الرعاية الصحية تفقد استفسارات المرضى في الفجوة بين أول رسالة وحجز الموعد.",
  construction_trades:
    "المقاولون يرسلون عروض الأسعار ثم ينسون متابعتها في زحام العمل اليومي.",
  ecommerce_retail:
    "المتاجر الصغيرة تعتمد على العملاء العائدين لكنها لا تجد وقتاً للتواصل معهم بانتظام.",
  education_training:
    "مراكز التدريب تستقبل استفسارات كثيرة ثم تتوقف متابعتها قبل التسجيل.",
  manufacturing_industrial:
    "المصانع الصغيرة تعتمد على العلاقات القديمة وتفقد طلبات عروض الأسعار الجديدة بصمت.",
  hospitality_events:
    "فرق الضيافة والفعاليات تنشغل بالحجوزات الحالية وتترك استفسارات المجموعات بلا متابعة.",
  general:
    "أصحاب الأعمال يبقون غارقين في عمل العملاء ولا يجدون وقتاً للتواصل المنتظم مع عملاء جدد.",
};

const ARABIC_DEFAULT_OFFER =
  "كتابة وإرسال رسائل البريد البارد من بريدك في Gmail مع متابعات قصيرة";

function arabicPain(niche: NicheGuidance | null | undefined): string {
  const key = niche?.key ?? "general";
  return ARABIC_PAINS[key] ?? ARABIC_PAINS.general;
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
  const rawCompany = String(args.lead.company ?? "").trim();
  const greeting = recipientGreeting(args.lead.name, args.lead.company, Boolean(args.arabic));
  const offer = sanitizeForPrompt(coldEmailOffer(args.offer), 220).replace(/[.\s]+$/, "");
  const ideas = args.niche?.subjectIdeas ?? [];
  const subject = firstTouchSubject(rawCompany, {
    arabic: Boolean(args.arabic),
    offer,
    nicheIdeas: ideas,
    seed: `${rawCompany}|${offer}`,
    avoid: [String(args.lead.name ?? "")].filter(Boolean),
  });
  const pain = args.arabic
    ? arabicPain(args.niche)
    : sanitizeForPrompt(args.niche?.pains?.[0] ?? "", 240) ||
      "Most owners stay buried in client work and never get to steady outreach.";
  const arabicOffer = /[\u0600-\u06FF]/.test(offer) ? offer : ARABIC_DEFAULT_OFFER;

  const body = args.arabic
    ? `${greeting}

${pain}

ما نقوم به: ${arabicOffer}. رد بكلمة "عينة" وسأرسل لك ${FREE_SAMPLE_AR} — لترى جودة الكتابة قبل الدفع.

إن كان ذلك مفيداً، سأرسل لك السعر الشهري الثابت للقيام بذلك كل أسبوع؛ بلا عقد طويل وبلا أي إحراج.`
    : `${greeting}

${pain}

What we do: ${offer}. Reply "sample" and I'll send ${FREE_SAMPLE_EN} — so you can judge the writing before paying anything.

If it's useful, I'll send the flat monthly price to handle it every week; no long contract, and no hard feelings either way.`;

  return { subject, body, openerKey: null };
}
