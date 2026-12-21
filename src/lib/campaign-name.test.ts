// Automatic campaign naming. Run: `deno run src/lib/campaign-name.test.ts`
import {
  suggestCampaignName,
  suggestCampaignNameFromLeads,
  uniqueCampaignName,
} from "./campaign-name.ts";
import * as shared from "../../supabase/functions/_shared/campaign-name.ts";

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
    console.log(`  FAIL ${label}: expected ${e}, got ${a}`);
  }
}

const NOW = new Date("2026-12-21T12:00:00Z");

// explicit niche + place
eq(
  suggestCampaignName({
    niche: "healthcare staffing agency",
    city: "Austin, TX",
    country: "United States",
    now: NOW,
  }),
  "Healthcare Staffing Agency - Austin - Dec 2026",
  "explicit niche and city, state stripped from city",
);
eq(
  suggestCampaignName({
    niche: "healthcare staffing agency",
    country: "United States",
    now: NOW,
  }),
  "Healthcare Staffing Agency - US - Dec 2026",
  "explicit niche + country alias shortened",
);
eq(
  suggestCampaignName({ country: "United States", now: NOW }),
  "US Outreach - Dec 2026",
  "country only falls back to Outreach",
);
eq(
  suggestCampaignName({ now: NOW }),
  "New Campaign - Dec 2026",
  "no context still produces a usable name",
);
eq(
  suggestCampaignName({ niche: "it services", country: "uk", now: NOW }),
  "IT Services - UK - Dec 2026",
  "acronyms and UK alias handled",
);

// niche inferred from company names (the real healthcare-staffing pattern)
const HEALTHCARE_COMPANIES = [
  "NurseEra Medical Staffing, LLC",
  "Asa Healthcare Staffing",
  "NOW Healthcare Recruiting",
  "Ally Healthcare Staffing",
  "Alpha Medical Staffing",
  "Edgeford Healthcare",
  "Vanguard Healthcare Staffing",
];
eq(
  suggestCampaignName({
    country: "United States",
    companies: HEALTHCARE_COMPANIES,
    now: NOW,
  }),
  "Healthcare Staffing - US - Dec 2026",
  "shared tokens across company names become the niche",
);

// categories win over company-name inference when they are a majority
eq(
  suggestCampaignName({
    country: "United States",
    categories: ["Dentists", "Dentists", "Plumbers"],
    companies: HEALTHCARE_COMPANIES,
    now: NOW,
  }),
  "Dentists - US - Dec 2026",
  "majority category names the campaign",
);
eq(
  suggestCampaignName({
    country: "United States",
    categories: ["Dentists", "Plumbers"],
    companies: HEALTHCARE_COMPANIES,
    now: NOW,
  }),
  "Healthcare Staffing - US - Dec 2026",
  "no category majority falls back to company inference",
);

// from actual imported leads: nationwide batch names country, not a random city
const LEADS = [
  {
    company: "NurseEra Medical Staffing, LLC",
    category: null,
    city: "Dallas",
    country: "United States",
  },
  { company: "Asa Healthcare Staffing", category: null, city: "Tampa", country: "United States" },
  {
    company: "NOW Healthcare Recruiting",
    category: null,
    city: "Scottsdale",
    country: "United States",
  },
  { company: "Ally Healthcare Staffing", category: null, city: "Dallas", country: "United States" },
  { company: "Alpha Medical Staffing", category: null, city: "Houston", country: "United States" },
];
eq(
  suggestCampaignNameFromLeads(LEADS, { now: NOW }),
  "Healthcare Staffing - US - Dec 2026",
  "nationwide leads omit a non-dominant city",
);
const SAME_CITY_LEADS = LEADS.map((l) => ({ ...l, city: "Austin" }));
eq(
  suggestCampaignNameFromLeads(SAME_CITY_LEADS, { now: NOW }),
  "Healthcare Staffing - Austin - Dec 2026",
  "a dominant city is used in the name",
);
eq(
  suggestCampaignNameFromLeads([], { now: NOW }),
  "New Campaign - Dec 2026",
  "no leads still produces a dated name",
);
eq(
  suggestCampaignNameFromLeads(LEADS, {
    niche: "nurse recruiting",
    city: "Denver",
    country: "USA",
    now: NOW,
  }),
  "Nurse Recruiting - Denver - Dec 2026",
  "explicit overrides win over inferred audience",
);

// collisions are suffix-numbered, case-insensitively
const BASE = "Dentists - US - Dec 2026";
eq(uniqueCampaignName(BASE, []), BASE, "unused name is unchanged");
eq(uniqueCampaignName(BASE, [BASE]), `${BASE} 2`, "collision gets a numeric suffix");
eq(
  uniqueCampaignName(BASE, [BASE.toLowerCase(), `${BASE} 2`]),
  `${BASE} 3`,
  "multiple collisions keep incrementing",
);
eq(
  suggestCampaignName({
    niche: "dentists",
    country: "US",
    existingNames: [BASE, `${BASE} 2`],
    now: NOW,
  }),
  `${BASE} 3`,
  "suggestCampaignName itself avoids existing campaign names",
);

// frontend and edge copies must stay identical in behaviour
const parityCases = [
  { niche: "healthcare staffing agency", city: "Austin, TX", country: "United States" },
  { companies: HEALTHCARE_COMPANIES, country: "United States" },
  { categories: ["Dentists", "Dentists"], companies: HEALTHCARE_COMPANIES, country: "USA" },
  { country: "United Kingdom" },
  {},
];
for (const [i, opts] of parityCases.entries()) {
  const fe = suggestCampaignName({ ...opts, now: NOW });
  const edge = shared.suggestCampaignName({ ...opts, now: NOW, existingNames: [] });
  eq(fe, edge, `frontend/edge parity case ${i + 1}`);
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.error(failures.join("\n"));
  throw new Error(`${failures.length} campaign-name assertion(s) failed`);
}
