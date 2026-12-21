// Automatic campaign names.
//
// Creating a campaign used to require typing a name by hand, which stalled the
// exact moment a user wanted to turn imported contacts into a campaign. The
// name is now derived from what the campaign is actually about: the niche and
// place (explicitly supplied, or inferred from the contacts) plus the month.
// Kept in step with supabase/functions/_shared/campaign-name.ts — the unit test
// imports both and checks they produce identical output.

export type CampaignLeadSample = {
  company?: string | null;
  category?: string | null;
  city?: string | null;
  country?: string | null;
};

export type CampaignNameOptions = {
  /** Explicit niche, e.g. "healthcare staffing agency". */
  niche?: string | null;
  /** A city or "City, ST" location. */
  city?: string | null;
  /** Country name or code, e.g. "United States" or "UK". */
  country?: string | null;
  /** Company names used to infer a shared niche when none is supplied. */
  companies?: readonly (string | null | undefined)[];
  /** Lead categories used before company names when inferring a niche. */
  categories?: readonly (string | null | undefined)[];
  /** Existing campaign names, so an automatic name never collides. */
  existingNames?: readonly (string | null | undefined)[];
  /** Injectable clock for tests. */
  now?: Date;
};

export type CampaignNameFromLeadsOptions = {
  niche?: string | null;
  city?: string | null;
  country?: string | null;
  existingNames?: readonly (string | null | undefined)[];
  now?: Date;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
  "hr",
  "it",
  "pr",
  "saas",
  "seo",
  "uk",
  "us",
  "usa",
  "uae",
]);

// Words that describe the company as a legal entity, not its niche.
const LEGAL_STOP = new Set([
  "inc",
  "incorporated",
  "llc",
  "ltd",
  "limited",
  "corp",
  "corporation",
  "co",
  "company",
  "group",
  "groups",
  "partner",
  "partners",
  "pllc",
  "pc",
  "pa",
  "plc",
  "llp",
  "gmbh",
  "the",
  "and",
  "of",
  "for",
  "to",
  "in",
  "on",
  "at",
  "by",
  "with",
  "a",
  "an",
]);

function cleanText(value: unknown): string {
  return String(value ?? "")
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

function clipWords(value: string, max: number): string {
  const clean = cleanText(value);
  if (clean.length <= max) return clean;
  const head = clean.slice(0, max);
  const cut = head.lastIndexOf(" ");
  return (cut > max * 0.5 ? head.slice(0, cut) : head).replace(/[\s,;:-]+$/, "").trim();
}

function shortCountry(value: unknown): string {
  const clean = cleanText(value);
  if (!clean) return "";
  const key = clean
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const aliases: Record<string, string> = {
    "united states": "US",
    "united states of america": "US",
    usa: "US",
    us: "US",
    america: "US",
    "united kingdom": "UK",
    uk: "UK",
    "great britain": "UK",
    england: "UK",
    "united arab emirates": "UAE",
    uae: "UAE",
  };
  return aliases[key] ?? prettyLabel(clean);
}

function cityPlace(value: unknown): string {
  const clean = cleanText(value);
  if (!clean) return "";
  const first = clean.split(",")[0].trim();
  return prettyLabel(first);
}

function periodLabel(now: Date): string {
  const month = MONTHS[now.getUTCMonth()] ?? "Jan";
  return `${month} ${now.getUTCFullYear()}`;
}

function mostCommon(
  values: readonly unknown[],
): { value: string; count: number; total: number } | null {
  const counts = new Map<string, { display: string; count: number }>();
  let total = 0;
  for (const raw of values) {
    const display = cleanText(raw);
    if (!display) continue;
    total++;
    const key = display.toLowerCase();
    const hit = counts.get(key);
    if (hit) hit.count++;
    else counts.set(key, { display, count: 1 });
  }
  let best: { display: string; count: number } | null = null;
  for (const row of counts.values()) {
    if (!best || row.count > best.count) best = row;
  }
  if (!best) return null;
  return { value: best.display, count: best.count, total };
}

function deriveNicheFromCategories(
  categories: readonly (string | null | undefined)[],
): string | null {
  const top = mostCommon(categories);
  if (!top) return null;
  // A single lead's category is still a useful name. With several leads, only
  // use a majority category — a lone mismatched row should not name everyone.
  if (top.total > 1 && top.count === 1) return null;
  if (top.count * 2 < top.total) return null;
  return prettyLabel(top.value);
}

function deriveNicheFromCompanies(
  companies: readonly (string | null | undefined)[],
): string | null {
  const names = companies.map(cleanText).filter(Boolean);
  if (names.length < 2) return null;

  const stats = new Map<string, { count: number; posSum: number }>();
  let docsWithTokens = 0;

  for (const name of names) {
    const words =
      name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .match(/[a-z][a-z0-9]+/g) ?? [];
    const seen = new Set<string>();
    let any = false;
    words.forEach((word, index) => {
      if (word.length < 3 || LEGAL_STOP.has(word) || /^\d+$/.test(word)) return;
      if (seen.has(word)) return;
      seen.add(word);
      any = true;
      const hit = stats.get(word) ?? { count: 0, posSum: 0 };
      hit.count++;
      hit.posSum += index;
      stats.set(word, hit);
    });
    if (any) docsWithTokens++;
  }

  if (docsWithTokens < 2) return null;
  const threshold = Math.max(2, Math.ceil(docsWithTokens * 0.3));
  const candidates = [...stats.entries()]
    .filter(([, s]) => s.count >= threshold)
    .map(([word, s]) => ({ word, count: s.count, avgPos: s.posSum / s.count }))
    .sort((a, b) => b.count - a.count || a.avgPos - b.avgPos || a.word.localeCompare(b.word))
    .slice(0, 2);

  if (candidates.length === 0) return null;
  // Reorder the chosen words by where they usually appear in the company name,
  // so "Healthcare Staffing" comes out ahead of "Staffing Healthcare".
  const phrase = candidates
    .sort((a, b) => a.avgPos - b.avgPos || b.count - a.count)
    .map((c) => c.word)
    .join(" ");
  return prettyLabel(phrase);
}

/** Make a name unique against the account's existing campaigns. */
export function uniqueCampaignName(
  base: string,
  existingNames: readonly (string | null | undefined)[] = [],
): string {
  const clean = cleanText(base) || "New Campaign";
  const taken = new Set(existingNames.map((name) => cleanText(name).toLowerCase()).filter(Boolean));
  if (!taken.has(clean.toLowerCase())) return clean;
  for (let n = 2; n < 1000; n++) {
    const next = `${clean} ${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
  return `${clean} ${Date.now()}`;
}

/** Build an automatic campaign name, unique within the account. */
export function suggestCampaignName(options: CampaignNameOptions = {}): string {
  const explicitNiche = cleanText(options.niche);
  const derivedNiche = explicitNiche
    ? null
    : (deriveNicheFromCategories(options.categories ?? []) ??
      deriveNicheFromCompanies(options.companies ?? []));
  const niche = clipWords(prettyLabel(explicitNiche || derivedNiche || ""), 48);
  const place = clipWords(cityPlace(options.city) || shortCountry(options.country), 28);
  const period = periodLabel(options.now ?? new Date());

  let subject: string;
  if (niche && place) subject = `${niche} - ${place}`;
  else if (niche) subject = niche;
  else if (place) subject = `${place} Outreach`;
  else subject = "New Campaign";

  const base = `${subject} - ${period}`;
  return uniqueCampaignName(base, options.existingNames ?? []);
}

/** Build an automatic campaign name from the actual contacts being targeted. */
export function suggestCampaignNameFromLeads(
  leads: readonly CampaignLeadSample[],
  options: CampaignNameFromLeadsOptions = {},
): string {
  const rows = leads ?? [];
  const explicitCountry = cleanText(options.country);
  const explicitCity = cleanText(options.city);
  const explicitNiche = cleanText(options.niche);

  const countries = rows.map((l) => cleanText(l.country)).filter(Boolean);
  const cities = rows.map((l) => cityPlace(l.city)).filter(Boolean);
  const categories = rows.map((l) => cleanText(l.category)).filter(Boolean);
  const companies = rows.map((l) => cleanText(l.company)).filter(Boolean);

  const topCountry = mostCommon(countries);
  const topCity = mostCommon(cities);
  // Only name a city when it actually represents the batch; a mixed nationwide
  // list should be named by country, not by whichever city happened to repeat.
  const dominantCity = topCity && topCity.count / topCity.total >= 0.6 ? topCity.value : "";
  const dominantCountry = topCountry?.value ?? "";

  return suggestCampaignName({
    niche: explicitNiche || undefined,
    city: explicitCity || dominantCity || undefined,
    country: explicitCountry || dominantCountry || undefined,
    categories,
    companies,
    existingNames: options.existingNames,
    now: options.now,
  });
}
