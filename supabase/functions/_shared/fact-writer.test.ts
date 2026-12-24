// The email writer's two failure modes, locked down.
//
// On 2026-12-06 the first three US leads each received a one-line email. The
// writer had produced a real draft, then `guardDraft` deleted the pitch and the
// ask because they cite no fact about the prospect — they are about us. What
// survived was a single sentence stating the company's own city back at it.
// The fourth email on the account opened mid-sentence because the whole draft
// was rejected and the fixed template pasted the offer in bare.
//
// Run: deno run supabase/functions/_shared/fact-writer.test.ts
import { type Fact, enforceClaims, restatesProspect } from "./fact-layer.ts";
import {
  ensureGreetingLine,
  factsFromLead,
  guardDraft,
  recipientGreeting,
  replaceGreetingLine,
} from "./fact-writer.ts";
import { buildBIContext, sellingPoints } from "./business-context.ts";
import { buildColdEmailPrompt, scrubVoiceClaims, toneInstruction } from "./cold-email-prompt.ts";
import { fallbackEmail, sanitizeSubject } from "./fallback-email.ts";
import { coldEmailProfile, inferNiche, nichePlaybooks } from "./niche.ts";
import {
  COLD_SUBJECT_MAX_CHARS,
  coldCtaLine,
  coldEmailOffer,
  coldEmailPoints,
  finalizeColdEmailBody,
  firstTouchSubject,
  isColdSubject,
  normalizeColdSubject,
  normalizeCtaLink,
  OPT_OUT_AR,
  OPT_OUT_EN,
  personalizedColdSubject,
  resolveColdEmailSignature,
  resolveFirstTouchSubject,
  scrubStaleClaims,
  selectCtaLink,
  separateGreetingLine,
  shortFollowUpArc,
  subjectCompanyName,
} from "./cold-email-style.ts";
import { isOptOutMessage, isPlainOptOutReply } from "./opt-out.ts";

let passed = 0;
const failures: string[] = [];
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label}\n       expected ${e}\n       actual   ${a}`);
    console.log(`  FAIL ${label} — expected ${e}, got ${a}`);
  }
}
function ok(cond: boolean, label: string) {
  eq(Boolean(cond), true, label);
}

const facts: Fact[] = factsFromLead({
  name: "Door No. 3",
  company: "Door No. 3",
  city: "Austin",
  category: "Design studio",
});
const anchors = ["Door No. 3", "Austin", "Design studio"];

function writerJson(draft: string, claimSentences: string[]): string {
  return JSON.stringify({
    draft,
    claims: claimSentences.map((sentence) => ({ sentence, fact_ids: ["f1"] })),
  });
}

console.log("guardDraft — the live one-liner");

const fullDraft = [
  "Hi Door No. 3 team,",
  "",
  "Door No. 3 is a design studio in Austin.",
  "We help agencies like yours win more retainer clients with cold email.",
  "Worth a quick look?",
  "",
  "Best regards,",
  "OutshipAi",
].join("\n");

const strict = guardDraft(writerJson(fullDraft, ["Door No. 3 is a design studio in Austin."]), facts);
eq(strict.empty, true, "strict mode no longer ships the pitch-less one-liner");
ok(
  strict.blocked.some((b) => /at least 2/.test(b.reason)),
  "strict mode reports why it refused",
);

const lenient = guardDraft(writerJson(fullDraft, ["Door No. 3 is a design studio in Austin."]), facts, {
  lenient: true,
  anchors,
  greeting: recipientGreeting("Door No. 3", "Door No. 3"),
});
eq(lenient.empty, false, "lenient mode keeps the pitch and the ask");
ok(lenient.content.includes("win more retainer clients"), "the pitch survives");
ok(lenient.content.includes("Worth a quick look?"), "the next-step question survives");
ok(lenient.content.startsWith("Hi Door No. 3 team,"), "the model's own greeting is kept");
eq(lenient.content.includes("Hi Door No. 3 team,\n\nHi Door No. 3 team,"), false, "greeting is not duplicated");

console.log("guardDraft — fragment, wrong city, missing greeting");

const fragment = guardDraft(
  writerJson("Door No. 3 is a design studio in Austin.\n\nBest regards,\nOutshipAi", [
    "Door No. 3 is a design studio in Austin.",
  ]),
  facts,
  { lenient: true, anchors },
);
eq(fragment.empty, true, "one factual line is not an email");
eq(fragment.content, "", "a fragment produces no content");

const wrongCity = guardDraft(
  writerJson(
    [
      "Hi Door No. 3 team,",
      "",
      "Door No. 3 is a design studio in Dallas.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
    ].join("\n"),
    ["Door No. 3 is a design studio in Dallas."],
  ),
  facts,
  { lenient: true, anchors },
);
eq(wrongCity.empty, true, "a city no fact supports is removed, and the rest is a fragment");
ok(
  wrongCity.blocked.some((b) => /Dallas/.test(b.reason)),
  "the unsupported place is reported",
);

const gluedGreeting = guardDraft(
  writerJson(
    [
      "Hi Door No. 3, Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
      "Best regards,",
      "OutshipAi",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors },
);
eq(gluedGreeting.empty, false, "a greeting glued to the first sentence does not swallow it");
ok(gluedGreeting.content.startsWith("Hi Door No. 3,\n"), "the glued greeting is split onto its own line");
ok(gluedGreeting.content.includes("Door No. 3 is a design studio in Austin."), "the factual half survives");

const noGreeting = guardDraft(
  writerJson(
    [
      "Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
      "Best regards,",
      "OutshipAi",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
);
eq(noGreeting.empty, false, "a draft without a greeting is still usable");
ok(noGreeting.content.startsWith("Hi Door No. 3 team,"), "the greeting is added deterministically");

const unsigned = guardDraft(
  writerJson(
    [
      "Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
);
ok(!unsigned.content.includes("Best regards"), "guardDraft no longer owns the sign-off");
ok(
  finalizeColdEmailBody({
    body: unsigned.content,
    signature: resolveColdEmailSignature(null, "OutshipAi"),
  }).includes("Best regards,\nOutshipAi"),
  "finalize adds the missing sign-off deterministically",
);

const bare = guardDraft(
  writerJson(
    [
      "Hi,",
      "Door No. 3 is a design studio in Austin.",
      "We help agencies like yours win more retainer clients with cold email.",
      "Worth a quick look?",
      "Best regards,",
      "OutshipAi",
    ].join("\n"),
    ["Door No. 3 is a design studio in Austin."],
  ),
  facts,
  { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
);
eq(bare.empty, false, "a nameless greeting does not sink the draft");
ok(bare.content.startsWith("Hi Door No. 3 team,"), "a nameless greeting is replaced with a named one");
eq(bare.content.match(/^Hi,/m)?.length ?? 0, 0, "the bare greeting is gone");
const doubleSigned = finalizeColdEmailBody({
  body: guardDraft(
    writerJson(
      [
        "Hi Door No. 3 team,",
        "Door No. 3 is a design studio in Austin.",
        "We help agencies like yours win more retainer clients with cold email.",
        "Worth a quick look?",
        "Best regards,",
        "OutshipAi",
      ].join("\n"),
      ["Door No. 3 is a design studio in Austin."],
    ),
    facts,
    { lenient: true, anchors, greeting: "Hi Door No. 3 team," },
  ).content,
  signature: resolveColdEmailSignature(null, "OutshipAi"),
});
eq(
  doubleSigned.match(/Best regards/g)?.length ?? 0,
  1,
  "finalize strips the model's sign-off and adds exactly one",
);

console.log("recipientGreeting");

eq(recipientGreeting("Door No. 3", "Door No. 3"), "Hi Door No. 3 team,", "a business is greeted as a team");
eq(recipientGreeting("mohammed", ""), "Hi Mohammed,", "a person is greeted by first name, capitalised");
eq(recipientGreeting("", ""), "Hi there,", "no name at all still gets a greeting");
eq(
  recipientGreeting("", "Ally Healthcare Staffing", true),
  "السلام عليكم فريق Ally Healthcare Staffing،",
  "an Arabic business greeting keeps the company in Latin script",
);
eq(recipientGreeting("أحمد", "شركة النور", true), "السلام عليكم أحمد،", "an Arabic person is greeted by first name");

console.log("fallbackEmail — the template that ships when the writer fails");

const cleanOffer = "cold email written and sent from your own Gmail, with short follow-ups";
const template = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Door No. 3", company: "Door No. 3" },
  offer: cleanOffer,
});
ok(template.body.startsWith("Hi Door No. 3 team,"), "the template opens with a real greeting");
ok(
  template.body.includes(`What we do: ${cleanOffer}.`),
  "the offer is introduced as a sentence, not pasted bare",
);
ok(template.body.split("\n\n")[2]?.startsWith("What we do:"), "the offer paragraph starts with a lead-in");
ok(!template.body.includes("Best regards"), "the fallback leaves the signature to finalize");
ok(template.body.includes('Reply "sample"'), "the fallback offers the free sample");
ok(template.body.includes("free sample sequence"), "the proof offered is the finished sample sequence");
ok(/flat monthly price/i.test(template.body) && !/\$\d/.test(template.body), "flat monthly price on reply, no number");
ok(!/https?:\/\/|unsubscribe/i.test(template.body), "no URL or unsubscribe line in the body");

const finalized = finalizeColdEmailBody({
  body: separateGreetingLine(template.body, false),
  signature: resolveColdEmailSignature(null, "OutshipAi"),
  senderAddress: "1 Main St, Austin, TX",
});
ok(finalized.includes("Best regards,\nOutshipAi"), "finalize adds the plain sign-off");
ok((finalized.match(/Best regards/g) ?? []).length === 1, "the signature appears once");
ok(finalized.endsWith(OPT_OUT_EN), "the plain-text opt-out is the last line");
ok(finalized.includes("PS: I use OutshipAi"), "the plain disclosure is present");
ok(finalized.includes("\n1 Main St, Austin, TX\n"), "the postal address sits above the opt-out");
ok(!/https?:\/\/|unsubscribe/i.test(finalized), "no visible unsubscribe link or URL");

const staleTemplate = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Door No. 3", company: "Door No. 3" },
  offer: "an AI sales agent that finds leads, writes the email and books meetings",
});
ok(!/finds leads/i.test(staleTemplate.body), "a stale discovery offer is scrubbed from the template");
ok(
  staleTemplate.body.includes("What we do: cold email written and sent from your own Gmail"),
  "a scrubbed offer falls back to the honest default",
);

const arabicTemplate = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "شركة النور", company: "شركة النور" },
  offer: "كتابة وإرسال رسائل البريد البارد من بريدك في Gmail مع متابعات قصيرة",
  arabic: true,
});
ok(arabicTemplate.body.includes("ما نقوم به:"), "the Arabic template keeps its lead-in");
ok(arabicTemplate.body.includes('"عينة"'), "the Arabic template asks for the sample reply");
ok(arabicTemplate.body.includes("نموذجاً مجانياً"), "the Arabic template offers the free sample");
ok(arabicTemplate.subject !== template.subject, "an Arabic email gets an Arabic subject");
ok(isColdSubject(arabicTemplate.subject, true), "the Arabic fallback subject follows the 2-4 word rule");
ok(
  finalizeColdEmailBody({
    body: arabicTemplate.body,
    signature: resolveColdEmailSignature(null, "OutshipAi", true),
    arabic: true,
  }).endsWith(OPT_OUT_AR),
  "the Arabic opt-out is the last line",
);

console.log("");
console.log("replaceGreetingLine — the greeting is the first line the recipient reads");

eq(
  replaceGreetingLine("Hi TriTek Staffing,\n\nInc. team,\n\nQuick note about hiring.", "Hi TriTek Staffing team,"),
  "Hi TriTek Staffing team,\n\nQuick note about hiring.",
  "a greeting cut at a company suffix is replaced whole, not patched",
);
eq(
  replaceGreetingLine("Dear Acme Search,\nBody starts here.", "Hi Acme Search team,"),
  "Hi Acme Search team,\n\nBody starts here.",
  "the model's greeting is replaced with the canonical one, on its own line",
);
eq(
  replaceGreetingLine("Hello there — quick question.\n\nBody.", "Hi Acme Search team,"),
  "Hello there — quick question.\n\nBody.",
  "a first line that is a sentence is never rewritten",
);
eq(
  replaceGreetingLine("Hi Acme Search team,\n\nBody.", "Hi Acme Search team,"),
  "Hi Acme Search team,\n\nBody.",
  "an already-correct greeting is left alone",
);

console.log("");
console.log("ensureGreetingLine — follow-ups also get the canonical greeting");

eq(
  ensureGreetingLine("Hi There,\n\nShort note on my earlier email.", "Hi Ally Healthcare Staffing team,"),
  "Hi Ally Healthcare Staffing team,\n\nShort note on my earlier email.",
  "a model-written follow-up greeting is replaced with the canonical one",
);
eq(
  ensureGreetingLine("Short note without a greeting.", "Hi Ally Healthcare Staffing team,"),
  "Hi Ally Healthcare Staffing team,\n\nShort note without a greeting.",
  "a follow-up with no greeting gets the canonical one prepended",
);
eq(
  ensureGreetingLine("مرحباً،\n\nملاحظة قصيرة.", "السلام عليكم فريق النور،"),
  "السلام عليكم فريق النور،\n\nملاحظة قصيرة.",
  "an Arabic follow-up greeting is replaced with the canonical one",
);

console.log("");
console.log("coldEmailProfile — stale saved business context is scrubbed");

const coldProf = coldEmailProfile({
  business_description:
    "OutshipAi writes and sends cold email from your Gmail and follows up. You bring the list; it does the writing.",
  problem_solved:
    "Cold outreach dies on the writing and follow-up. OutshipAi follows up on days 3, 10, 21 and 45, and surfaces replies.",
  website_url: "https://out-ship.com",
  offer: "an AI that finds leads and writes email",
  selling_points: "Sent from your own Gmail\nUnsubscribe link in every email",
  target_customer: "agencies",
  autopilot_niche: "agencies",
}, null);
eq(
  coldProf.business_description,
  "OutshipAi writes and sends cold email from your Gmail and follows up.",
  "the false 'you bring the list' sentence is removed from the description",
);
eq(
  coldProf.problem_solved,
  "Cold outreach dies on the writing and follow-up.",
  "the old schedule sentence is removed from the problem statement",
);
eq(coldProf.website_url, null, "the saved website URL never enters a cold-email prompt");
eq(coldProf.target_customer, null, "the saved ideal customer is omitted");
eq(
  coldProf.offer,
  "cold email written and sent from your own Gmail, with short follow-ups",
  "a stale offer falls back to the honest default",
);
eq(coldProf.selling_points, "Sent from your own Gmail", "stale selling points are dropped");
eq(coldProf.autopilot_niche, null, "the saved niche is omitted when not its source");

console.log("");
console.log("selling points — the owner's pitch, not the model's");

eq(
  sellingPoints("One per line\n\n- second point\n• third point\n"),
  ["One per line", "second point", "third point"],
  "bullets, blank lines and bullets-in-text are all normalised",
);
eq(sellingPoints(null), [], "an empty field is an empty list");
eq(
  sellingPoints("1\n2\n3\n4\n5\n6"),
  ["1", "2", "3", "4", "5"],
  "at most five points are read",
);

const pointsText = "Follow-ups go out on day 3, day 7 and day 14, then stop.";
const oldSchedulePoint = "Four follow-ups: day 3, day 10, day 21 and day 45, then stop.";
const cleanPoint = "Sent from your own Gmail, so replies land in your inbox";
ok(
  buildBIContext({ selling_points: pointsText }, { forColdEmail: true }).includes("Selling points"),
  "the points reach the prompt as a labelled block",
);
ok(
  !buildBIContext({ selling_points: "" }, { forColdEmail: true }).includes("Selling points"),
  "no points means no block, not an empty heading",
);

console.log("");
console.log("owner numbers — declared is allowed, invented is still blocked");

const pointFacts: Fact[] = factsFromLead({
  name: "Acme Search",
  company: "Acme Search",
  city: "Austin",
  category: "Staffing agency",
});
function draftJson(body: string) {
  return JSON.stringify({ subject: "A note", draft: body, claims: [] });
}
const withDays = draftJson(
  "Hi Acme Search team,\n\nHiring work never gets smaller.\n\nWe send and chase, on days 3, 7 and 14.\n\nWorth a look?\n\nBest regards,\nSam",
);
const declared = guardDraft(withDays, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  declared.content.includes("days 3, 7 and 14"),
  "a number the owner wrote in a point survives",
);

const undeclared = guardDraft(withDays, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
});
ok(
  !undeclared.content.includes("days 3, 7 and 14"),
  "the same number without an owner point is blocked",
);

const invented = draftJson(
  "Hi Acme Search team,\n\nHiring work never gets smaller.\n\nWe book 12 meetings a month for every client.\n\nWe send and chase, on days 3, 7 and 14.\n\nWorth a look?\n\nBest regards,\nSam",
);
const inventedOut = guardDraft(invented, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  !inventedOut.content.includes("12 meetings"),
  "a number the owner never wrote is still blocked",
);
ok(
  inventedOut.content.includes("Hiring work never gets smaller."),
  "and the rest of the email survives the block",
);

const prospectNumber = draftJson(
  "Hi Acme Search team,\n\nAcme Search opened 4 new desks this year.\n\nWe send and chase, on days 3, 7 and 14.\n\nWorth a look?\n\nBest regards,\nSam",
);
const prospectOut = guardDraft(prospectNumber, pointFacts, {
  lenient: true,
  anchors: ["Acme Search", "Austin"],
  greeting: "Hi Acme Search team,",
  points: [pointsText],
});
ok(
  !prospectOut.content.includes("4 new desks"),
  "an owner number attached to the prospect is still blocked",
);

console.log("");
console.log("positioning — discovery language is out of the prompt");

const prompt = buildColdEmailPrompt({
  facts: pointFacts,
  senderName: "Sam",
  leadName: "",
  leadCompany: "Acme Search",
  offer: "cold email written and followed up for you",
  sellingPoints: [cleanPoint, oldSchedulePoint],
});
ok(
  prompt.includes("NEVER say or imply that we find businesses"),
  "the prompt forbids discovery claims",
);
ok(
  !prompt.includes("THE FIRST SENTENCE IS ABOUT THE RECIPIENT"),
  "the rule that produced 'X is based in Chicago' openers is gone",
);
ok(
  prompt.includes("First sentence: THE PAIN"),
  "the opener is now the prospect's pain, not their address",
);
ok(
  prompt.includes(cleanPoint),
  "the owner's points reach the writer prompt",
);
ok(
  !prompt.includes("day 3, day 10, day 21 and day 45"),
  "the old day 3/10/21/45 schedule is scrubbed from owner points",
);
ok(
  prompt.includes('"<lead company> cold outbound"') && prompt.includes("sending layer sets the subject"),
  "the prompt asks for the deterministic personalized subject",
);
ok(
  prompt.includes("Do NOT add any URL, booking link") && prompt.includes("Want to take a look?"),
  "the prompt leaves the CTA link to the sending layer",
);
ok(prompt.includes('Reply "sample"'), "the prompt asks for the free-sample CTA");
ok(prompt.includes("flat monthly price"), "the prompt states the flat monthly price on reply");
ok(prompt.includes("Do NOT quote a price number"), "the prompt forbids quoting a price number");
ok(prompt.includes("never offer clinic-hiring lists"), "the prompt explicitly forbids promising clinic-hiring lists");

console.log("");
console.log("niche adaptation — the writer speaks the lead's line of work");

const healthcareNiche = inferNiche({
  company: "Ally Healthcare Staffing",
  website: "https://allyhealthcarestaffing.com",
});
const nichePrompt = buildColdEmailPrompt({
  facts: pointFacts,
  senderName: "Sam",
  leadName: "",
  leadCompany: "Ally Healthcare Staffing",
  offer: "cold email written and followed up for you",
  sellingPoints: [pointsText],
  tone: toneInstruction("direct"),
  niche: healthcareNiche,
  voice: "I keep it short. I'm good at finding the businesses. No fluff.",
});
ok(
  nichePrompt.includes("THIS LEAD'S NICHE"),
  "the lead's niche block reaches the writer prompt",
);
ok(
  nichePrompt.includes("healthcare staffing and recruiting agency"),
  "the prompt names the lead's niche",
);
ok(
  nichePrompt.includes("Credentialing"),
  "the prompt carries truthful pain angles for the niche",
);
ok(
  nichePrompt.includes("TONE: Direct and brisk"),
  "toneInstruction feeds the shared prompt",
);
ok(
  !nichePrompt.includes("finding the businesses"),
  "the stale discovery claim is scrubbed from the voice sample",
);
ok(
  nichePrompt.includes("I keep it short. No fluff."),
  "the rest of the sender's voice survives the scrub",
);
eq(
  scrubVoiceClaims("Short sentences. We find leads on Google Maps. Plain words."),
  "Short sentences. Plain words.",
  "scrubVoiceClaims drops only the discovery sentence",
);

const nicheFallback = fallbackEmail({
  senderName: "OutshipAi",
  lead: { company: "Ally Healthcare Staffing" },
  offer: "cold email written and followed up for you",
  niche: healthcareNiche,
});
ok(
  nicheFallback.body.startsWith("Hi Ally Healthcare Staffing team,"),
  "the niche-aware fallback keeps the real greeting",
);
ok(
  nicheFallback.body.includes("Credentialing"),
  "the fallback opens with the niche's first pain angle",
);
ok(
  nicheFallback.body.includes("What we do: cold email written and followed up for you."),
  "the fallback keeps its plain offer line",
);
ok(
  !nicheFallback.body.includes("Best regards"),
  "the fallback leaves the sign-off to finalize",
);
ok(
  nicheFallback.body.includes('Reply "sample"') && nicheFallback.body.includes("free sample sequence written for your desk"),
  "the niche fallback offers the finished free sample",
);
ok(
  /flat monthly price/i.test(nicheFallback.body) && !/\$\d/.test(nicheFallback.body),
  "the niche fallback states the flat monthly price without a number",
);
const nicheFallbackFinal = finalizeColdEmailBody({
  body: separateGreetingLine(nicheFallback.body, false),
  signature: resolveColdEmailSignature(null, "OutshipAi"),
});
ok(nicheFallbackFinal.includes("Best regards,\nOutshipAi"), "finalize adds the sign-off to the niche fallback");
ok(nicheFallbackFinal.endsWith(OPT_OUT_EN), "the niche fallback ends with the plain opt-out");
ok(!/unsubscribe|https?:\/\//i.test(nicheFallbackFinal), "the niche fallback has no visible link");
ok(isColdSubject(nicheFallback.subject), "the niche fallback subject follows the 2-4 word rule");

const nicheDraft = JSON.stringify({
  subject: "Follow-ups for busy recruiters",
  draft:
    "Hi Ally Healthcare Staffing team,\n\nCredentialing and compliance slow every placement, and the desk only wins the ones that keep moving.\nOur AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 7 and 14.\nWant me to send over how it works?\n\nBest regards,\nOutshipAi",
  claims: [],
});
const nicheFacts: Fact[] = factsFromLead(
  { name: "Ally Healthcare Staffing", company: "Ally Healthcare Staffing", city: "Macon" },
  { extra: [{ kind: "offer", value: "cold email written and sent from your Gmail", source: "you" }] },
);
const nicheOut = guardDraft(nicheDraft, nicheFacts, {
  lenient: true,
  anchors: ["Ally Healthcare Staffing", "Macon"],
  greeting: "Hi Ally Healthcare Staffing team,",
  signOff: "Best regards,\nOutshipAi",
  points: [pointsText],
});
ok(
  nicheOut.content.includes("Credentialing and compliance slow every placement"),
  "a truthful niche pain sentence survives enforcement without a lead fact",
);
ok(
  !nicheOut.empty,
  "the niche-aware draft is sendable",
);

console.log("");
console.log("restatesProspect — the filler that got 0 replies in 54 sends");

const liveAnchors = ["Ridgeline Search Partners", "Denver", "Staffing agency"];
ok(restatesProspect("Ridgeline Search Partners in Denver is the staffing firm I'm reaching to.", liveAnchors), "the exact live filler sentence is caught");
ok(restatesProspect("Ridgeline Search Partners is a staffing agency in Denver.", liveAnchors), "name + industry + city is caught");
ok(restatesProspect("Ridgeline Search Partners is based in Denver.", liveAnchors), "based-in is caught");
ok(restatesProspect("I'm reaching out because your team is growing.", liveAnchors), "an I'm-reaching-out opener is caught");
ok(!restatesProspect("Cold email is the grind that never eases for a staffing agency.", liveAnchors), "the pain sentence survives");
ok(!restatesProspect("Your team has placed 40 engineers in Denver this year.", liveAnchors), "a sentence with a real number survives");
ok(!restatesProspect("Denver agencies run lean teams and still cover every role.", liveAnchors), "a category observation with no name survives");
ok(!restatesProspect("Ridgeline publishes salary bands on every listing.", liveAnchors), "a specific detail about the business survives");

// The exact JSON the deployed writer returned in production on 2026-12-16,
// including its claims, so this test proves behaviour on real output.
const liveDraft = JSON.stringify({
  subject: "Boost Ridgelines outreach",
  draft: "Hi Ridgeline Search Partners team,\n\nCold email is the grind that never eases for a staffing agency.\nRidgeline Search Partners in Denver is the staffing firm I'm reaching to.\nOur AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 7 and 14.\nLet me know if you'd like a quick demo.\n\nBest regards,\nOutshipAi",
  claims: [
    { sentence: "Cold email is the grind that never eases for a staffing agency.", fact_ids: ["f1"] },
    { sentence: "Ridgeline Search Partners in Denver is the staffing firm I'm reaching to.", fact_ids: ["f3", "f2"] },
    { sentence: "Our AI writes and sends personalized cold emails from your Gmail and handles follow-ups on day 3, 7 and 14.", fact_ids: ["f5"] },
  ],
});
const liveFacts: Fact[] = factsFromLead(
  { name: "Ridgeline Search Partners", company: "Ridgeline Search Partners", city: "Denver", category: "Staffing agency" },
  { extra: [{ kind: "offer", value: "cold email written and sent from your Gmail", source: "you" }] },
);
const livePoints = ["Sent from your own Gmail, so replies land in your inbox", "Follow-ups on day 3, 7 and 14, then a re-touch every six months"];
const liveOut = guardDraft(liveDraft, liveFacts, {
  lenient: true,
  anchors: liveAnchors,
  greeting: "Hi Ridgeline Search Partners team,",
  signOff: "Best regards,\nOutshipAi",
  points: livePoints,
});
ok(!liveOut.content.includes("I'm reaching to"), "the live filler line is removed from the send");
ok(liveOut.content.includes("Cold email is the grind"), "the pain sentence is still there");
ok(liveOut.content.includes("day 3, 7 and 14"), "the owner's schedule survives");
ok(liveOut.content.includes("Hi Ridgeline Search Partners team,"), "the greeting is still there");
ok(!liveOut.empty, "the email is still sendable after the block");

console.log("");
console.log("sanitizeSubject — a frozen 's' is a reject, not a guess");

ok(
  !sanitizeSubject("Boost Ridgelines outreach", "cold email", "Ridgeline Search Partners").toLowerCase().includes("ridgelines"),
  "the glued possessive never ships",
);
const namedSubject = sanitizeSubject("An idea for Ridgeline Search Partners", "cold email", "Ridgeline Search Partners", false, ["clinic hiring outreach"]);
eq(namedSubject, "Ridgeline Search Partners cold outbound", "a real company always gets the personalized cold outbound subject");
ok(isColdSubject(namedSubject), "the personalized subject is valid");
const blankCompanyNamed = sanitizeSubject("An idea for Ridgeline Search Partners", "cold email", "your company", false, ["clinic hiring outreach"]);
ok(isColdSubject(blankCompanyNamed) && !/ridgeline/i.test(blankCompanyNamed), "a placeholder company never becomes a subject");
const quickSubject = sanitizeSubject("Quick question about Ridgeline's outreach", "cold email", "Ridgeline Search Partners", false, ["clinic hiring outreach"]);
ok(isColdSubject(quickSubject) && !/quick question/i.test(quickSubject), "a quick-question subject is replaced");
ok(
  !/\bfree\b|\bai\b/i.test(sanitizeSubject("Free AI leads for you", "cold email", "Ridgeline Search Partners")),
  "hype/free/AI wording never survives in a subject",
);

console.log("");
console.log("cold-email-style — the owner's plain rules, shared by Preview and Send");

ok(isColdSubject("staffing desk followups"), "2-4 plain lowercase words are accepted");
ok(isColdSubject("clinics hiring nurses"), "a subject describing the topic inside is accepted");
ok(isColdSubject("5 hiring clinics"), "a number in the subject is allowed");
ok(!isColdSubject("Staffing desk followups"), "uppercase is not a valid cold subject");
ok(!isColdSubject("outreach"), "one word is too short");
ok(!isColdSubject("staffing desk follow up emails"), "five words is too long");
ok(!isColdSubject("free leads", undefined), "free is banned in subjects");
ok(!isColdSubject("quick question"), "quick question is banned in subjects");
ok(!isColdSubject("AI outreach"), "AI is banned in subjects");
eq(normalizeColdSubject("Re: staffing desk followups"), "staffing desk followups", "a thread prefix is stripped from the subject");
ok(!isColdSubject("staffing, desk followups"), "punctuation is banned in subjects");
eq(normalizeColdSubject("Staffing Desk Followups"), "staffing desk followups", "a casing slip is normalised to lowercase");
eq(
  normalizeColdSubject("Ridgelines outreach", { avoid: ["Ridgeline Search Partners"], nicheIdeas: ["clinic hiring outreach"] }),
  "clinic hiring outreach",
  "a subject that echoes the company name is rejected for the niche idea",
);
ok(isColdSubject("متابعة التواصل", true), "a 2-4 word Arabic subject is accepted");
ok(!isColdSubject("سؤال سريع", true), "Arabic quick-question is banned");
ok(!isColdSubject("مجاناً لك", true), "Arabic free is banned");
ok(!isColdSubject("staffing desk followups", true), "an English subject is not valid in Arabic mode");

eq(
  scrubStaleClaims("Cold email written and sent from your own Gmail, with follow-ups on day 3, day 10, day 21 and day 45"),
  "Cold email written and sent from your own Gmail",
  "old schedule clause is removed without leaving a dangling word",
);
eq(
  scrubStaleClaims("We find businesses on Google Maps and write cold email. Replies land in your Gmail."),
  "Replies land in your Gmail.",
  "discovery sentence is scrubbed and the true sentence stays",
);
eq(
  scrubStaleClaims("Cold email written and sent from your own Gmail, with short follow-ups"),
  "Cold email written and sent from your own Gmail, with short follow-ups",
  "a clean offer is untouched",
);
eq(
  coldEmailOffer("an AI sales agent that finds leads, writes the email and books meetings"),
  "cold email written and sent from your own Gmail, with short follow-ups",
  "an offer that is entirely stale falls back to the honest default",
);
eq(
  coldEmailPoints("Sent from your own Gmail\nUnsubscribe link in every email\nFollow-ups: day 3, 10, 21 and 45"),
  ["Sent from your own Gmail"],
  "stale points are dropped, clean points kept",
);

eq(
  separateGreetingLine("Hi Ally Healthcare Staffing team, Credentialing slows placements.", false),
  "Hi Ally Healthcare Staffing team,\n\nCredentialing slows placements.",
  "a glued English greeting is put on its own line",
);
eq(
  separateGreetingLine("مرحباً فريق النور، التحقق من البيانات يبطئ التوظيف.", true),
  "مرحباً فريق النور،\n\nالتحقق من البيانات يبطئ التوظيف.",
  "a glued Arabic greeting is put on its own line",
);
eq(resolveColdEmailSignature(null, "OutshipAi", false), "Best regards,\nOutshipAi", "default English sign-off");
eq(resolveColdEmailSignature(null, "OutshipAi", true), "مع التحية،\nOutshipAi", "default Arabic sign-off");
eq(resolveColdEmailSignature("Sam\nFounder", "OutshipAi", false), "Sam\nFounder", "a profile signature is kept verbatim");

const finalizedDupes = finalizeColdEmailBody({
  body: `Hi Ally Healthcare Staffing team,\n\nCredentialing slows placements.\n\nBest regards,\nSam\n\n${OPT_OUT_EN}\n${OPT_OUT_EN}`,
  signature: "Best regards,\nOutshipAi",
  senderAddress: "1 Main St",
});
ok(finalizedDupes.includes("Credentialing slows placements."), "body survives finalize");
ok((finalizedDupes.match(/Best regards/g) ?? []).length === 1, "old model sign-off is replaced by the canonical one");
ok((finalizedDupes.match(/Reply "no"/g) ?? []).length === 1, "opt-out appears exactly once");
ok(finalizedDupes.endsWith(OPT_OUT_EN), "opt-out is the final line");
ok(!finalizedDupes.includes("Best regards,\nSam"), "the model's old signature is stripped");
const followUpFinal = finalizeColdEmailBody({
  body: "Hi Ally Healthcare Staffing team,\n\nShort note on my earlier email.",
  signature: "Best regards,\nOutshipAi",
  followUp: true,
});
ok(followUpFinal.includes("\n\n--\nPS: I use OutshipAi"), "follow-ups get the plain -- footer");
ok(followUpFinal.endsWith(OPT_OUT_EN), "follow-ups end with the opt-out");
ok(shortFollowUpArc(2, 4).startsWith("ARC — FIRST FOLLOW-UP"), "step 2 is the first follow-up arc");
ok(shortFollowUpArc(4, 4).startsWith("ARC — FINAL NOTE"), "the last step is the final-note arc");

const badIdeas = nichePlaybooks().flatMap((n) =>
  n.subjectIdeas.filter((s) => !isColdSubject(s)).map((s) => `${n.key}: ${s}`)
);
eq(badIdeas, [], "every niche subject idea already follows the 2-4 word lowercase rule");

console.log("");
console.log("personalized subject — <Company> cold outbound, or niche fallback");

eq(subjectCompanyName("Ally Healthcare Staffing"), "Ally Healthcare Staffing", "a real company name is kept");
eq(subjectCompanyName("  Acme\nStaffing  "), "Acme Staffing", "line breaks are normalised");
eq(subjectCompanyName("your company"), "", "placeholder company names are rejected");
eq(subjectCompanyName("info@acme.com"), "", "emails are not company names");
eq(subjectCompanyName("https://acme.com"), "", "URLs are not company names");
eq(personalizedColdSubject("Ally Healthcare Staffing"), "Ally Healthcare Staffing cold outbound", "English personalized subject");
eq(personalizedColdSubject("Ally Healthcare Staffing", true), "Ally Healthcare Staffing تواصل بارد", "Arabic personalized subject keeps the company");
eq(personalizedColdSubject(""), "", "blank company has no personalized subject");
ok(isColdSubject("Ally Healthcare Staffing cold outbound"), "real-case company name passes subject validation");
ok(isColdSubject("Ally Healthcare Staffing تواصل بارد", true), "Arabic personalized subject validates");
ok(!isColdSubject("Ally Healthcare Staffing cold outbound", true), "English suffix is not valid in Arabic mode");
const longSubject = personalizedColdSubject("Northern Metropolitan Healthcare Staffing Collective International");
ok(longSubject.length <= COLD_SUBJECT_MAX_CHARS && isColdSubject(longSubject), "long company names stay within the subject limit");
eq(normalizeColdSubject("Re: Ally Healthcare Staffing Cold Outbound"), "Ally Healthcare Staffing cold outbound", "a thread prefix is stripped and personalized suffix canonicalized");
eq(firstTouchSubject("Ally Healthcare Staffing", { arabic: true, nicheIdeas: ["متابعة التواصل"] }), "Ally Healthcare Staffing تواصل بارد", "firstTouchSubject personalizes in Arabic");
const noCompanySubject = resolveFirstTouchSubject({
  company: "",
  aiSubject: "Acme Corp cold outbound",
  offer: "cold email",
  nicheIdeas: ["clinic hiring outreach"],
  seed: "no-company",
});
ok(noCompanySubject !== "Acme Corp cold outbound" && isColdSubject(noCompanySubject), "a model-invented personalized subject is rejected without a real company");
const fallbackNoCompany = fallbackEmail({
  senderName: "OutshipAi",
  lead: { name: "Ally Healthcare Staffing" },
  offer: cleanOffer,
});
ok(fallbackNoCompany.subject !== "Ally Healthcare Staffing cold outbound" && isColdSubject(fallbackNoCompany.subject), "blank company falls back to a niche subject, not the person's name");
eq(template.subject, "Door No. 3 cold outbound", "the fallback email uses the real company in its subject");
const arabicNamed = sanitizeSubject("", cleanOffer, "Ally Healthcare Staffing", true, ["متابعة التواصل"], []);
eq(arabicNamed, "Ally Healthcare Staffing تواصل بارد", "Arabic subject personalizes with the real company");

console.log("");
console.log("CTA link — booking preferred, website fallback, deterministic line");

eq(normalizeCtaLink("https://cal.com/alex/15min"), "https://cal.com/alex/15min", "a public https link is accepted");
eq(normalizeCtaLink("cal.com/alex/15min"), "https://cal.com/alex/15min", "a missing scheme gets https");
eq(normalizeCtaLink("http://example.com/book"), "http://example.com/book", "http links are accepted");
eq(normalizeCtaLink("javascript:alert(1)"), "", "javascript URLs are rejected");
eq(normalizeCtaLink("https://user:pass@cal.com/x"), "", "credentials in a URL are rejected");
eq(normalizeCtaLink("https://localhost/book"), "", "a host without a dot is rejected");
eq(normalizeCtaLink("not a link"), "", "spaces are rejected");
eq(normalizeCtaLink(""), "", "blank link is empty");
eq(selectCtaLink({ booking_link: "https://cal.com/me/15", website_url: "https://acme.com" }), "https://cal.com/me/15", "booking link wins over website");
eq(selectCtaLink({ booking_link: "javascript:bad", website_url: "https://acme.com" }), "https://acme.com", "an invalid booking link falls back to the website");
eq(selectCtaLink({ booking_link: "", website_url: "" }), "", "no valid link is empty");
eq(coldCtaLine("https://cal.com/me/15"), "Want to take a look? https://cal.com/me/15", "English CTA question plus link");
eq(coldCtaLine("", false), "Want to take a look?", "English CTA without a link is still a plain question");
eq(coldCtaLine("https://cal.com/me/15", true), "هل ترغب في إلقاء نظرة؟ https://cal.com/me/15", "Arabic CTA question plus link");

const baseBody = "Hi Door No. 3 team,\n\nA truthful niche pain.\n\nWhat we do with a free sample.\n\nI'll send the flat monthly price on reply.";
const withCta = finalizeColdEmailBody({
  body: baseBody,
  signature: "Best regards,\nOutshipAi",
  ctaLink: "https://cal.com/me/15",
});
ok(withCta.includes("flat monthly price on reply.\n\nWant to take a look? https://cal.com/me/15\n\nBest regards,\nOutshipAi"), "CTA line with the booking link is appended before the signature");
ok(withCta.endsWith(OPT_OUT_EN), "the opt-out stays last after the CTA");
const noLinkCta = finalizeColdEmailBody({ body: baseBody, signature: "Best regards,\nOutshipAi" });
ok(noLinkCta.includes("flat monthly price on reply.\n\nWant to take a look?\n\nBest regards"), "no link still appends the plain CTA question");
const replacedCta = finalizeColdEmailBody({
  body: `${baseBody}\n\nWant to take a look? https://evil.example\n\nCan I send more?`,
  signature: "Best regards,\nOutshipAi",
  ctaLink: "https://cal.com/me/15",
});
ok(!replacedCta.includes("evil.example") && !replacedCta.includes("Can I send more?"), "model-written link and trailing question are removed");
ok((replacedCta.match(/Want to take a look\?/g) ?? []).length === 1, "exactly one deterministic CTA question");
ok(replacedCta.includes("Want to take a look? https://cal.com/me/15"), "the deterministic link is the only link");
const inlineUrl = finalizeColdEmailBody({
  body: "Hi Door No. 3 team,\n\nPain with https://evil.example in it.\n\nWhat we do.\n\nPrice on reply.",
  signature: "Best regards,\nOutshipAi",
  ctaLink: "https://acme.com",
});
ok(!inlineUrl.includes("evil.example") && inlineUrl.includes("What we do."), "a model line containing a URL is dropped");
const followUpNoCta = finalizeColdEmailBody({
  body: "Hi Door No. 3 team,\n\nShort note on my earlier email.",
  signature: "Best regards,\nOutshipAi",
  followUp: true,
  ctaLink: "https://cal.com/me/15",
});
ok(!followUpNoCta.includes("cal.com") && !followUpNoCta.includes("Want to take a look?"), "follow-ups stay link-free and skip the CTA");
const arabicCtaFinal = finalizeColdEmailBody({
  body: "السلام عليكم فريق Ally Healthcare Staffing،\n\nجملة ألم صادقة.\n\nما نقوم به مع نموذج مجاني.",
  signature: "مع التحية،\nOutshipAi",
  arabic: true,
  ctaLink: "https://cal.com/me/15",
});
ok(arabicCtaFinal.includes("هل ترغب في إلقاء نظرة؟ https://cal.com/me/15"), "Arabic CTA line is appended");
ok(arabicCtaFinal.endsWith(OPT_OUT_AR), "Arabic opt-out remains last");

console.log("");
console.log("opt-out — a plain 'no' stops everything, in English and Arabic");

ok(isPlainOptOutReply("no"), "a plain 'no' is an opt-out");
ok(isPlainOptOutReply("No thanks"), "'no thanks' is an opt-out");
ok(isPlainOptOutReply("Not interested, thanks."), "'not interested' is an opt-out");
ok(isPlainOptOutReply("unsubscribe"), "'unsubscribe' is an opt-out");
ok(isPlainOptOutReply("please remove me"), "'please remove me' is an opt-out");
ok(isPlainOptOutReply("لا"), "Arabic 'لا' is an opt-out");
ok(isPlainOptOutReply("غير مهتم"), "Arabic 'not interested' is an opt-out");
ok(isOptOutMessage("أوقفوا الرسائل"), "Arabic 'stop the messages' is an opt-out");
ok(isOptOutMessage("No"), "the full opt-out check catches 'No'");
ok(isOptOutMessage("Stop emailing me"), "the full opt-out check catches existing vocabulary");
ok(!isPlainOptOutReply("No, I'm interested — send the sample"), "a continued-interest reply is never suppressed");
ok(!isPlainOptOutReply("Not interested in X? Actually tell me more about pricing."), "a longer reply is left to the classifier");
ok(!isPlainOptOutReply("Reply \"no\" if you'd rather not hear from me."), "our own opt-out footer is not a lead opt-out");
ok(!isOptOutMessage("> On Mon, Sam wrote:\n> Reply \"no\" if you'd rather not hear from me."), "quoted history alone cannot trigger suppression");
ok(!isOptOutMessage(""), "empty text is not an opt-out");

console.log("");
console.log("CTA exemption — the honest sample ask is not blocked for lacking a fact");

const ctaFacts: Fact[] = factsFromLead({
  name: "Ally Healthcare Staffing",
  company: "Ally Healthcare Staffing",
  city: "Macon",
});
const ctaBody = "Hi Ally Healthcare Staffing team,\n\nCredentialing slows placements.\n\nWe write and send the cold email and handle the follow-ups. Reply \"sample\" and I'll send a free sample sequence written for Ally Healthcare Staffing. If useful, I'll send the flat monthly price.";
const ctaOut = guardDraft(
  JSON.stringify({ subject: "staffing desk followups", draft: ctaBody, claims: [] }),
  ctaFacts,
  {
    lenient: true,
    anchors: ["Ally Healthcare Staffing", "Macon"],
    greeting: "Hi Ally Healthcare Staffing team,",
  },
);
ok(
  ctaOut.content.includes('Reply "sample" and I\'ll send a free sample sequence written for Ally Healthcare Staffing.'),
  "a reply-ask naming the lead is kept without a citation",
);
ok(!ctaOut.content.includes("5 clinics"), "the CTA exemption does not smuggle promises");
const inventedCta = enforceClaims(
  'Reply "sample" and I\'ll send 5 clinics hiring nurses this week.',
  [],
  [],
  { lenient: true },
);
ok(inventedCta.blocked.length === 1, "a reply-ask with a number/promise is still blocked");

console.log("");
if (failures.length) {
  console.log(`${failures.length} FAILED, ${passed} passed`);
  for (const f of failures) console.log(` - ${f}`);
  Deno.exit(1);
}
console.log(`all ${passed} assertions passed`);
