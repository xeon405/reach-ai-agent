// Website email enrichment — crawls public business websites to find displayed email addresses
// Only collects publicly displayed emails from contact/about/team/footer pages.
// Deno runtime. Used by google-maps.ts and osm.ts.

import { APP_BASE_URL } from "./app-base-url.ts";

export interface EnrichedEmail {
  email: string;
  source_url: string;
  source_type: "text" | "mailto" | "metadata";
  confidence: number;
  /** The human the address belongs to, when the page makes it unambiguous.
   *  Without this the lead's `name` stays the business name, the greeting reads
   *  "Hi Acme Creative," and the whole email looks like a merge. */
  person_name: string | null;
}

export interface EnrichmentResult {
  emails: EnrichedEmail[];
  pages_crawled: number;
  pages_failed: number;
  domain: string;
}

/**
 * The address most likely to reach a human. A named address beats a shared
 * inbox; a mailto: link beats an address that merely appears in page text.
 * Both callers that persist an address use this so they cannot disagree.
 */
export function pickBestEmail(emails: EnrichedEmail[]): EnrichedEmail | undefined {
  const rank = (e: EnrichedEmail) =>
    (e.person_name ? 3 : 0) +
    (e.source_type === "mailto" ? 2 : e.source_type === "text" ? 1 : 0);
  return emails
    .slice()
    .sort((a, b) => rank(b) - rank(a) || b.confidence - a.confidence)[0];
}

const EMAIL_RE = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;

const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "tempmail.com", "throwaway.email",
  "yopmail.com", "10minutemail.com", "trashmail.com", "sharklasers.com",
  "guerrillamailblock.com", "grr.la", "dispostable.com", "maildrop.cc",
  "fakeinbox.com", "tempail.com", "tempr.email", "temp-mail.org",
  "getnada.com", "mohmal.com", "burnermail.io",
]);

const IGNORE_EXT = /\.(png|jpg|jpeg|gif|svg|webp|pdf|doc|xls|zip|mp[34]|css|js|ico|woff|ttf|eot)$/i;

const CONTACT_KEYWORDS = /contact|about|team|staff|people|impressum|support|help|info|company|location|reach/i;

const METADATA_RE = /content=["']([^"']*?@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}?)["']/gi;

const MAX_PAGES = 5;
const PER_PAGE_TIMEOUT_MS = 6_000;
const TOTAL_TIMEOUT_MS = 25_000;
// Cap the HTML we read per page. Business sites can be many MB; regex-scanning
// all of it is what exhausted the worker's 2s CPU budget (HTTP 546). Email
// addresses are almost always in the head/footer/contact markup, so the first
// ~256 KB is plenty and keeps the crawl cheap.
const MAX_BYTES_PER_PAGE = 256_000;

function normalizeEmail(raw: string): string {
  return raw.toLowerCase().trim().replace(/\s+/g, "");
}

// ── Person names ───────────────────────────────────────────────────────────
// The crawl used to keep only the address and discard the markup around it, so
// `Sarah Chen, Founder — sarah@acme.com` arrived as a bare address and the
// greeting fell back to the company name. These helpers keep the name, but only
// when the page makes the link unambiguous: either the address itself encodes a
// first/last pair, or the name sits next to a job title AND agrees with the
// address. "Meet The Team" can never survive that test.

const NOT_A_NAME = new Set([
  "info", "sales", "support", "contact", "hello", "hi", "hey", "admin", "office", "team",
  "company", "agency", "studio", "design", "creative", "marketing", "media", "digital",
  "web", "website", "email", "mail", "blog", "news", "enquiries", "enquiry", "privacy", "policy",
  "terms", "careers", "jobs", "press", "billing", "accounts", "service", "help",
  "orders", "order", "booking", "bookings", "membership", "subscriptions", "subscribe",
  "newsletter", "editor", "legal", "partners", "partner", "general", "reception",
  "about", "meet", "our", "us", "we", "the", "and", "no", "reply", "noreply",
  "donotreply", "mailer", "daemon", "webmaster", "postmaster", "hostmaster",
  "abuse", "security", "root", "ops", "dev", "hr", "pr", "cs", "ir", "it",
]);

const nameToken = (t: string) => /^[a-z]{2,20}$/.test(t) && !NOT_A_NAME.has(t);

function titleCase(token: string): string {
  return token.replace(/(^|[-'])([a-z])/g, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

/** 700 characters before the address, 300 after: the name is usually a heading
 *  above the mailto, but sometimes it is the link text itself. */
function htmlContext(html: string, index: number): string {
  const start = Math.max(0, index - 700);
  return html.slice(start, Math.min(html.length, index + 300));
}

const TITLE_RE = /([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z'\-]{1,24}){0,2})\s*(?:,|–|—|-|\||·|\s){0,3}\s*(?:co[-\s]?founder|founder|ceo|chief executive|owner|director|managing director|principal|managing partner|partner|president)/i;

/** Any name-shaped text in the page that matches the address's local part. */
function agreedName(rawContext: string, local: string): string | null {
  const parts = local.split(/[._-]+/).filter(Boolean);
  const wanted = new Set(parts);
  const shapes: string[] = [];
  for (const tag of ["h1", "h2", "h3", "h4", "strong", "b", "figcaption"]) {
    const re = new RegExp(`<${tag}[^>]*>([^<]{2,60})</${tag}>`, "gi");
    for (const match of rawContext.matchAll(re)) shapes.push(match[1]);
  }
  for (const alt of rawContext.matchAll(/alt=["']([^"']{2,40})["']/gi)) shapes.push(alt[1]);
  const plain = rawContext.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ");
  shapes.push(plain);

  for (const shape of shapes) {
    const tokens = shape.toLowerCase().replace(/[^a-z'\- ]/g, " ").split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.length > 3) continue;
    if (!tokens.every(nameToken)) continue;
    if (!tokens.some((t) => wanted.has(t))) continue;
    return tokens.map(titleCase).join(" ");
  }
  return null;
}

/**
 * `geoff@acme.com` plus exactly one "Geoff Graham" anywhere on the page. A
 * single-token address carries no surname, so the page has to supply it — and
 * only when there is exactly one such person, otherwise we would be guessing
 * which Geoff the mailbox belongs to.
 */
function uniqueFullName(html: string, local: string): string | null {
  const plain = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
  const escaped = local.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Case-insensitive on the first name (pages write "Geoff"), but the surname
  // must still look like a proper name, so "geoff@..." does not match prose.
  const re = new RegExp(`\\b${escaped}\\s+([A-Za-z][a-z'\\-]{1,24})\\b`, "gi");
  const found = new Set<string>();
  for (const match of plain.matchAll(re)) {
    const surname = match[1];
    if (!/^[A-Z][a-z'\-]{1,24}$/.test(surname)) continue;
    if (NOT_A_NAME.has(surname.toLowerCase())) continue;
    found.add(`${local} ${surname}`.toLowerCase());
  }
  if (found.size !== 1) return null;
  const [full] = [...found];
  return full.split(" ").map(titleCase).join(" ");
}

/**
 * The human behind an address, or null when the page does not make it clear.
 * Null is the safe answer: the caller keeps the business name instead of
 * inventing a person.
 */
export function personNameFor(email: string, rawContext: string): string | null {
  return personNameIn(email, rawContext, rawContext);
}

/**
 * Same, with the whole page available for the single-token case. `window` is
 * the markup next to the address; `page` is the document it came from.
 */
export function personNameIn(email: string, window: string, page: string): string | null {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  if (!local) return null;
  const parts = local.split(/[._-]+/).filter(Boolean);

  // `sarah.chen@` / `sarah_chen@` / `sarah-chen@` — the pair is the name.
  if (parts.length === 2 && nameToken(parts[0]) && nameToken(parts[1])) {
    return `${titleCase(parts[0])} ${titleCase(parts[1])}`;
  }

  const plain = window.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");

  // Name sitting immediately before a job title.
  const titled = plain.match(TITLE_RE);
  if (titled) {
    const tokens = titled[1].toLowerCase().split(/\s+/).filter(Boolean);
    if (tokens.length >= 2 && tokens.length <= 3 && tokens.every(nameToken)) {
      if (parts.length === 0 || tokens.some((t) => parts.includes(t))) {
        return tokens.map(titleCase).join(" ");
      }
    }
  }

  // `sarah@` next to a heading that also says Sarah.
  const agreed = agreedName(window, local);
  if (agreed) return agreed;

  // `geoff@` with no nearby markup: accept one unambiguous full name on the page.
  if (parts.length === 1 && nameToken(parts[0])) {
    return uniqueFullName(page, local);
  }

  return null;
}

function isValidCandidate(email: string): boolean {
  if (email.length > 254) return false;
  const [local, domain] = email.split("@");
  if (!local || !domain) return false;
  if (local.length > 64 || domain.length > 253) return false;
  if (domain.length < 4) return false;
  if (DISPOSABLE.has(domain)) return false;
  if (IGNORE_EXT.test(email)) return false;
  if (/^(png|jpg|gif|image|file|test|xxx)/i.test(local)) return false;
  if (/\.(png|jpg|jpeg|gif|svg|pdf|doc)/i.test(local)) return false;
  // Reject obvious placeholders
  if (/^(user|name|email|your|my|the|our|someone|example|sample|john|jane|tom|bob|info|admin|test|fake|spam|mail)$/i.test(local)) return false;
  if (/^(user|name|email|your|my|the|our)@/i.test(email)) return false;
  return true;
}

function extractEmailsFromHtml(html: string, pageUrl: string): EnrichedEmail[] {
  const results: EnrichedEmail[] = [];
  const seen = new Set<string>();

  // 1. mailto: links — highest confidence (business intentionally published this)
  const mailtoRe = /href=["']mailto:([a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,})/gi;
  let m: RegExpExecArray | null;
  while ((m = mailtoRe.exec(html)) !== null) {
    const email = normalizeEmail(m[1]);
    if (isValidCandidate(email) && !seen.has(email)) {
      seen.add(email);
      results.push({
        email,
        source_url: pageUrl,
        source_type: "mailto",
        confidence: 95,
        person_name: personNameIn(email, htmlContext(html, m.index), html),
      });
    }
  }

  // 2. Visible text emails
  for (const match of html.matchAll(EMAIL_RE)) {
    const email = normalizeEmail(match[0]);
    if (!isValidCandidate(email) || seen.has(email)) continue;
    seen.add(email);
    results.push({
      email,
      source_url: pageUrl,
      source_type: "text",
      confidence: 80,
      person_name: personNameIn(email, htmlContext(html, match.index ?? 0), html),
    });
  }

  // 3. HTML metadata (og:email, etc.) — lower confidence
  let meta: RegExpExecArray | null;
  while ((meta = METADATA_RE.exec(html)) !== null) {
    const email = normalizeEmail(meta[1]);
    if (isValidCandidate(email) && !seen.has(email)) {
      seen.add(email);
      results.push({
        email,
        source_url: pageUrl,
        source_type: "metadata",
        confidence: 60,
        person_name: personNameIn(email, htmlContext(html, meta.index), html),
      });
    }
  }

  return results;
}

function discoverLinks(html: string, baseOrigin: string): string[] {
  const linkRe = /href=["']([^"']+)["']/gi;
  const raw: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    raw.push(m[1]);
  }

  const scored: Array<{ url: string; score: number }> = [];
  const seen = new Set<string>();

  for (const href of raw) {
    if (href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
    if (IGNORE_EXT.test(href)) continue;

    let absolute: string;
    try {
      absolute = new URL(href, baseOrigin).href;
    } catch {
      continue;
    }

    let parsed: URL;
    try {
      parsed = new URL(absolute);
    } catch {
      continue;
    }

    // Same domain only
    if (parsed.origin !== baseOrigin) continue;

    // Strip hash and trailing slash for dedup
    const canonical = (parsed.origin + parsed.pathname).replace(/\/+$/, "").toLowerCase();
    if (seen.has(canonical)) continue;
    seen.add(canonical);

    // Skip non-HTML resources by extension
    if (/\.(css|js|png|jpg|jpeg|gif|svg|webp|pdf|doc|xls|zip|mp[34]|ico|woff|ttf|eot)(\?|$)/i.test(absolute)) continue;

    // Score by relevance to contact/about pages
    const pathLower = parsed.pathname.toLowerCase();
    let score = 0;
    if (/contact/i.test(pathLower)) score += 100;
    else if (/about/i.test(pathLower)) score += 80;
    else if (/team|staff|people/i.test(pathLower)) score += 70;
    else if (/support|help/i.test(pathLower)) score += 50;
    else if (/impressum|legal|privacy/i.test(pathLower)) score += 40;
    else if (/faq|question/i.test(pathLower)) score += 30;
    else if (/service|product/i.test(pathLower)) score += 20;
    else score += 5;

    // Boost if path contains keyword patterns
    if (CONTACT_KEYWORDS.test(pathLower)) score += 25;

    scored.push({ url: absolute, score });
  }

  // Sort by score descending — most relevant pages first
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.url);
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return (await res.text()).slice(0, maxBytes);
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.length;
      }
    }
  } catch {
    // fall through with whatever we already read
  }
  try { await reader.cancel(); } catch { /* already closed */ }
  const merged = new Uint8Array(Math.min(total, maxBytes));
  let off = 0;
  for (const c of chunks) {
    const take = Math.min(c.length, merged.length - off);
    if (take <= 0) break;
    merged.set(c.subarray(0, take), off);
    off += take;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

async function fetchPage(url: string, signal: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(url, {
      signal,
      headers: {
        "User-Agent": `OutshipAi-EmailEnrichment/1.0 (${APP_BASE_URL}; +${APP_BASE_URL}/privacy)`,
        "Accept": "text/html,application/xhtml+xml",
      },
      redirect: "follow",
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("text/html") && !ct.includes("application/xhtml")) return null;
    return await readCapped(res, MAX_BYTES_PER_PAGE);
  } catch {
    return null;
  }
}

export async function enrichWebsiteEmails(websiteUrl: string): Promise<EnrichmentResult> {
  let baseUrl: URL;
  try {
    const u = websiteUrl.startsWith("http") ? websiteUrl : "https://" + websiteUrl;
    baseUrl = new URL(u);
  } catch {
    return { emails: [], pages_crawled: 0, pages_failed: 0, domain: "" };
  }

  const domain = baseUrl.hostname.replace(/^www\./, "");
  const baseOrigin = baseUrl.origin;
  const allEmails: EnrichedEmail[] = [];
  const seenEmails = new Set<string>();
  const seenPages = new Set<string>();
  let pagesCrawled = 0;
  let pagesFailed = 0;

  const controller = new AbortController();
  const totalTimer = setTimeout(() => controller.abort(), TOTAL_TIMEOUT_MS);

  try {
    // Phase 1: Fetch homepage
    const homeUrl = baseOrigin + baseUrl.pathname.replace(/\/+$/, "") + "/";
    const homeHtml = await fetchPage(homeUrl, controller.signal);
    pagesCrawled++;

    if (!homeHtml) {
      pagesFailed++;
      return { emails: [], pages_crawled: pagesCrawled, pages_failed: pagesFailed, domain };
    }

    // Extract emails from homepage
    const homeEmails = extractEmailsFromHtml(homeHtml, homeUrl);
    for (const e of homeEmails) {
      if (!seenEmails.has(e.email)) {
        seenEmails.add(e.email);
        allEmails.push(e);
      }
    }
    seenPages.add(homeUrl);

    // Phase 2: Discover and crawl internal pages (prioritized by relevance)
    const links = discoverLinks(homeHtml, baseOrigin);
    const pagesToCrawl = links.slice(0, MAX_PAGES - 1);

    // Also fetch robots.txt to check for Disallow rules
    let disallowedPaths: string[] = [];
    try {
      const robotsHtml = await fetchPage(baseOrigin + "/robots.txt", controller.signal);
      if (robotsHtml) {
        const disallowRe = /Disallow:\s*(.+)/gi;
        let dm: RegExpExecArray | null;
        while ((dm = disallowRe.exec(robotsHtml)) !== null) {
          const path = dm[1].trim();
          if (path && path !== "/") disallowedPaths.push(path);
        }
      }
    } catch {
      // robots.txt fetch failure is non-fatal
    }

    for (const pageUrl of pagesToCrawl) {
      if (seenPages.size >= MAX_PAGES) break;
      if (controller.signal.aborted) break;

      // Check robots.txt disallow
      let parsedPage: URL;
      try {
        parsedPage = new URL(pageUrl);
      } catch {
        continue;
      }
      if (disallowedPaths.some((dp) => parsedPage.pathname.startsWith(dp))) continue;

      const canonical = (parsedPage.origin + parsedPage.pathname).replace(/\/+$/, "").toLowerCase();
      if (seenPages.has(canonical)) continue;
      seenPages.add(canonical);

      const html = await fetchPage(pageUrl, controller.signal);
      pagesCrawled++;
      if (!html) {
        pagesFailed++;
        continue;
      }

      const pageEmails = extractEmailsFromHtml(html, pageUrl);
      for (const e of pageEmails) {
        if (!seenEmails.has(e.email)) {
          seenEmails.add(e.email);
          allEmails.push(e);
        }
      }

      // If we found enough emails, stop crawling
      if (allEmails.length >= 5) break;
    }
  } finally {
    clearTimeout(totalTimer);
  }

  return {
    emails: allEmails,
    pages_crawled: pagesCrawled,
    pages_failed: pagesFailed,
    domain,
  };
}
