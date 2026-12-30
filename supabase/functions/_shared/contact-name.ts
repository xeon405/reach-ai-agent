// ============================================================
// CONTACT NAME — derive a trustworthy greeting name from the address.
//
// Lead Finder often finds a real person's address (jon@..., sarah.chen@...)
// but the website does not print their name next to it, so `lead.name` stayed
// empty and the greeting fell back to "Hi Company team,". We use the address
// only when the person is clear:
//   * first.last / first_last / first-last -> first name
//   * a single token that is a common first name -> that name
// Role inboxes (info@, sales@, hello@) and ambiguous tokens (jsolar@, clowe@)
// return nothing, so the caller keeps the honest "Hi Company team," greeting
// instead of inventing a wrong first name.
//
// Pure TS. No imports, no network, no Deno globals.
// ============================================================

const ROLE_LOCAL_PARTS = new Set([
  "info", "sales", "support", "contact", "contacts", "hello", "hi", "hey", "admin",
  "office", "team", "company", "agency", "studio", "design", "creative", "marketing",
  "media", "digital", "web", "website", "email", "mail", "blog", "news", "enquiries",
  "enquiry", "privacy", "policy", "terms", "careers", "career", "jobs", "job", "press",
  "billing", "accounts", "account", "service", "services", "help", "helpdesk", "orders",
  "order", "booking", "bookings", "membership", "subscriptions", "subscribe", "newsletter",
  "editor", "legal", "partners", "partner", "general", "reception", "about", "meet",
  "our", "us", "we", "the", "and", "no", "reply", "noreply", "no-reply", "donotreply",
  "do-not-reply", "mailer", "daemon", "webmaster", "postmaster", "hostmaster", "abuse",
  "security", "root", "ops", "dev", "hr", "pr", "cs", "ir", "it", "finance", "payroll",
  "recruiting", "recruitment", "talent", "hiring", "staffing", "clinic", "officeadmin",
  "dr", "mr", "mrs", "ms", "miss", "prof", "rev", "sir", "madam",
]);

/** Common first names across the markets OutshipAi sends to. Deliberately a
 *  first-name list: a single token only becomes a greeting when it is clearly
 *  a person's first name, never a surname or a business word. */
const COMMON_FIRST_NAMES = new Set([
  "aaron", "adam", "adrian", "ahmad", "ahmed", "aiden", "alan", "albert", "alex",
  "alexander", "alexandra", "ali", "alice", "alicia", "allison", "amanda", "amber",
  "amelia", "amir", "amy", "ana", "andrea", "andrew", "angela", "anna", "anthony",
  "antonio", "arjun", "arthur", "ashley", "austin", "ava", "avery", "barbara",
  "beatrice", "ben", "benjamin", "beth", "betty", "beverly", "bill", "billy",
  "blake", "bob", "bonnie", "brad", "brandon", "brenda", "brian", "brittany",
  "bruce", "bryan", "caleb", "camila", "cameron", "carlos", "carmen", "carol",
  "caroline", "carolyn", "catherine", "cathy", "charles", "charlotte", "chen",
  "cheryl", "chloe", "chris", "christina", "christine", "christopher", "cindy",
  "claire", "clara", "claudia", "colin", "connor", "craig", "crystal", "cynthia",
  "dan", "daniel", "daniela", "danny", "david", "dawn", "dean", "deborah", "debra",
  "deepak", "denise", "dennis", "derek", "diana", "diane", "diego", "dmitri",
  "donna", "dorothy", "douglas", "dylan", "edward", "elena", "eli", "elijah",
  "elizabeth", "ella", "ellen", "emily", "emma", "eric", "erica", "erik", "erin",
  "ethan", "eva", "evan", "evelyn", "fatima", "felix", "fiona", "frances", "francis",
  "frank", "gabriel", "gabriela", "gary", "george", "georgia", "gerald", "gloria",
  "grace", "greg", "gregory", "hannah", "harold", "harry", "hassan", "helen",
  "henry", "hieu", "holly", "hope", "howard", "hugo", "ian", "ibrahim", "irene",
  "isaac", "isabel", "isabella", "ivan", "jack", "jackie", "jacob", "jade", "james",
  "jamie", "jane", "janet", "janice", "jason", "javier", "jay", "jean", "jeff",
  "jeffrey", "jenna", "jennifer", "jenny", "jeremy", "jerry", "jesse", "jessica",
  "jill", "jim", "jimmy", "joan", "joanne", "joe", "joel", "john", "johnny", "jon",
  "jonathan", "jordan", "jose", "joseph", "josh", "joshua", "joy", "joyce", "juan",
  "judith", "judy", "julia", "julian", "julie", "justin", "kaitlyn", "karen",
  "kate", "katherine", "kathleen", "kathy", "katie", "kayla", "keith", "kelly",
  "ken", "kenneth", "kevin", "kim", "kimberly", "kiran", "kristen", "kristin",
  "kyle", "laila", "lance", "lara", "larry", "laura", "lauren", "lawrence", "leah",
  "leo", "leon", "leonard", "leslie", "liam", "lily", "linda", "lisa", "logan",
  "louis", "lucas", "lucy", "luis", "luke", "lydia", "maddie", "madison",
  "maggie", "malik", "manuel", "marc", "marco", "marcus", "margaret", "maria",
  "marie", "marilyn", "mario", "marissa", "mark", "martha", "martin", "mary",
  "mason", "matt", "matthew", "maureen", "max", "megan", "meghan", "melanie",
  "melissa", "mia", "michael", "michelle", "miguel", "mike", "mila", "mohamed",
  "mohammad", "mohammed", "molly", "monica", "morgan", "muhammad", "nadia", "nancy",
  "naomi", "natalie", "natasha", "nathan", "neha", "nicholas", "nick", "nicole",
  "nikhil", "noah", "nora", "olivia", "omar", "oscar", "owen", "pablo", "pamela",
  "patricia", "patrick", "paul", "paula", "pedro", "peggy", "penny", "peter",
  "philip", "phillip", "priya", "rachel", "rahul", "raj", "ravi", "ray", "rebecca",
  "regina", "renee", "richard", "rick", "rita", "rob", "robert", "roberto", "robin",
  "roger", "rohit", "rosa", "rose", "rosie", "ross", "roy", "ruby", "russell",
  "ruth", "ryan", "sabrina", "samantha", "samuel", "sandra", "sara", "sarah",
  "sasha", "scott", "sean", "selena", "sergio", "seth", "shannon", "sharon",
  "shawn", "sherry", "shirley", "sophia", "sophie", "spencer", "stacy", "stanley",
  "stefan", "stephanie", "stephen", "steve", "steven", "stuart", "sue", "susan",
  "suzanne", "sydney", "tamara", "tanya", "tara", "ted", "teresa", "terry",
  "theresa", "thomas", "tim", "timothy", "tina", "todd", "tom", "tommy", "tony",
  "tracy", "travis", "trevor", "tricia", "tyler", "valerie", "vanessa", "vera",
  "veronica", "victor", "victoria", "vijay", "vincent", "virginia", "vivek",
  "wanda", "warren", "wayne", "wendy", "wesley", "will", "william", "willie",
  "xavier", "yasmin", "yusuf", "zach", "zachary", "zoe",
]);

function looksLikeNameToken(token: string): boolean {
  return /^[a-z]{2,20}$/.test(token) && !ROLE_LOCAL_PARTS.has(token);
}

function titleCase(token: string): string {
  return token.replace(/(^|[-'])([a-z])/g, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

/** Derive a first name from a person-shaped email address, or "" when the
 *  address does not clearly belong to one person. */
export function firstNameFromEmail(email: unknown): string {
  const raw = String(email ?? "").trim().toLowerCase();
  if (!raw || !raw.includes("@")) return "";
  const local = raw.split("@")[0]?.split("+")[0] ?? "";
  if (!local) return "";
  const parts = local.replace(/\d+$/g, "").split(/[._-]+/).filter(Boolean);
  if (parts.length === 2 && looksLikeNameToken(parts[0]) && looksLikeNameToken(parts[1])) {
    return titleCase(parts[0]);
  }
  if (parts.length === 1 && looksLikeNameToken(parts[0]) && COMMON_FIRST_NAMES.has(parts[0])) {
    return titleCase(parts[0]);
  }
  return "";
}

/** Existing lead name when it names a person, otherwise a clear first name
 *  from the email address, otherwise "". */
export function contactName(name: unknown, company: unknown, email: unknown): string {
  const existing = String(name ?? "").trim();
  const org = String(company ?? "").trim();
  const placeholder = existing.toLowerCase();
  if (
    existing &&
    placeholder !== "there" &&
    placeholder !== "unknown" &&
    (!org || placeholder !== org.toLowerCase())
  ) {
    return existing;
  }
  return firstNameFromEmail(email);
}
