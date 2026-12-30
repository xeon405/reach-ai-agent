// Contact-name derivation: a person-shaped address gives a real first name,
// a role inbox or ambiguous local part never invents one.
//
// Run: deno run supabase/functions/_shared/contact-name.test.ts
import { contactName, firstNameFromEmail } from "./contact-name.ts";
import { factsFromLead, recipientGreeting, recipientPhrase } from "./fact-writer.ts";

let passed = 0;
const failures: string[] = [];
function eq(actual: unknown, expected: unknown, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    passed++;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(`${label} — expected ${e}, got ${a}`);
    console.log(`  FAIL ${label} — expected ${e}, got ${a}`);
  }
}
function ok(cond: boolean, label: string) {
  eq(Boolean(cond), true, label);
}

console.log("firstNameFromEmail — clear person addresses only");

eq(firstNameFromEmail("jon@acme.com"), "Jon", "jon@ becomes Jon");
eq(firstNameFromEmail("Jon@Acme.com"), "Jon", "casing is normalised");
eq(firstNameFromEmail("sarah.chen@acme.com"), "Sarah", "first.last takes the first name");
eq(firstNameFromEmail("sarah_chen@acme.com"), "Sarah", "first_last takes the first name");
eq(firstNameFromEmail("sarah-chen@acme.com"), "Sarah", "first-last takes the first name");
eq(firstNameFromEmail("john123@acme.com"), "John", "trailing digits on a first name are ignored");
eq(firstNameFromEmail("john.doe+tag@acme.com"), "John", "plus addressing is ignored");
eq(firstNameFromEmail("aaron@acme.com"), "Aaron", "common first name resolves");
eq(firstNameFromEmail("mohammed@acme.com"), "Mohammed", "international first names resolve");

eq(firstNameFromEmail("info@acme.com"), "", "info@ is a role inbox");
eq(firstNameFromEmail("sales@acme.com"), "", "sales@ is a role inbox");
eq(firstNameFromEmail("support@acme.com"), "", "support@ is a role inbox");
eq(firstNameFromEmail("hello@acme.com"), "", "hello@ is a role inbox");
eq(firstNameFromEmail("billing@acme.com"), "", "billing@ is a role inbox");
eq(firstNameFromEmail("recruiting@acme.com"), "", "recruiting@ is a role inbox");
eq(firstNameFromEmail("jsolar@acme.com"), "", "an ambiguous single token is not guessed");
eq(firstNameFromEmail("clowe@acme.com"), "", "a surname-like single token is not guessed");
eq(firstNameFromEmail("lopez@acme.com"), "", "a surname is not guessed as a first name");
eq(firstNameFromEmail("dr.smith@acme.com"), "", "a title prefix is not treated as a first name");
eq(firstNameFromEmail("j.smith@acme.com"), "", "a one-letter first initial is not expanded");
eq(firstNameFromEmail("info.team@acme.com"), "", "role words are rejected even in a dotted address");
eq(firstNameFromEmail(""), "", "blank is empty");
eq(firstNameFromEmail("not-an-email"), "", "no @ is empty");
eq(firstNameFromEmail("there"), "", "a bare word is empty");

console.log("contactName — an existing person wins, company names do not");

eq(contactName("Jon", "Acme", "info@acme.com"), "Jon", "an existing person keeps their name");
eq(contactName("", "Acme", "jon@acme.com"), "Jon", "blank name derives from a person-shaped email");
eq(contactName("there", "Acme", "jon@acme.com"), "Jon", "placeholder there derives from the email");
eq(contactName("Acme", "Acme", "sarah.chen@acme.com"), "Sarah", "the company stored as the name is replaced by the person");
eq(contactName("ACME", "acme", "sarah.chen@acme.com"), "Sarah", "company comparison is case-insensitive");
eq(contactName("Acme", "Acme", "info@acme.com"), "", "a role inbox does not invent a person");
eq(contactName("", "Acme", "info@acme.com"), "", "a role inbox with no name stays blank");
eq(contactName("", "Acme", "jsolar@acme.com"), "", "an ambiguous local part stays blank");
eq(contactName("unknown", "Acme", "jon@acme.com"), "Jon", "placeholder unknown derives from the email");

console.log("integration — greetings, prompt labels and facts");

eq(recipientGreeting("", "Acme", false, "jon@acme.com"), "Hi Jon,", "email-derived greeting");
eq(recipientGreeting("", "Acme", false, "info@acme.com"), "Hi Acme team,", "role inbox greeting stays honest");
eq(recipientGreeting("Acme", "Acme", false, "sarah.chen@acme.com"), "Hi Sarah,", "company stored as name still greets the person");
eq(recipientGreeting("", "Acme", true, "jon@acme.com"), "السلام عليكم Jon،", "Arabic greeting uses the derived first name");
eq(recipientGreeting("", "Acme", true, "info@acme.com"), "السلام عليكم فريق Acme،", "Arabic role inbox greets the team");

eq(recipientPhrase("", "Acme", "", "jon@acme.com"), "Jon at Acme", "prompt recipient phrase uses the derived person");
eq(recipientPhrase("", "Acme", "", "info@acme.com"), "the team at Acme", "prompt recipient phrase stays a team for role inboxes");

const derivedFact = factsFromLead({ company: "Acme", email: "jon@acme.com" });
eq(derivedFact.find((f) => f.kind === "name")?.value, "Jon", "facts carry the derived name");
const roleFact = factsFromLead({ company: "Acme", email: "info@acme.com" });
eq(roleFact.some((f) => f.kind === "name"), false, "a role inbox creates no person fact");
const companyFact = factsFromLead({ name: "Acme", company: "Acme", email: "sarah.chen@acme.com" });
eq(companyFact.find((f) => f.kind === "name")?.value, "Sarah", "a company stored as name is replaced by the person");

const out = factsFromLead({ company: "Acme", email: "jon@acme.com" });
ok(out.some((f) => f.kind === "name" && f.value === "Jon"), "derived name is a first-class fact");

console.log("");
if (failures.length) {
  console.log(`${failures.length} FAILED, ${passed} passed`);
  for (const f of failures) console.log(` - ${f}`);
  Deno.exit(1);
}
console.log(`all ${passed} assertions passed`);
