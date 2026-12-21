// Country auto-detection for CSV imports.
//
// The bug this locks down: a directory CSV without a filled country column
// imported every row with country = null unless the user picked one country
// by hand for the whole batch. Run: `deno run src/lib/country-infer.test.ts`
import { parseCsv, headerRow, dataRows, cell } from "./csv-import.ts";
import { countryFromCell, inferCountry, normalizeCountryName } from "./country-infer.ts";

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

// explicit country column — normalize aliases/ISO codes to the picker's names
eq(countryFromCell("USA"), "United States", "country cell USA -> United States");
eq(countryFromCell("uk"), "United Kingdom", "country cell uk -> United Kingdom");
eq(countryFromCell("UAE"), "UAE", "country cell UAE stays UAE");
eq(countryFromCell("United States of America"), "United States", "country cell full US name");
eq(countryFromCell("IN"), "India", "country cell IN is India, not Indiana");
eq(countryFromCell("CA"), "Canada", "country cell CA is Canada");
eq(countryFromCell("  N/A "), null, "placeholder country cell is ignored");
eq(countryFromCell("Kosovo"), "Kosovo", "unknown country text is kept as written");
eq(countryFromCell("TX"), "United States", "state fragment in country cell -> United States");
eq(countryFromCell("tx 75001"), "United States", "state + ZIP fragment in country cell");
eq(countryFromCell("Birmingham B3 1QS"), "United Kingdom", "postcode fragment in country cell");
eq(normalizeCountryName("Deutschland"), null, "unrecognized country name returns null");

// state / province column
eq(inferCountry({ state: "TX" }), "United States", "state TX -> United States");
eq(inferCountry({ state: "California" }), "United States", "state California -> United States");
eq(inferCountry({ state: "CA" }), "United States", "state column CA is California");
eq(inferCountry({ state: "Ontario" }), "Canada", "province Ontario -> Canada");
eq(inferCountry({ state: "NSW" }), "Australia", "state NSW -> Australia");
eq(inferCountry({ state: "Dubai" }), "UAE", "emirate Dubai -> UAE");
eq(inferCountry({ state: "Karnataka" }), "India", "Indian state -> India");

// address / location column
eq(
  inferCountry({ address: "123 Main St, Austin, TX 78702" }),
  "United States",
  "US address with state + ZIP",
);
eq(
  inferCountry({ address: "10 Downing St, London SW1A 2AA, UK" }),
  "United Kingdom",
  "UK address with postcode + country",
);
eq(
  inferCountry({ address: "1 Main St, Birmingham B3 1QS" }),
  "United Kingdom",
  "UK postcode without country name",
);
eq(
  inferCountry({ address: "100 King St W, Toronto, ON M5X 1A9" }),
  "Canada",
  "Canadian address with postal code",
);
eq(
  inferCountry({ address: "Level 3, 20 Martin Place, Sydney NSW 2000" }),
  "Australia",
  "Australian address with state + postcode",
);
eq(
  inferCountry({ address: "Plot 5, Mumbai, Maharashtra 400001, India" }),
  "India",
  "Indian address with country",
);
eq(
  inferCountry({ address: "Apt 4B, 12 Main St, Springfield, IL 62704" }),
  "United States",
  "US address state code IL is Illinois",
);
eq(
  inferCountry({ address: "123 Main St Austin TX 78702" }),
  "United States",
  "comma-less US address",
);
eq(
  inferCountry({ address: "221B Baker Street, London, England" }),
  "United Kingdom",
  "England maps to United Kingdom",
);
eq(inferCountry({ location: "Austin, TX" }), "United States", "location column works like address");

// postal code alone
eq(inferCountry({ postal: "SW1A 1AA" }), "United Kingdom", "UK postcode alone");
eq(inferCountry({ postal: "M5V 2T6" }), "Canada", "Canadian postcode alone");
eq(inferCountry({ postal: "TX 78702" }), "United States", "state + ZIP in postal column");
eq(inferCountry({ postal: "78702" }), null, "bare 5-digit ZIP is ambiguous and not guessed");

// city column (and "City, ST" combined)
eq(inferCountry({ city: "Austin" }), "United States", "city Austin -> United States");
eq(inferCountry({ city: "Atlanta" }), "United States", "city Atlanta -> United States");
eq(inferCountry({ city: "Austin, TX" }), "United States", "city with state -> United States");
eq(inferCountry({ city: "Toronto" }), "Canada", "city Toronto -> Canada");
eq(inferCountry({ city: "London" }), "United Kingdom", "city London -> United Kingdom");
eq(inferCountry({ city: "Mumbai" }), "India", "city Mumbai -> India");
eq(inferCountry({ city: "Dubai" }), "UAE", "city Dubai -> UAE");
eq(inferCountry({ city: "Nowhereville" }), null, "unknown city yields null");

// phone country codes
eq(inferCountry({ phone: "+44 20 7946 0958" }), "United Kingdom", "phone +44 -> United Kingdom");
eq(inferCountry({ phone: "+91 98765 43210" }), "India", "phone +91 -> India");
eq(inferCountry({ phone: "+971 50 123 4567" }), "UAE", "phone +971 -> UAE");
eq(inferCountry({ phone: "+353 1 234 5678" }), "Ireland", "phone +353 -> Ireland");
eq(inferCountry({ phone: "+52 55 1234 5678" }), "Mexico", "phone +52 -> Mexico");
eq(
  inferCountry({ phone: "+1 (512) 555-1234" }),
  "United States",
  "phone +1 falls back to United States",
);
eq(
  inferCountry({ phone: "0044 20 7946 0958" }),
  "United Kingdom",
  "phone 00 prefix -> United Kingdom",
);
eq(
  inferCountry({ phone: "+1 416 555 1234", city: "Toronto" }),
  "Canada",
  "city Toronto beats ambiguous +1",
);

// website / email ccTLD
eq(
  inferCountry({ website: "https://acme.co.uk" }),
  "United Kingdom",
  "website .co.uk -> United Kingdom",
);
eq(inferCountry({ website: "www.agency.com.au" }), "Australia", "website .com.au -> Australia");
eq(inferCountry({ email: "hello@clinic.in" }), "India", "email .in -> India");
eq(inferCountry({ website: "https://agency.ca" }), "Canada", "website .ca -> Canada");
eq(inferCountry({ website: "https://acme.com" }), null, "generic .com is not a country signal");
eq(inferCountry({ website: "https://acme.co" }), null, "generic .co is not treated as Colombia");
eq(inferCountry({ website: "https://acme.ai" }), null, "generic .ai is not a country signal");
eq(
  inferCountry({ website: "acme.co.uk", phone: "+1 212 555 1234" }),
  "United Kingdom",
  "website ccTLD beats ambiguous +1",
);

// explicit country beats row inference at the call site, and no signals -> null
eq(inferCountry({}), null, "no signals -> null");

// end-to-end: the same header/cell path leads.tsx uses on an imported CSV
const csv = [
  "company,website,email,phone,address,city,state,zip,country",
  "AnchorPoint Staffing,https://anchorpointstaffing.com,a@anchorpoint.com,,,Boston,MA,,N/A",
  'Maple Care Staffing,https://maplecare.com,,,"100 King St W, Toronto, ON M5X 1A9",,Ontario,,',
  "Care Staff UK,https://carestaff.co.uk,,+44 20 7946 0958,,,,,",
  "Mumbai Recruiters,https://mumbairecruiters.com,,+91 98765 43210,,,,,",
  "USA Agency,https://usaagency.com,,+1 512 555 1234,,Austin,TX,78702,USA",
  "Sydney Clinic,https://sydneyclinic.com.au,,,,Sydney,NSW,2000,",
  "Mystery Co,https://mystery.com,,,,,,,",
].join("\n");
const table = parseCsv(csv);
const headers = headerRow(table);
const rows = dataRows(table, headers);
function resolveCsvRow(row: Record<string, string>) {
  const website = cell(row, "website");
  return (
    countryFromCell(cell(row, "country")) ??
    inferCountry({
      address: cell(row, "address"),
      state: cell(row, "state"),
      city: cell(row, "city"),
      postal: cell(row, "postal"),
      phone: cell(row, "phone"),
      website,
      email: cell(row, "email"),
    }) ??
    null
  );
}
eq(resolveCsvRow(rows[0]), "United States", "CSV row: city + state, placeholder country");
eq(resolveCsvRow(rows[1]), "Canada", "CSV row: Canadian address, blank country");
eq(resolveCsvRow(rows[2]), "United Kingdom", "CSV row: UK phone + .co.uk website");
eq(resolveCsvRow(rows[3]), "India", "CSV row: Indian phone");
eq(resolveCsvRow(rows[4]), "United States", "CSV row: explicit USA normalized");
eq(resolveCsvRow(rows[5]), "Australia", "CSV row: city + state + .com.au");
eq(resolveCsvRow(rows[6]), null, "CSV row: no location data stays unknown");

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  console.error(failures.join("\n"));
  throw new Error(`${failures.length} country-infer assertion(s) failed`);
}
