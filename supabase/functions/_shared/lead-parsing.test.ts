// Lead identity: the two derivations that reach the email itself.
//
// Both bugs this locks down were live when the owner's first US leads were
// imported:
//   * `parseCityCountry` assumed every Google address has a country part, so a
//     three-part US address put the street in `city` and "tx 78702" in
//     `country` — and `city` is fed to the writer as a lead fact.
//   * the search phrase was stored in `job_title`, so the writer was told to
//     address "Living Proof Creative, boutique b2b agencies at Living Proof
//     Creative" and greeted the industry phrase.
//
// Run: deno run --allow-env supabase/functions/_shared/lead-parsing.test.ts
import { formatCategory, parseCityCountry } from "./google-maps.ts";
import { recipientPhrase } from "./fact-writer.ts";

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

console.log("parseCityCountry — Google formattedAddress shapes");
eq(parseCityCountry("2501 E 11th St, Austin, TX 78702", ""), { city: "Austin", country: "USA" }, "US, no country part (the live bug)");
eq(parseCityCountry("25 E Washington St Ste 1921, Chicago, IL 60602, USA", ""), { city: "Chicago", country: "USA" }, "US, four parts");
eq(parseCityCountry("13785 N Hwy 183 Ste 125, Austin, TX 78750, USA", ""), { city: "Austin", country: "USA" }, "US, suite + four parts");
eq(parseCityCountry("Austin, TX 78702", ""), { city: "Austin", country: "USA" }, "US, no street line");
eq(parseCityCountry("12 High St, Birmingham B3 1QS, UK", ""), { city: "Birmingham", country: "UK" }, "UK, postcode glued to city");
eq(parseCityCountry("12 High St, Birmingham B3 1QS", ""), { city: "Birmingham", country: "UK" }, "UK, no country part");
eq(parseCityCountry("Shop 4, Al Wasl Rd, Dubai, United Arab Emirates", ""), { city: "Dubai", country: "United Arab Emirates" }, "UAE, no postcode");
eq(parseCityCountry("12 MG Road, Bengaluru, Karnataka 560001, India", ""), { city: "Bengaluru", country: "India" }, "India, state + PIN");
eq(parseCityCountry("", "Ireland"), { city: "", country: "Ireland" }, "empty address keeps the caller's country");
eq(parseCityCountry(undefined, "Ireland"), { city: "", country: "Ireland" }, "missing address keeps the caller's country");

console.log("\nrecipientPhrase — who the writer addresses");
eq(recipientPhrase("Living Proof Creative", "Living Proof Creative", ""), "the team at Living Proof Creative", "business lead is the team, not a person");
eq(recipientPhrase("Living Proof Creative", "Living Proof Creative", "boutique b2b agencies"), "the team at Living Proof Creative", "a title never turns a business into a person");
eq(recipientPhrase("aleksandra", "Living Proof Creative", "Founder"), "aleksandra, Founder at Living Proof Creative", "a real person keeps their title");
eq(recipientPhrase("Aleksandra", "Living Proof Creative", ""), "Aleksandra at Living Proof Creative", "a person without a title");
eq(recipientPhrase("", "Door No. 3", ""), "the team at Door No. 3", "empty name falls back to the company");
eq(recipientPhrase("Door No. 3", "", ""), "Door No. 3", "no company, no invented phrase");

console.log("formatCategory — Google's generic buckets are not a category");
eq(formatCategory(["service", "point_of_interest", "establishment"], "service"), "", "generic 'service' says nothing about the business");
eq(formatCategory(["marketing_agency", "point_of_interest"], "marketing_agency"), "Marketing Agency", "a specific type is kept");
eq(formatCategory(["service", "point_of_interest", "design_agency"], "service"), "Design Agency", "a specific type later in the list beats the generic primary");
eq(formatCategory([], undefined), "", "no types, no category");

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log("\n" + failures.map((f) => "  " + f).join("\n"));
  Deno.exit(1);
}
