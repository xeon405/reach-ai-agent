// CSV import helpers for the Contacts page.
//
// A scraped directory is comma-separated with quoted fields, so splitting on
// "," silently corrupts every row whose address contains a comma. A scraped
// row also tends to arrive with a website and no email, which used to be
// rejected outright. Both are pure functions so they can be tested without a
// browser.

export type CsvRow = Record<string, string>;

/** Smallest correct CSV parser: quotes, doubled quotes, CRLF, trailing newline. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

export const COLUMN_ALIASES: Record<string, string[]> = {
  email: ["email", "email address", "e-mail", "e mail", "mail", "work email"],
  name: ["name", "full name", "contact name", "contact", "person", "owner", "founder"],
  company: [
    "company", "company name", "organization", "organisation", "business",
    "business name", "account",
  ],
  website: ["website", "web site", "web", "url", "site", "domain", "website url", "homepage", "link"],
  job_title: ["job title", "title", "position", "role", "designation"],
  country: ["country", "nation", "country name", "country code", "country/region"],
  state: ["state", "state/province", "state or province", "province", "region", "state/region"],
  city: ["city", "town"],
  postal: ["postal code", "postcode", "zip", "zip code", "zipcode", "zip/postal code", "postal", "pincode", "pin code"],
  address: ["address", "street address", "full address", "business address", "street"],
  location: ["location", "place", "area"],
  phone: ["phone", "phone number", "telephone", "mobile", "tel"],
  campaign_id: ["campaign_id", "campaign"],
};

/** "Acme Ltd" -> null. "acme.com/about" -> "https://acme.com". */
export function normalizeWebsite(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  // "sarah@acme.com" inside a website column would otherwise parse as a URL
  // with userinfo and resolve to acme.com — crawl the wrong thing quietly.
  if (/[\s@]/.test(value)) return null;
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value.replace(/^\/+/, "")}`;
  try {
    const url = new URL(withScheme);
    if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(url.hostname)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** First non-empty value for any known heading of `key`. */
export function cell(row: CsvRow, key: keyof typeof COLUMN_ALIASES): string {
  for (const alias of COLUMN_ALIASES[key]) {
    const value = row[alias];
    if (value && value.trim()) return value.trim();
  }
  return "";
}

/** Header row -> lower-case headings, with any UTF-8 BOM removed. */
export function headerRow(table: string[][]): string[] {
  return (table[0] ?? []).map((h) => h.replace(/^\uFEFF/, "").replace(/"/g, "").trim().toLowerCase());
}

/** Data rows keyed by heading. */
export function dataRows(table: string[][], headers: string[]): CsvRow[] {
  return table.slice(1).map((vals) => {
    const obj: CsvRow = {};
    headers.forEach((h, i) => {
      obj[h] = (vals[i] ?? "").trim();
    });
    return obj;
  });
}
