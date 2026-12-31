// Recipient business-hours + country resolution.
//
// Two bugs made the old per-function check useless:
//   1. `country` is not always a country. Google Maps imports have stored
//      "tx 75001" and "birmingham b3 1qs" there, and "dubai"/"usa"/"uk" are
//      names, not ISO codes. `raw.toUpperCase().slice(0, 2)` turned those into
//      "TX", "BI", "DU" — none of them a timezone, so every lookup fell back to
//      UTC and mail went out at 3 AM for the recipient.
//   2. The old "instant" path skipped the check entirely, then a later hardening
//      pass made every campaign use the window — so the per-campaign "instant"
//      setting silently did nothing. Now "smart" enforces the recipient morning
//      and explicit "instant" bypasses only this window; caps, review mode,
//      quiet hours and eligibility still apply to both.
//
// This module resolves a real ISO code from the lead's country, its address, or
// its email ccTLD, then answers one question: is it 08:00-10:59 where the
// recipient is?

import { COUNTRY_ISO } from "./osm.ts";

// Representative UTC offsets. Countries that span zones use the westernmost
// offset on purpose: 8 AM there is still a civilised hour on the east coast,
// while the reverse (using the east coast) would mail California at 5 AM.
const TZ_OFFSET: Record<string, number> = {
  US: -8, CA: -8, MX: -6,
  GB: 0, IE: 0, PT: 0, GH: 0,
  ES: 1, FR: 1, BE: 1, NL: 1, DE: 1, CH: 1, AT: 1, IT: 1, PL: 1, CZ: 1, HU: 1,
  SE: 1, NO: 1, DK: 1, TN: 1, DZ: 1, MA: 1, NG: 1,
  FI: 2, RO: 2, GR: 2, UA: 2, ZA: 2, EG: 2, IL: 2, LB: 2, PS: 2, LY: 2, SD: 2,
  TR: 3, RU: 3, SA: 3, KW: 3, QA: 3, BH: 3, JO: 3, IQ: 3, YE: 3, SY: 3, KE: 3,
  AE: 4, OM: 4,
  IN: 5.5, PK: 5, LK: 5.5, NP: 5.75, BD: 6,
  TH: 7, VN: 7, ID: 7,
  CN: 8, HK: 8, TW: 8, SG: 8, MY: 8, PH: 8, AU: 8,
  JP: 9, KR: 9,
  NZ: 12,
  BR: -3, AR: -3, CL: -4, CO: -5, PE: -5,
};

// Names and abbreviations that are not in COUNTRY_ISO.
const ALIASES: Record<string, string> = {
  usa: "US", us: "US", "u.s.": "US", "u.s.a.": "US", america: "US",
  uk: "GB", "u.k.": "GB", "great britain": "GB", england: "GB", scotland: "GB", wales: "GB",
  uae: "AE", "u.a.e.": "AE", dubai: "AE", "abu dhabi": "AE",
  "south korea": "KR", "north korea": "KP",
};

// ccTLDs that unambiguously identify a country. Generic TLDs (.com, .net,
// .org, .io, .co) are deliberately absent: they say nothing about location.
const TLD_ISO: Record<string, string> = {
  uk: "GB", ie: "IE", in: "IN", ae: "AE", sa: "SA", qa: "QA", kw: "KW", bh: "BH", om: "OM",
  au: "AU", nz: "NZ", ca: "CA", us: "US", de: "DE", fr: "FR", es: "ES", it: "IT",
  nl: "NL", be: "BE", ch: "CH", at: "AT", se: "SE", no: "NO", dk: "DK", fi: "FI",
  pl: "PL", cz: "CZ", ro: "RO", gr: "GR", tr: "TR", ru: "RU", ua: "UA", za: "ZA",
  ng: "NG", ke: "KE", eg: "EG", il: "IL", br: "BR", mx: "MX", ar: "AR", cl: "CL",
  co: "CO", pe: "PE", jp: "JP", kr: "KR", cn: "CN", hk: "HK", tw: "TW", sg: "SG",
  my: "MY", th: "TH", vn: "VN", ph: "PH", id: "ID", pk: "PK", bd: "BD", lk: "LK",
};

function clean(value: unknown): string {
  return String(value ?? "").trim().toLowerCase();
}

// US state + ZIP ("tx 77021") is a country signal, not a two-letter country.
// Nine of the owner's live leads carry exactly this in `country`, so without it
// they all fell back to the sender's clock and would have been mailed at 8:30 PM
// Houston time.
const US_STATES = "al|ak|az|ar|ca|co|ct|de|fl|ga|hi|id|il|in|ia|ks|ky|la|me|md|ma|mi|mn|ms|mo|mt|ne|nv|nh|nj|nm|ny|nc|nd|oh|ok|or|pa|ri|sc|sd|tn|tx|ut|vt|va|wa|wv|wi|wy|dc";
const US_ZIP_RE = new RegExp(`^(?:${US_STATES})\\s+\\d{5}(?:-\\d{4})?$`);
const UK_POST_RE = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/;
const CA_POST_RE = /^[a-z]\d[a-z]\s?\d[a-z]\d$/;
const IN_PIN_RE = /^\d{6}$/;

/** Country from a postcode fragment, when the "country" field actually holds a
 *  postcode. Only unambiguous formats are accepted; anything else returns null
 *  so the caller can try the next signal. */
function isoFromPostal(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const candidates = [value];
  const words = value.split(/\s+/);
  if (words.length > 2) candidates.push(words.slice(-2).join(" "));
  if (words.length > 1) candidates.push(words.slice(-1).join(" "));
  for (const c of candidates) {
    if (US_ZIP_RE.test(c)) return "US";
    if (UK_POST_RE.test(c)) return "GB";
    if (CA_POST_RE.test(c)) return "CA";
    if (IN_PIN_RE.test(c)) return "IN";
  }
  return null;
}

function isoFromToken(token: string): string | null {
  const t = token.replace(/\.$/, "").trim().toLowerCase();
  if (!t) return null;
  if (t.length === 2 && TZ_OFFSET[t.toUpperCase()]) return t.toUpperCase();
  if (ALIASES[t]) return ALIASES[t];
  if (COUNTRY_ISO[t]) return COUNTRY_ISO[t];
  return null;
}

function isoFromValue(value: string): string | null {
  return isoFromToken(value) ?? isoFromPostal(value);
}

/**
 * Best-effort ISO country for a lead.
 *
 * Order matters: an explicit country field wins, but only when it actually is a
 * country. Postal fragments ("tx 75001") fall through to the address tail and
 * then to the email ccTLD, which is the most reliable hint a Google Maps lead
 * carries.
 */
export function resolveCountryIso(lead: Record<string, any>): string | null {
  const direct = isoFromValue(clean(lead.country));
  if (direct) return direct;

  const address = String(lead.address ?? "");
  if (address) {
    const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
    // Walk from the end: the country (when present) is last, the postcode second.
    for (let i = parts.length - 1; i >= Math.max(0, parts.length - 4); i--) {
      const iso = isoFromValue(parts[i]);
      if (iso) return iso;
    }
  }

  const email = clean(lead.email);
  const domain = email.split("@")[1] ?? "";
  const tld = domain.split(".").pop() ?? "";
  if (TLD_ISO[tld]) return TLD_ISO[tld];

  return null;
}

function localHourInZone(timeZone: string, now: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "numeric",
      hour12: false,
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? "");
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? "");
    if (!Number.isFinite(h)) return null;
    return ((h % 24) + (Number.isFinite(m) ? m / 60 : 0) + 24) % 24;
  } catch {
    return null;
  }
}

export interface BusinessWindow {
  open: boolean;
  localHour: number;
  country: string | null;
  /** How the hour was derived — country:IN, tz:Asia/Calcutta, utc. */
  source: string;
  nextOpenAt: Date;
}

/**
 * Is it 08:00-10:59 for this recipient, and if not, when does that next start?
 *
 * `fallbackTz` is the sender's own IANA zone. It is used only when the lead
 * carries no resolvable country — better than mailing at an unknown hour, and
 * it keeps a Google Maps lead with a postal-code "country" from going out at
 * 3 AM.
 */
export function businessWindow(
  lead: Record<string, any>,
  now: Date = new Date(),
  fallbackTz = "UTC",
): BusinessWindow {
  const country = resolveCountryIso(lead);
  let localHour: number | null = null;
  let source = "utc";

  if (country && TZ_OFFSET[country] !== undefined) {
    const utc = now.getUTCHours() + now.getUTCMinutes() / 60;
    localHour = ((utc + TZ_OFFSET[country]) % 24 + 24) % 24;
    source = `country:${country}`;
  }

  if (localHour === null) {
    localHour = localHourInZone(fallbackTz, now);
    if (localHour !== null) source = `tz:${fallbackTz}`;
  }

  if (localHour === null) {
    localHour = now.getUTCHours() + now.getUTCMinutes() / 60;
    source = "utc";
  }

  const open = localHour >= 8 && localHour < 11;
  // 08:00 today if it is still before 8; 08:00 tomorrow if the window has
  // already closed. `+24` handles the post-11 case without a date library.
  const hoursUntil = open ? 0 : localHour < 8 ? 8 - localHour : 32 - localHour;
  const nextOpenAt = new Date(now.getTime() + Math.max(0, hoursUntil) * 3600_000);

  return { open, localHour, country, source, nextOpenAt };
}

/** True only for the explicit per-campaign "instant" delivery mode. */
export function isInstantDelivery(delivery: unknown): boolean {
  return String(delivery ?? "").trim().toLowerCase() === "instant";
}

/**
 * When enqueueing must hold this lead for its local morning, or null when it
 * can be queued for immediate delivery. Explicit "instant" bypasses the
 * recipient-hours gate (the campaign UI warns it may land off-hours). Every
 * other value, including legacy/unknown ones, stays on smart — fail safe.
 */
export function enqueueWindowHold(
  lead: Record<string, any>,
  delivery: unknown,
  now: Date = new Date(),
  fallbackTz = "UTC",
): Date | null {
  if (isInstantDelivery(delivery)) return null;
  const win = businessWindow(lead, now, fallbackTz);
  return win.open ? null : win.nextOpenAt;
}
