// Niche adaptation: inference precedence, playbook coverage, prompt blocks,
// and the profile filter that keeps stale sender audiences out of the copy.
//
// Run: deno run supabase/functions/_shared/niche.test.ts
import {
  coldEmailProfile,
  inferNiche,
  inferNicheForLead,
  nicheFollowUpBlock,
  nichePlaybooks,
  nichePromptBlock,
} from "./niche.ts";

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
function ok(cond: boolean, label: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(detail ? `${label} — ${detail}` : label);
    console.log(`  FAIL ${label}${detail ? " — " + detail : ""}`);
  }
}

console.log("playbooks — every entry is usable and has content");

const playbooks = nichePlaybooks();
ok(playbooks.length >= 10, "there is a playbook for each major niche family");
ok(playbooks.every((p) => p.key && p.label && p.subjectIdeas.length > 0), "every playbook names itself and suggests subjects");
ok(playbooks.some((p) => p.key === "healthcare_staffing"), "healthcare staffing is a first-class playbook");

console.log("");
console.log("inferNiche — lead signals beat campaign and owner profile");

const healthcare = inferNiche({
  company: "Ally Healthcare Staffing",
  website: "https://allyhealthcarestaffing.com",
  campaignName: "Q1 India",
  profileNiche: "Marketing Agency",
});
eq(healthcare.key, "healthcare_staffing", "a healthcare staffing lead is classified from its own name/domain");
eq(healthcare.source, "lead", "the lead, not the stale profile, is the source");

const medical = inferNiche({
  company: "Alpha Medical Staffing",
  website: "https://alphamedstaffing.com",
  category: "Service",
});
eq(medical.key, "healthcare_staffing", "medical staffing is recognized");
eq(medical.specific, true, "the recognized niche is specific");

const recruiters = inferNiche({
  company: "InSync Healthcare Recruiters",
  website: "https://insyncrecruiters.com",
});
eq(recruiters.key, "healthcare_staffing", "healthcare + recruiters wins over generic staffing");

const locums = inferNiche({ company: "Era Locums", website: "https://eralocums.com" });
eq(locums.key, "healthcare_staffing", "locums is healthcare staffing");

const providerFinder = inferNiche({ company: "The Provider Finder", website: "https://theproviderfinder.com" });
eq(providerFinder.key, "healthcare_staffing", "provider recruitment is healthcare staffing");

const genericStaffing = inferNiche({ company: "SHS Recruitment Partners", website: "https://shsrecruitmentpartners.com" });
eq(genericStaffing.key, "staffing_recruiting", "staffing without a healthcare signal stays general staffing");

const clinic = inferNiche({
  category: "Dental clinic",
  company: "Bright Smile Dental",
  website: "https://brightsmile.example",
});
eq(clinic.key, "healthcare_provider", "a dental clinic is a provider, not a staffing firm");

const marketing = inferNiche({ company: "Living Proof Creative", category: "Marketing agency" });
eq(marketing.key, "marketing_agency", "a marketing agency still maps to the marketing playbook");

const law = inferNiche({ company: "Smith & Jones Law Firm", category: "Law firm" });
eq(law.key, "legal", "a law firm maps to legal");

const insurance = inferNiche({ company: "Health Insurance Agency", category: "Insurance agency" });
eq(insurance.key, "accounting_finance", "health insurance is finance, not healthcare staffing");

console.log("");
console.log("inferNiche — precedence and fallbacks");

const explicit = inferNiche({
  explicitNiche: "SaaS",
  company: "Ally Healthcare Staffing",
  campaignName: "Healthcare Staffing",
});
eq(explicit.key, "saas_tech", "an explicit niche wins over all inferred signals");
eq(explicit.source, "explicit", "source is explicit");

const campaign = inferNiche({
  company: "Annashae",
  website: "https://annashae.com",
  campaignName: "Healthcare Staffing - US - Dec 2026",
});
eq(campaign.key, "healthcare_staffing", "a lead with no signals inherits the campaign niche");
eq(campaign.source, "campaign", "source is campaign");

const campaignTarget = inferNiche({
  company: "Konexus 360",
  campaignTargetIcp: "healthcare staffing agencies",
});
eq(campaignTarget.key, "healthcare_staffing", "campaign target ICP is used when lead data is silent");

const profile = inferNiche({
  company: "Valeo Resources",
  website: "https://valeoresources.com",
  profileNiche: "Boutique healthcare staffing agencies",
});
eq(profile.key, "healthcare_staffing", "owner's chosen autopilot niche is the final specific fallback");
eq(profile.source, "profile", "source is profile");

const fallback = inferNiche({
  company: "Annashae",
  website: "https://annashae.com",
  // Stale profile ICPs are NOT passed by the caller; even if one sneaks in as
  // an unknown field, inference ignores it.
});
eq(fallback.key, "general", "no signal at all stays general");
eq(fallback.specific, false, "general fallback is not specific");

const staleProfileIgnored = inferNicheForLead({
  lead: { company: "Ally Healthcare Staffing", website: "https://allyhealthcarestaffing.com" },
  campaign: { name: "USA", target_icp: null },
  profile: { autopilot_niche: null, target_customer: "Small B2B marketing agencies", icp: { industry: "Marketing Agency" } },
});
eq(staleProfileIgnored.key, "healthcare_staffing", "the saved target_customer/ICP never overrides a healthcare staffing lead");

const derivedCategory = inferNiche({ company: "Acme Widgets", category: "Architecture studio" });
eq(derivedCategory.key, "derived:architecture studio", "an unmatched but named category gets a derived niche label");
eq(derivedCategory.specific, true, "the derived niche is specific");

const genericCategory = inferNiche({ company: "Plain Co", category: "Service" });
eq(genericCategory.key, "general", "a generic category is not treated as a niche");

const weakTitle = inferNiche({ company: "Plain Co", jobTitle: "Marketing Director" });
eq(weakTitle.key, "general", "a job title alone does not define the business's niche");

console.log("");
console.log("the live healthcare batch — the names the owner actually has");

const batch: Array<[string, string]> = [
  ["All HealthCare Staffing, LLC", "https://allhealthcarestaffing.com"],
  ["Ally Healthcare Staffing", "https://allyhealthcarestaffing.com"],
  ["Alpha Medical Staffing", "https://alphamedstaffing.com"],
  ["Asa Healthcare Staffing", "https://asahealthcarestaffing.com"],
  ["BAS Healthcare, Inc", "https://bashealthcare.com"],
  ["Central Health Management", "https://centralhealthmanagement.com"],
  ["Comprehensive Care Connect Staffing", "https://cccmedstaffing.com"],
  ["Cuready Healthcare Staffing", "https://cuready.com"],
  ["Dream Team Medical Staffing Inc.", "https://dreamteammedstaff.com"],
  ["Eclat Healthcare Staffing LLC", "https://ehealthcarestaffing.org"],
  ["Edgeford Healthcare", "https://edgeford.com"],
  ["Elevate Healthcare Consultants", "https://elevatehcc.com"],
  ["Ellsworth Healthcare Staffing", "https://ehstaffing.com"],
  ["Era Locums", "https://eralocums.com"],
  ["Excel Medical Staffing", "https://excelmedstaff.com"],
  ["Hallie's Medical Staffing", "https://halliemedicalstaff.com"],
  ["Honor Providers", "https://honorproviders.com"],
  ["InSync Healthcare Recruiters", "https://insyncrecruiters.com"],
  ["Momentum Healthcare Staffing", "https://momentumhcs.com"],
  ["National Medical Resources", "https://nationalmedicalresources.com"],
  ["Northeast Healthcare Recruitment, Inc.", "https://nehcr.com"],
  ["NOW Healthcare Recruiting", "https://npnow.com"],
  ["NurseEra Medical Staffing, LLC", "https://nurseera.com"],
  ["Pro Health Medical Staffing", "https://phmstaffing.com"],
  ["Protegra Healthcare Staffing", "https://protegrahealthstaff.com"],
  ["Reliant Healthcare Staffing", "https://relianthealthcarestaffing.com"],
  ["Skyline Med Staff, LLC", "https://skylinemedstaff.com"],
  ["Spectrum Healthcare Services, Inc.", "https://spectrumhcs.com"],
  ["SpineSearch LLC", "https://spine-search.com"],
  ["Strelcheck Healthcare Search", "https://strelcheck.com"],
  ["The HealthCare Initiative", "https://thehealthcareinitiative.com"],
  ["The Provider Finder", "https://theproviderfinder.com"],
  ["Trek Physician Solutions, Inc", "https://trekphysician.com"],
  ["United Medical Staffing (UMS)", "https://umstaffing.com"],
  ["Vanguard Healthcare Staffing", "https://vanguardhcstaffing.com"],
  ["WorldWide Medical Staffing", "https://wwmedical.com"],
];
const missed = batch.filter(([company, website]) =>
  inferNiche({ company, website }).key !== "healthcare_staffing"
);
ok(missed.length === 0, `all ${batch.length} named healthcare staffing leads are recognized`, missed.map((m) => m[0]).join(", "));

// The names with no industry clue in the name/domain stay honest instead of
// being forced into the stale marketing-agency profile.
const bayviewCampaign = inferNiche({
  company: "Bayview Consulting",
  website: "https://bayviewconsulting.net",
  campaignName: "Healthcare Staffing - US - Dec 2026",
});
eq(bayviewCampaign.key, "healthcare_staffing", "a weak brand-name match is resolved by the campaign niche");
eq(bayviewCampaign.source, "campaign", "the campaign is the source when it resolves a weak lead match");
for (const [company, website] of [
  ["Annashae", "https://annashae.com"],
  ["Konexus 360", "https://konexus360.com"],
  ["UH Partners", "https://uhpartners.com"],
  ["Valeo Resources", "https://valeoresources.com"],
]) {
  const n = inferNiche({ company, website });
  eq(n.key, "general", `${company} with no campaign context falls back honestly`);
  const withCampaign = inferNiche({ company, website, campaignName: "Healthcare Staffing - US - Dec 2026" });
  eq(withCampaign.key, "healthcare_staffing", `${company} resolves once the campaign names the niche`);
}

console.log("");
console.log("prompt blocks — niche guidance reaches the writer without fake facts");

const block = nichePromptBlock(healthcare);
ok(block.includes("THIS LEAD'S NICHE"), "block has a clear heading");
ok(block.includes("healthcare staffing and recruiting agency"), "block names the niche");
ok(block.includes("Credentialing"), "block carries the niche pain angles");
ok(block.includes("clinicians") && block.includes("facilities"), "block carries the niche vocabulary");
ok(block.includes("Subject reference angles"), "block guides the subject");
ok(
  block.includes("natural 2-6 word subject") && !block.includes("cold outbound"),
  "block points to the natural first-touch subject instead of the old company suffix",
);
ok(block.includes("ignore that for this email"), "lead niche overrides a conflicting saved audience");
ok(block.includes("never present it as something you researched"), "niche background is never framed as research about the lead");
ok(!block.includes("we find businesses"), "the block never teaches discovery language");

const genericBlock = nichePromptBlock(fallback);
ok(genericBlock.includes("Do NOT guess one from the sender's profile"), "generic fallback tells the model not to guess an industry");
ok(!genericBlock.includes("Credentialing"), "generic fallback carries no healthcare wording");

const followBlock = nicheFollowUpBlock(healthcare);
ok(followBlock.includes("keep this follow-up in their world"), "follow-up block keeps the niche context");
ok(followBlock.includes("healthcare staffing and recruiting agency"), "follow-up block names the niche");
eq(nicheFollowUpBlock(fallback), "", "the generic fallback adds no follow-up niche block");

console.log("");
console.log("coldEmailProfile — stale sender audiences are filtered out");

const senderProfile = {
  company: "OutshipAi",
  email_voice: "Short and plain. Good at finding the businesses.",
  target_customer: "Small B2B marketing agencies (5-30 people)",
  autopilot_niche: "marketing agency",
};
const leadProfile = coldEmailProfile(senderProfile, healthcare);
eq(leadProfile.target_customer, null, "the saved ideal customer is omitted");
eq(leadProfile.autopilot_niche, null, "a conflicting saved niche is omitted when the lead niche won");
eq(leadProfile.company, "OutshipAi", "the rest of the profile is untouched");
const profileSourced = coldEmailProfile(senderProfile, profile);
eq(profileSourced.autopilot_niche, "marketing agency", "the saved niche is kept when it is what the niche came from");
eq(profileSourced.target_customer, null, "the saved ideal customer is still omitted");

console.log("");
if (failures.length) {
  console.log(`${failures.length} FAILED, ${passed} passed`);
  for (const f of failures) console.log(` - ${f}`);
  Deno.exit(1);
}
console.log(`all ${passed} assertions passed`);
