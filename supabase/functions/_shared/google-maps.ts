// Google Maps Places API (New) lead finder — finds businesses + enriches their websites for emails.
// Field masks are deliberately kept at the Pro SKU: `rating` and
// `userRatingCount` are Enterprise fields and drop the monthly no-cost cap from
// 5,000 to 1,000 calls (global pricing) for a signal the writer barely needs.
// The 120/day app budget (~3,720/month) fits inside both the global Pro cap and
// the India Pro cap (35,000). Never add `rating` back to a mask here.
// https://developers.google.com/maps/documentation/places/web-service/text-search

import { enrichWebsiteEmails } from "./website-email-enrichment.ts";
import { sampleMetros, type Metro } from "./areas.ts";

async function pMap<T, R>(items: T[], width: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export interface GoogleMapsLead {
  name: string;
  email: string;
  company: string;
  job_title: string;
  country: string;
  city: string;
  website: string;
  phone: string;
  address: string;
  rating: number | null;
  source: string;
  category: string;
  place_id: string;
  email_source?: string;
  email_source_url?: string;
}

// Places API (New) response types
interface NewTextSearchResponse {
  places?: Array<{
    id: string;
    displayName?: { text: string; languageCode: string };
    websiteUri?: string;
    internationalPhoneNumber?: string;
    formattedAddress?: string;
    countryCode?: string;
    types?: string[];
    primaryType?: string;
  }>;
  nextPageToken?: string;
}

interface NewPlaceDetailsResponse {
  id: string;
  displayName?: { text: string; languageCode: string };
  websiteUri?: string;
  internationalPhoneNumber?: string;
  formattedAddress?: string;
  countryCode?: string;
  types?: string[];
  primaryType?: string;
}

// Map country name to Google Maps region bias
const COUNTRY_REGIONS: Record<string, string> = {
  "united states": "us", usa: "us", us: "us", america: "us",
  "united kingdom": "gb", uk: "gb", england: "gb", scotland: "gb",
  canada: "ca", australia: "au", india: "in", germany: "de",
  france: "fr", spain: "es", italy: "it", netherlands: "nl",
  brazil: "br", mexico: "mx", "south africa": "za", nigeria: "ng",
  uae: "ae", emirates: "ae", "united arab emirates": "ae", dubai: "ae",
  "saudi arabia": "sa", ksa: "sa", singapore: "sg",
  malaysia: "my", philippines: "ph", pakistan: "pk", egypt: "eg",
  turkey: "tr", poland: "pl", sweden: "se", norway: "no", denmark: "dk",
  japan: "jp", "south korea": "kr", china: "cn", thailand: "th",
  indonesia: "id", vietnam: "vn", colombia: "co", argentina: "ar",
  chile: "cl", peru: "pe", portugal: "pt", ireland: "ie", belgium: "be",
  austria: "at", switzerland: "ch", finland: "fi", "new zealand": "nz",
  israel: "il", qatar: "qa", kuwait: "kw", bahrain: "bh", oman: "om",
  morocco: "ma", tunisia: "tn", jordan: "jo", lebanon: "lb", "hong kong": "hk",
};

// Pretty-print a Google Maps place type: "dentist" -> "Dentist", "health_care" -> "Health Care"
//
// Google's generic buckets are not a category. When Maps cannot classify a
// business it returns primaryType "service" (or point_of_interest /
// establishment), and the writer then had exactly one fact about the lead:
// "11thAgency is a Service company in Austin." That reached real inboxes.
// Prefer the first specific type; if there is none, say nothing.
const GENERIC_PLACE_TYPES = new Set([
  "service",
  "point_of_interest",
  "establishment",
  "local_business",
  "store",
  "premise",
  "subpremise",
  "organization",
  "political",
]);

export function formatCategory(types: string[] | undefined, primaryType?: string): string {
  const candidates = [primaryType, ...(types ?? [])].filter((t): t is string => !!t);
  const specific = candidates.find((t) => !GENERIC_PLACE_TYPES.has(t));
  if (!specific) return "";
  return specific.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// Google writes an address as comma parts and drops the country when it was
// not asked for one:
//   "25 E Washington St Ste 1921, Chicago, IL 60602, USA" -> Chicago / USA
//   "2501 E 11th St, Austin, TX 78702"                    -> Austin  / USA
//   "12 High St, Birmingham B3 1QS, UK"                  -> Birmingham / UK
// The old version assumed the four-part shape, so every address without a
// country put the street in `city` and "tx 78702" in `country`. `city` is fed
// to the writer as a lead fact, so that bug reached the emails themselves.
const US_STATE_ZIP = /^[A-Z]{2}\s+\d{5}(?:-\d{4})?$/i;
const US_ZIP = /^\d{5}(?:-\d{4})?$/;
const CA_POSTAL = /^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i;
const UK_POSTAL = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
// "Karnataka 560001" — a region name followed by India's six-digit PIN.
const REGION_PIN = /^\S.*\s\d{6}$/;

/** A part that is, or ends with, a postcode. Google glues the postcode onto
 *  the city for the UK ("Birmingham B3 1QS"), so the city can come back with
 *  it. Returns null when the part carries no postcode. */
function fromPostal(part: string): { city: string; country: string } | null {
  const p = part.trim();
  if (!p) return null;
  if (US_STATE_ZIP.test(p) || US_ZIP.test(p)) return { city: "", country: "USA" };
  if (CA_POSTAL.test(p)) return { city: "", country: "Canada" };
  if (UK_POSTAL.test(p)) return { city: "", country: "UK" };
  if (REGION_PIN.test(p)) return { city: "", country: "India" };
  const glued = p.match(/^(.*\S)\s+[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i);
  return glued ? { city: glued[1], country: "UK" } : null;
}

function isCountryName(part: string): boolean {
  const p = part.trim().toLowerCase();
  return p === "united states of america" || COUNTRY_REGIONS[p] !== undefined;
}

// Parse city and country from Google's formattedAddress
export function parseCityCountry(formattedAddress: string | undefined, fallbackCountry: string): { city: string; country: string } {
  if (!formattedAddress) return { city: "", country: fallbackCountry };
  const parts = formattedAddress.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) return { city: "", country: fallbackCountry };

  const tail = parts[parts.length - 1];
  const tailPostal = fromPostal(tail);
  if (tailPostal) {
    // "…, Austin, TX 78702" — postcode last, so the city sits before it.
    return { city: tailPostal.city || parts[parts.length - 2] || "", country: tailPostal.country };
  }

  if (parts.length >= 3) {
    const middle = fromPostal(parts[parts.length - 2]);
    if (middle || isCountryName(tail)) {
      // "…, Chicago, IL 60602, USA" | "…, Austin, USA" | "…, Birmingham B3 1QS, UK"
      const city = middle ? (middle.city || parts[parts.length - 3] || "") : parts[parts.length - 2];
      return { city, country: tail || fallbackCountry };
    }
  }

  if (parts.length >= 3) {
    // Unrecognised country and no postcode: keep the old four-part reading.
    return { city: parts[parts.length - 3], country: tail || fallbackCountry };
  }
  return { city: parts[0], country: fallbackCountry };
}

export function isGoogleMapsAvailable(): boolean {
  return !!Deno.env.get("GOOGLE_MAPS_API_KEY");
}

export interface SearchRegionSpec {
  query: string;
  cap: number;
}

export interface SearchResult {
  leads: GoogleMapsLead[];
  quotaHit: boolean;
  // Number of Google API calls actually made (Text Search pages + Place
  // Details). Callers record this into the daily budget (search-budget.ts).
  apiCalls: number;
}

export async function searchGoogleMaps(
  jobTitle: string,
  country: string,
  limit: number,
  location?: string,
  extraPhrases?: string[],
  extraAreas?: SearchRegionSpec[],
  enrichmentBudget?: number,
  enrich: boolean | number = true,
): Promise<SearchResult> {
  const apiKey = Deno.env.get("GOOGLE_MAPS_API_KEY");
  if (!apiKey) return { leads: [], quotaHit: false, apiCalls: 0 };

  const region = COUNTRY_REGIONS[String(country ?? "").toLowerCase().trim()];
  const phrases = [jobTitle, ...(extraPhrases ?? []).filter((p) => String(p).trim().toLowerCase() !== jobTitle.toLowerCase())]
    .slice(0, 3);
  const budget = enrichmentBudget ?? Math.max(limit, 25) * 2;

  // `enrich` may be true (crawl every site), false (crawl none), or a number =
  // the max number of websites to crawl inline. A numeric cap keeps the live
  // request under the worker's CPU limit (HTTP 546): the businesses beyond the
  // cap are still returned, just email-less, and filled in later by the
  // background website-crawl job.
  const enrichCap = enrich === true
    ? Number.POSITIVE_INFINITY
    : enrich === false
    ? 0
    : Math.max(0, Math.floor(enrich));

  // Prefer explicit areas (AI-suggested), then the typed location, then sampled
  // metros so country-wide searches vary between requests.
  const regions: SearchRegionSpec[] = extraAreas && extraAreas.length > 0
    ? extraAreas
    : location
    ? [{ query: String(location), cap: limit }]
    : sampleMetros(country, 4).map((m) => ({ query: m.query, cap: Math.max(5, Math.ceil(limit / 4)) }));

  const seenEmails = new Set<string>();
  const seenPlaceIds = new Set<string>();
  const shared = { set: seenEmails, seenPlaceIds, enrichmentsUsed: 0, quotaHit: false, apiCalls: 0, enrichCap };
  const leads: GoogleMapsLead[] = [];

  for (const r of regions) {
    if (leads.length >= limit || shared.enrichmentsUsed >= budget || shared.quotaHit) break;
    const subLeads = await searchRegion(
      apiKey, phrases, region, limit - leads.length, r.cap, shared, () => shared.enrichmentsUsed++, budget, r.query, 8_000,
    );
    leads.push(...subLeads);
  }

  return { leads, quotaHit: shared.quotaHit, apiCalls: shared.apiCalls };
}

async function searchRegion(
  apiKey: string,
  phrases: string[],
  region: string | undefined,
  limit: number,
  perRegionCap: number,
  shared: { set: Set<string>; seenPlaceIds: Set<string>; enrichmentsUsed: number; quotaHit: boolean; apiCalls: number; enrichCap: number },
  bumpEnrich: () => void,
  budget: number,
  where: string,
  pageDelayMs: number,
): Promise<GoogleMapsLead[]> {
  const leads: GoogleMapsLead[] = [];

  // Step 1: Text Search via Places API (New)
  // Note: places.countryCode is NOT supported by Text Search and causes HTTP 400 INVALID_ARGUMENT.
  // Pro fields only (websiteUri/phone/types) — `rating` would bill the whole
  // call at the Enterprise SKU (1,000 free/month global instead of 5,000).
  const fieldMask = "places.id,places.displayName,places.websiteUri,places.internationalPhoneNumber,places.formattedAddress,places.types,places.primaryType,nextPageToken";

  for (const phrase of phrases) {
    if (leads.length >= limit || leads.length >= perRegionCap || shared.enrichmentsUsed >= budget || shared.quotaHit) break;
    const query = `${phrase} in ${where}`;
    let pageToken: string | undefined;
    let pagesFetched = 0;
    const MAX_PAGES = 2;

    while (leads.length < limit && leads.length < perRegionCap && shared.enrichmentsUsed < budget && !shared.quotaHit && pagesFetched < MAX_PAGES) {
      const body: Record<string, unknown> = {
        textQuery: query,
        maxResultCount: 20,
      };
      if (region) body.regionCode = region;
      if (pageToken) body.pageToken = pageToken;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20_000);

      let data: NewTextSearchResponse;
      try {
        shared.apiCalls++;
        const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": fieldMask,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (res.status === 429) {
          shared.quotaHit = true;
          break;
        }
        if (res.status >= 400) {
          console.error("Places searchText HTTP", res.status, query);
          break;
        }
        data = await res.json();
      } catch {
        break;
      } finally {
        clearTimeout(timer);
      }

      const places = data.places ?? [];
      if (places.length === 0) break;

      // Each candidate consumes enrichment budget; the cheapest useful pass for
      // a candidate is a single enrichment. Dedupe place ids across phrases.
      const room = Math.min(budget - shared.enrichmentsUsed, limit - leads.length, perRegionCap - leads.length);
      if (room <= 0) break;
      type Candidate = {
        place: NonNullable<NewTextSearchResponse["places"]>[number];
        website: string;
        phone: string;
        address: string;
      };
      const resolved = await pMap(places, 6, async (place): Promise<Candidate | null> => {
        if (shared.seenPlaceIds.has(place.id)) return null;
        shared.seenPlaceIds.add(place.id);
        let website = place.websiteUri ?? "";
        let phone = place.internationalPhoneNumber ?? "";
        let address = place.formattedAddress ?? "";
        if (!website) {
          shared.apiCalls++;
          const details = await getPlaceDetailsNew(place.id, apiKey);
          if (details) {
            website = details.websiteUri ?? "";
            phone = details.internationalPhoneNumber ?? phone;
            address = details.formattedAddress ?? address;
          }
        }
        if (!website) return null;
        return { place, website, phone, address };
      });
      const withWebsite = resolved.filter((c): c is NonNullable<typeof c> => c !== null);
      if (withWebsite.length === 0) break;

      // Crawl the allowed candidates in parallel. Sequential crawling made a
      // 25-result search take ~40s; a small width keeps wall time sane while the
      // per-page byte cap keeps CPU under the worker limit. Candidates beyond
      // the live cap (and any with no email) are returned email-less and filled
      // later by website-crawl.
      const allowed = Math.min(
        withWebsite.length,
        Math.max(0, limit - leads.length),
        Math.max(0, perRegionCap - leads.length),
      );
      if (allowed <= 0) break;
      const enrichRoom = Math.min(allowed, Math.max(0, shared.enrichCap - shared.enrichmentsUsed));
      const enriched = await pMap(withWebsite.slice(0, allowed), 4, async (c, i) => {
        const { city, country: parsedCountry } = parseCityCountry(c.address, "");
        const countryName = String(parsedCountry ?? "").toLowerCase();
        const category = formatCategory(c.place.types, c.place.primaryType);

        const base = {
          name: c.place.displayName?.text || "",
          company: c.place.displayName?.text || "",
          // The search phrase is the niche, not a person's title. Storing it
          // here made the writer greet "Hi boutique b2b agencies," — a title is
          // only set when a real contact brings one.
          job_title: "",
          country: countryName,
          city,
          website: c.website,
          phone: c.phone,
          address: c.address,
          // Enterprise field — left null so Places calls stay at the Pro SKU.
          rating: null,
          source: "google-maps",
          category,
          place_id: c.place.id,
        };

        if (i >= enrichRoom) return { ...base, email: "" };

        // Step 3: Enrich website for publicly displayed emails — pick the single
        // best email so one business never floods the list with duplicates.
        bumpEnrich();
        const enrichment = await enrichWebsiteEmails(c.website);
        const best = enrichment.emails
          .filter((e) => !shared.set.has(e.email))
          .sort((a, b) => (b.source_type === "mailto" ? 2 : b.source_type === "text" ? 1 : 0) -
            (a.source_type === "mailto" ? 2 : a.source_type === "text" ? 1 : 0))[0];

        if (best) {
          shared.set.add(best.email);
          return {
            ...base,
            email: best.email,
            // Keep the human the crawl found on the page, so the greeting can
            // address a person instead of the company.
            contact_name: best.person_name ?? null,
            email_source: best.source_type === "mailto" ? "website-mailto" : "website-text",
            email_source_url: best.source_url,
          };
        }
        return { ...base, email: "" };
      });
      leads.push(...enriched);

      pageToken = data.nextPageToken;
      if (!pageToken) break;
      await new Promise((r) => setTimeout(r, pageDelayMs));
      pagesFetched++;
    }
  }

  return leads;
}

// Quick pre-search used by the "best areas" suggester: how many businesses (and
// how many with websites) does Google surface for this niche in one metro, plus
// a review-activity signal so ranking differentiates metros that all saturate
// the 20-result cap.
export async function probeArea(
  apiKey: string,
  jobTitle: string,
  metro: Metro,
  country: string,
): Promise<{ businesses: number; with_websites: number; saturated: boolean; quotaHit: boolean; apiCalls: number }> {
  const region = COUNTRY_REGIONS[String(country ?? "").toLowerCase().trim()];
  // Pro fields only — `rating` / `userRatingCount` are Enterprise SKUs.
  const fieldMask = "places.id,places.displayName,places.websiteUri,nextPageToken";
  const body: Record<string, unknown> = { textQuery: `${jobTitle} in ${metro.query}`, maxResultCount: 20 };
  if (region) body.regionCode = region;
  let quotaHitFlag = false;
  let apiCalls = 0;

  async function searchOnce(withPage2: boolean): Promise<{ data: NewTextSearchResponse; status: number }> {
    apiCalls++;
    const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": fieldMask },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (res.status === 429) {
      quotaHitFlag = true;
      return { data: {}, status: res.status };
    }
    if (res.status >= 400) return { data: {}, status: res.status };
    const data1: NewTextSearchResponse = await res.json();
    if (!withPage2 || !data1.nextPageToken) return { data: data1, status: res.status };
    await new Promise((r) => setTimeout(r, 1200));
    apiCalls++;
    const res2 = await fetch("https://places.googleapis.com/v1/places:searchText", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": fieldMask },
      body: JSON.stringify({ ...body, pageToken: data1.nextPageToken }),
      signal: controller.signal,
    });
    if (res2.status === 429) {
      quotaHitFlag = true;
      return { data: data1, status: 200 };
    }
    if (res2.status >= 400) return { data: data1, status: 200 };
    const data2: NewTextSearchResponse = await res2.json();
    return {
      data: { ...data1, places: [...(data1.places ?? []), ...(data2.places ?? [])], nextPageToken: data2.nextPageToken },
      status: 200,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    let data: NewTextSearchResponse = {};
    let status = 0;
    // Retry once on transient 429/5xx (burst probes trip rate buckets).
    const first = await searchOnce(true);
    if (first.status === 429 || first.status >= 500) {
      await new Promise((r) => setTimeout(r, 800 + Math.random() * 700));
      const retry = await searchOnce(true);
      status = retry.status;
      data = retry.data;
    } else {
      status = first.status;
      data = first.data;
    }
    if (status >= 400 || data.places === undefined) {
      return { businesses: 0, with_websites: 0, saturated: false, quotaHit: quotaHitFlag, apiCalls };
    }
    const places = data.places ?? [];
    return {
      businesses: places.length,
      with_websites: places.filter((p) => !!p.websiteUri).length,
      saturated: !!data.nextPageToken,
      quotaHit: quotaHitFlag,
      apiCalls,
    };
  } catch {
    return { businesses: 0, with_websites: 0, saturated: false, quotaHit: quotaHitFlag, apiCalls };
  } finally {
    clearTimeout(timer);
  }
}

async function getPlaceDetailsNew(
  placeId: string,
  apiKey: string,
): Promise<NewPlaceDetailsResponse | null> {
  // Pro fields only — adding `rating` would bill Place Details as Enterprise.
  const fieldMask = "websiteUri,internationalPhoneNumber,formattedAddress,countryCode";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${placeId}`, {
      headers: {
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": fieldMask,
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
