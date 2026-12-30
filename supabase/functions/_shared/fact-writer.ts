// ============================================================
// FACT WRITER — the only path from facts to a draft email.
//
// The model is asked for JSON, not prose:
//   { "draft": "...", "claims": [{ "sentence": "...", "fact_ids": ["f1"] }] }
//
// Then the code checks it. A sentence that asserts a checkable detail and
// cites no verified fact is removed, and the reason is returned. The model is
// never trusted to grade its own work.
//
// Pure TS except for the prompt string. Parsing and enforcement are testable
// with no network.
// ============================================================

import {
  type Claim,
  type Fact,
  type FactKind,
  type FactSource,
  enforceClaims,
  factsToPromptBlock,
  isPleasantry,
} from "./fact-layer.ts";
import { contactName } from "./contact-name.ts";

export interface WriterOutcome {
  /** The draft that survived enforcement. Empty means: do not send. */
  content: string;
  claims: Claim[];
  blocked: Array<{ sentence: string; reason: string }>;
  facts: Fact[];
  /** True when nothing sourceable survived. The caller must not send. */
  empty: boolean;
}

/** Deterministic ids so a retry cites the same fact the same way. */
export function factsFromLead(
  lead: Record<string, unknown>,
  opts: {
    now?: string;
    listingUrl?: string;
    /** Facts the sender typed themselves: name, company, job title. */
    extra?: Array<{ kind: FactKind; value: unknown; source?: FactSource }>;
  } = {},
): Fact[] {
  const now = opts.now ?? new Date().toISOString();
  const out: Fact[] = [];
  let n = 0;

  const add = (
    kind: FactKind,
    value: unknown,
    url?: string,
    source: FactSource = "listing",
  ) => {
    const v = String(value ?? "").trim();
    if (!v) return;
    n += 1;
    out.push({
      id: `f${n}`,
      kind,
      value: v,
      quote: v,
      sourceUrl: url ?? opts.listingUrl ?? "",
      checkedAt: now,
      source,
    });
  };

  // Lead imports often store only an address (jon@...) with no contact name.
  // Derive a first name from a person-shaped address; never from a role inbox.
  const rawName = String(lead.name ?? "").trim();
  const usableName = rawName.toLowerCase() === "there" ? "" : rawName;
  const org = String(lead.company ?? "").trim();
  const derivedName = contactName(usableName, org, lead.email);
  const nameValue =
    usableName && (!org || usableName.toLowerCase() !== org.toLowerCase())
      ? usableName
      : (derivedName || usableName);
  add("name", nameValue);
  add("company", lead.company);
  add("job_title", lead.job_title);
  add("category", lead.category);
  add("city", lead.city);
  add("address", lead.address);
  add("rating", lead.rating);
  add("website", lead.website);
  add("phone", lead.phone);

  for (const e of opts.extra ?? []) {
    add(e.kind, e.value, undefined, e.source ?? "you");
  }

  return out;
}

/** Who the writer is addressing, in one phrase.
 *
 *  `name` is the person when the lead is a person, otherwise the business.
 *  Two live rows showed why this needs a rule: a Google Maps lead stores the
 *  company in `name` and (until it was fixed) the search phrase in
 *  `job_title`, so "to {name}, {job_title} at {company}" read
 *  "to Living Proof Creative, boutique b2b agencies at Living Proof Creative"
 *  and the model greeted the industry phrase. A business is addressed as
 *  "the team at X"; a title is only used when it belongs to a person. */
export function recipientPhrase(
  name: unknown,
  company: unknown,
  jobTitle?: unknown,
  email?: unknown,
): string {
  const org = String(company ?? "").trim();
  const person = String(contactName(name, org, email) ?? "").trim();
  const title = String(jobTitle ?? "").trim();
  const isBusiness = !person || (!!org && person.toLowerCase() === org.toLowerCase());
  if (isBusiness) return org ? `the team at ${org}` : "the business";
  if (!title) return org ? `${person} at ${org}` : person;
  return `${person}, ${title} at ${org}`;
}

/** "mohammed" -> "Mohammed". Lead imports are frequently all-lowercase. */
export function prettifyName(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "";
  if (!/^[a-z][a-z' .-]*$/.test(s)) return s;
  return s.replace(/(^|[\s'-])([a-z])/g, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

/** The greeting line for a recipient, from the same rule as recipientPhrase:
 *  a business is greeted as a team, a person by first name. Sending
 *  "Hi Living Proof Creative," to a company reads like a mail merge; sending
 *  no greeting at all is how a draft ended up as a bare one-liner. */
export function recipientGreeting(
  name: unknown,
  company: unknown,
  arabic = false,
  email?: unknown,
): string {
  const org = String(company ?? "").trim();
  const person = prettifyName(contactName(name, org, email));
  const isBusiness = !person || (!!org && person.toLowerCase() === org.toLowerCase());
  if (arabic) {
    if (isBusiness) return org ? `السلام عليكم فريق ${org}،` : "السلام عليكم،";
    return `السلام عليكم ${person.split(/\s+/)[0]}،`;
  }
  if (isBusiness) return org ? `Hi ${org} team,` : "Hi there,";
  return `Hi ${person.split(/\s+/)[0]},`;
}

/** Replace a model-written greeting line with the canonical one.
 *
 *  Live sends went out as "Hi One Degree Staffing," (no "team") and
 *  "Hi TriTek Staffing, / Inc. team," (the greeting regex stopped at the
 *  first comma). The greeting is the first line the recipient reads, so it is
 *  not left to the model: if the first line is short and ends like a greeting,
 *  it is replaced, not patched. */
export function replaceGreetingLine(text: string, greeting: string): string {
  const g = String(greeting ?? "").trim();
  if (!g) return text;
  const normalised = String(text ?? "").replace(/\r\n/g, "\n");
  const cut = normalised.indexOf("\n");
  const line = (cut === -1 ? normalised : normalised.slice(0, cut)).trim();
  if (!/^(?:hi|hello|hey|dear)\b/i.test(line) && !/^(?:السلام عليكم|مرحباً|مرحبا|أهلاً|تحياتي)/.test(line)) return text;
  if (!/[,!،]\s*$/.test(line) || line.length > 120) return text;
  if (cut === -1) return g;                        // greeting only, no body
  let rest = normalised.slice(cut + 1);
  // "Hi TriTek Staffing," + "Inc. team," — the greeting was cut at the company
  // suffix, and the rest of the name became the first body line. A line that
  // is short and ends in a comma is not a sentence, so it goes with the
  // greeting. Live mail shipped as "Hi TriTek Staffing, / Inc. team,".
  const cont = rest.match(/^\n*([^\n]{1,60}[,!])\n/);
  if (cont && cont[1].trim().split(/\s+/).length <= 6) {
    rest = rest.slice(cont[0].length);
  }
  const body = rest.replace(/^\s+/, "");
  if (!body) return g;
  return `${g}\n\n${body}`;
}

/** Guarantee the canonical greeting is the first line. `replaceGreetingLine`
 *  handles a greeting the model wrote; this also prepends one when the model
 *  forgot it. The follow-up writer does not run `guardDraft`, so it calls this
 *  directly before the sending layer finalizes the body. */
export function ensureGreetingLine(text: string, greeting: string): string {
  const g = String(greeting ?? "").trim();
  const normalised = String(text ?? "").replace(/\r\n/g, "\n").replace(/^\s+/, "");
  if (!g) return normalised;
  if (!normalised) return g;
  if (!startsWithGreeting(normalised)) return `${g}\n\n${normalised}`;
  return replaceGreetingLine(normalised, g);
}

/** A Google Maps link a human can open to check the listing. Built from the
 *  name, not from an invented place id. */
export function listingUrl(name: unknown, address: unknown): string {
  const q = [name, address].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
  return q
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
    : "";
}

export function buildFactWriterPrompt(args: {
  facts: Fact[];
  senderName: string;
  senderCompany: string;
  offer: string;
  bookingLink?: string;
  signature?: string;
  arabic?: boolean;
  openerDirective?: string;
  voice?: string;
  /** Who the email is addressed to, from recipientPhrase(). */
  recipient?: string;
}): string {
  const facts = factsToPromptBlock(args.facts);
  // A voice sample is the sender's own words, so it is the strongest style
  // signal in the prompt. It is a sample to imitate, never text to copy: the
  // model reproducing a sentence verbatim would send the same line twice.
  const voice = String(args.voice ?? "").trim();
  const voiceBlock = voice
    ? `\n## THE SENDER'S OWN VOICE\nThis is how the sender actually writes to a prospect. Match its rhythm, sentence length and word choice. Never copy a sentence from it verbatim:\n"""\n${voice}\n"""\n`
    : "";
  return `${facts}

## WHO YOU ARE WRITING FOR
Sender: ${args.senderName || "the sender"} at ${args.senderCompany || "their company"}
Offer: ${args.offer || "their service"}${args.recipient ? `\nRecipient: ${args.recipient}` : ""}${args.bookingLink ? `\nBooking link: ${args.bookingLink}` : ""}
${voiceBlock}

## THE ONE RULE
Every sentence that states a number, a name, a place, a rating, or anything
about this specific business must cite a fact id from the list above.
If you want to say something and no fact supports it, do not say it.
A shorter true email always beats a richer invented one.

## OUTPUT
Return JSON only, no markdown fence, no commentary:
{"draft":"the email body with real line breaks","claims":[{"sentence":"exact sentence from the draft","fact_ids":["f1"]}]}

Rules for the draft:
- Write in the sender's voice, not a generic sales voice.${args.voice ? " The voice sample above is the reference: imitate its rhythm and word choice, never its exact sentences." : ""}
- Plain text. Greeting on its own line. Sign off as: Best regards, ${args.senderName || args.senderCompany || "the team"}
- The greeting names the business, or the person's first name when you were given one. Never greet an industry phrase, a job title, or a name you were not given.
- Never announce their own name as a discovery ("you are the person behind the name X"). Naming the business on its own is not a fact about them — pair it with a real detail from LEAD FACTS.
- Maximum 90 words. Short sentences. No subject line.
- No placeholders like [Your Name].
- One clear next step, phrased as a question.
- Never claim to have visited, audited, scanned or reviewed their site.
- Never state what they lack, use, or are missing.
- Banned words: free, guarantee, act now, limited time, risk-free, urgent, buy now, cheap, 100%, make money, congratulations.${args.signature ? `\n- End with this signature verbatim:\n${args.signature}` : ""}${args.openerDirective ? `\n\n${args.openerDirective}` : ""}${args.arabic ? `\n\nWrite the draft in Arabic (Gulf business tone). Keep the JSON keys in English; only the draft text is Arabic.` : ""}`;
}

/** Models wrap JSON in fences and sometimes add a sentence before it. Take the
 *  outermost object and reject anything that is not the agreed shape. */
export function parseWriterJson(
  raw: string,
): { draft: string; claims: Claim[]; subject: string } | null {
  const text = String(raw ?? "").replace(/```json/gi, "```").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;

  const obj = parsed as Record<string, unknown>;
  // "draft" is the review/preview contract; "body" is the send-worker contract.
  // Both are the same thing: the text of the email.
  const draft = typeof obj.draft === "string"
    ? obj.draft.trim()
    : typeof obj.body === "string"
      ? obj.body.trim()
      : "";
  if (!draft) return null;

  const subject = typeof obj.subject === "string" ? obj.subject.trim() : "";

  const claims: Claim[] = [];
  if (Array.isArray(obj.claims)) {
    for (const c of obj.claims) {
      if (!c || typeof c !== "object") continue;
      const item = c as Record<string, unknown>;
      const sentence = typeof item.sentence === "string" ? item.sentence.trim() : "";
      const ids = Array.isArray(item.fact_ids)
        ? item.fact_ids.filter((x): x is string => typeof x === "string")
        : [];
      if (sentence) claims.push({ sentence, fact_ids: ids });
    }
  }
  return { draft, claims, subject };
}

/** A place named after in/at/near/around is a factual claim. "in Manchester"
 *  must not survive a listing that says Leeds, even if the sentence cites a
 *  fact. Any place-like capitalised noun that no fact mentions is removed. */
const PLACE_CLAIM =
  /\b(?:in|at|near|around|across|serving|based in)\s+([A-Z][a-zA-Z'\u2019-]{2,})/g;

export function stripUnsupportedPlaces(
  sentences: string[],
  facts: Fact[],
): { kept: string[]; blocked: Array<{ sentence: string; reason: string }> } {
  const known = facts.map((f) => f.value.toLowerCase()).filter(Boolean);
  const kept: string[] = [];
  const blocked: Array<{ sentence: string; reason: string }> = [];

  for (const sentence of sentences) {
    let unsupported: string | null = null;
    for (const m of sentence.matchAll(PLACE_CLAIM)) {
      const place = String(m[1] ?? "").toLowerCase();
      if (!place) continue;
      if (!known.some((v) => v.includes(place))) {
        unsupported = String(m[1]);
        break;
      }
    }
    if (unsupported) {
      blocked.push({
        sentence,
        reason: `names a place no fact supports: ${unsupported}`,
      });
    } else {
      kept.push(sentence);
    }
  }
  return { kept, blocked };
}

/** A greeting and a sign-off are not an email. A draft that survives with a
 *  single factual line ("X is based in Austin.") states the prospect's own
 *  data back at them and asks for nothing, so it is treated as empty and the
 *  caller falls back to the fixed template instead of shipping a fragment. */
const MIN_SUBSTANTIVE_SENTENCES = 2;

/** True when the draft already opens with a greeting of its own. */
function startsWithGreeting(body: string): boolean {
  const first = String(body ?? "").trim();
  return /^(?:hi|hello|hey|dear|good\s+(?:morning|afternoon)|greetings)\b/i.test(first) ||
    /^(?:السلام عليكم|مرحباً|مرحبا|أهلاً|تحياتي)(?=$|[\s،,])/.test(first);
}

/** A greeting with no name in it ("Hi,") is worse than no greeting: it reads
 *  like a mail merge that lost the field. Those are replaced with the computed
 *  one; a greeting that names the recipient is left alone. */
function bareGreeting(body: string): boolean {
  return /^(?:hi|hello|hey)(?:\s+there)?\s*[,!.]?$/i.test(
    String(body ?? "").split("\n")[0].trim(),
  );
}

/** Parse, then enforce. Never returns an unchecked draft. */
export function guardDraft(
  raw: string,
  facts: Fact[],
  opts: {
    /** Only sentences that assert a checkable detail need a citation. The
     *  pitch and the next-step question are about us, not the prospect, so
     *  under the strict rule they were deleted — which is how three live
     *  emails went out as one sentence. */
    lenient?: boolean;
    /** The prospect's own values (name, company, city). Naming the wrong one
     *  is still a claim even under the lenient rule. */
    anchors?: string[];
    /** Prepend when the model forgot a greeting. */
    greeting?: string;
    /** Append when the model forgot a sign-off, e.g. "Best regards,\nSam". */
    signOff?: string;
    /** Owner-written selling points; their numbers are allowed in the pitch. */
    points?: string[];
  } = {},
): WriterOutcome {
  // No verified facts means there is nothing true to say about this business.
  // Greetings alone are not an email, so the draft is empty by rule.
  if (!facts.length) {
    return {
      content: "",
      claims: [],
      blocked: [{ sentence: "", reason: "no verified fact about this business" }],
      facts,
      empty: true,
    };
  }

  const parsed = parseWriterJson(raw);
  if (!parsed) {
    return {
      content: "",
      claims: [],
      blocked: [{ sentence: "", reason: "model did not return a JSON draft with citations" }],
      facts,
      empty: true,
    };
  }

  const draft = opts.greeting ? replaceGreetingLine(parsed.draft, opts.greeting) : parsed.draft;
  const first = enforceClaims(draft, parsed.claims, facts, {
    lenient: opts.lenient,
    anchors: opts.anchors,
    extraText: (opts.points ?? []).join("\n"),
  });

  const places = stripUnsupportedPlaces(first.kept, facts);
  const blocked = [...first.blocked, ...places.blocked];

  // A greeting and a sign-off are not an email. If no sentence that says
  // something survived, the draft is empty, whatever pleasantries remain.
  const substantive = places.kept.filter((s) => !isPleasantry(s));
  if (substantive.length < MIN_SUBSTANTIVE_SENTENCES) {
    return {
      content: "",
      claims: parsed.claims,
      blocked: [
        ...blocked,
        {
          sentence: places.kept.join(" ").trim(),
          reason: `only ${substantive.length} sentence(s) said anything; at least ${MIN_SUBSTANTIVE_SENTENCES} are needed to send`,
        },
      ],
      facts,
      empty: true,
    };
  }

  let content = places.kept.join("\n").trim();
  const greeting = String(opts.greeting ?? "").trim();
  if (greeting) {
    if (bareGreeting(content)) {
      const rest = content.split("\n").slice(1).join("\n").trim();
      content = `${greeting}\n\n${rest}`;
    } else if (!startsWithGreeting(content)) {
      content = `${greeting}\n\n${content}`;
    }
  }

  // A cold email that ends on the question, unsigned, reads like a form
  // submission. The model drops the sign-off often enough that it is added
  // here, deterministically, exactly as the greeting is.
  const signOff = String(opts.signOff ?? "").trim();
  if (signOff) {
    const lines = content.split("\n").map((l) => l.trim()).filter(Boolean);
    const last = lines[lines.length - 1] ?? "";
    const signName = signOff.split("\n").pop()?.trim() ?? "";
    const signed =
      /^(?:best|kind regards|regards|thanks|thank you|cheers|sincerely|warmly)\b/i.test(last) ||
      /^(?:مع التحية|تحياتي)(?=$|[\s،,])/.test(last) ||
      (!!signName && last.toLowerCase() === signName.toLowerCase());
    if (!signed) content = `${content}\n\n${signOff}`;
  }
  return {
    content,
    claims: parsed.claims,
    blocked,
    facts,
    empty: false,
  };
}
