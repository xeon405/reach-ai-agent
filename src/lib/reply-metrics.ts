// ============================================================
// REPLY METRICS — one honest definition across Dashboard and Campaigns.
//
// Reply/interested counts are per LEAD, not per outbound row: a lead with
// follow-ups used to count once per row when one auto-reply marked every
// emails_sent row replied. Real replies are attributed to the lead's canonical
// outbound row; out-of-office auto-replies are never marked replied.
//
// Reply RATE basis: distinct leads with a real human reply divided by distinct
// leads emailed (contacted). Follow-up sends to the same lead never dilute or
// inflate the lead's outcome.
//
// Pure TS — no imports so Node tests can load it directly.
// ============================================================

export type ReplyMetricRow = {
  id?: string | null;
  lead_id?: string | null;
  sent_at?: string | null;
  replied?: boolean | null;
  reply_sentiment?: string | null;
  last_lead_msg_at?: string | null;
};

/** A classification row that represents an automatic bot reply (OOO/vacation). */
export type AutoReplyMetricRow = {
  id?: string | number | null;
  lead_id?: string | null;
  message_id?: string | null;
  intent?: string | null;
};

/** Stable identity for counting a lead; falls back to row id when unlinked. */
export function leadKey(row: Pick<ReplyMetricRow, "id" | "lead_id">): string {
  if (row.lead_id) return `lead:${row.lead_id}`;
  if (row.id) return `email:${row.id}`;
  return "";
}

function rowKey(rows: ReadonlyArray<ReplyMetricRow>, index: number): string {
  return leadKey(rows[index]) || `row:${index}`;
}

/** Distinct leads that received at least one email. */
export function countContactedLeads(rows: ReadonlyArray<ReplyMetricRow>): number {
  const keys = new Set<string>();
  rows.forEach((_row, i) => keys.add(rowKey(rows, i)));
  return keys.size;
}

/** Distinct leads with a real human reply (canonical row has replied=true). */
export function repliedLeadKeys(rows: ReadonlyArray<ReplyMetricRow>): Set<string> {
  const keys = new Set<string>();
  rows.forEach((row, i) => {
    if (row.replied) keys.add(rowKey(rows, i));
  });
  return keys;
}

export function countRepliedLeads(rows: ReadonlyArray<ReplyMetricRow>): number {
  return repliedLeadKeys(rows).size;
}

/**
 * Automatic bot replies (out-of-office / vacation autoresponders) are counted
 * separately from real human replies. One Gmail message_id is one bot reply;
 * rows without a message_id fall back to their own id/index.
 */
export function botAutoReplyKeys(rows: ReadonlyArray<AutoReplyMetricRow>): Set<string> {
  const keys = new Set<string>();
  rows.forEach((row, index) => {
    if (row.intent !== "autoresponder") return;
    if (row.message_id) keys.add(`msg:${row.message_id}`);
    else if (row.id != null) keys.add(`cls:${row.id}`);
    else keys.add(`row:${index}`);
  });
  return keys;
}

export function countBotAutoReplies(rows: ReadonlyArray<AutoReplyMetricRow>): number {
  return botAutoReplyKeys(rows).size;
}

/** Distinct leads that sent at least one automatic bot reply. */
export function countBotAutoReplyLeads(rows: ReadonlyArray<AutoReplyMetricRow>): number {
  const leads = new Set<string>();
  rows.forEach((row, index) => {
    if (row.intent !== "autoresponder") return;
    if (row.lead_id) leads.add(`lead:${row.lead_id}`);
    else if (row.message_id) leads.add(`msg:${row.message_id}`);
    else leads.add(`row:${row.id ?? index}`);
  });
  return leads.size;
}

/** Distinct leads whose real reply was classified INTERESTED. */
export function interestedLeadKeys(rows: ReadonlyArray<ReplyMetricRow>): Set<string> {
  const keys = new Set<string>();
  rows.forEach((row, i) => {
    if (row.replied && (row.reply_sentiment ?? "").toUpperCase() === "INTERESTED") {
      keys.add(rowKey(rows, i));
    }
  });
  return keys;
}

export function countInterestedLeads(rows: ReadonlyArray<ReplyMetricRow>): number {
  return interestedLeadKeys(rows).size;
}

/** Replied leads ÷ contacted leads (0..1). */
export function leadReplyRate(rows: ReadonlyArray<ReplyMetricRow>): number {
  const contacted = new Set<string>();
  rows.forEach((_row, i) => contacted.add(rowKey(rows, i)));
  if (contacted.size === 0) return 0;
  let replied = 0;
  for (const k of repliedLeadKeys(rows)) if (contacted.has(k)) replied++;
  return replied / contacted.size;
}

/** Interested leads ÷ contacted leads (0..1). */
export function leadInterestedRate(rows: ReadonlyArray<ReplyMetricRow>): number {
  const contacted = new Set<string>();
  rows.forEach((_row, i) => contacted.add(rowKey(rows, i)));
  if (contacted.size === 0) return 0;
  let interested = 0;
  for (const k of interestedLeadKeys(rows)) if (contacted.has(k)) interested++;
  return interested / contacted.size;
}

export type LeadReplyEvent = {
  key: string;
  /** ISO timestamp when the human reply actually arrived. */
  replyAt: string;
  interested: boolean;
};

function isoMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * One reply event per lead for time-based charts: the latest real reply for
 * that lead, stamped at last_lead_msg_at (falling back to sent_at when legacy
 * rows have no stored reply time). Used so a reply is plotted on the day it
 * arrived, not the day the original email was sent.
 */
export function replyTimeline(rows: ReadonlyArray<ReplyMetricRow>): LeadReplyEvent[] {
  const best = new Map<string, { atMs: number; sentMs: number; interested: boolean }>();
  rows.forEach((row, i) => {
    if (!row.replied) return;
    const key = rowKey(rows, i);
    const sentMs = isoMs(row.sent_at);
    const atMs = isoMs(row.last_lead_msg_at) || sentMs;
    if (atMs <= 0) return;
    const interested = (row.reply_sentiment ?? "").toUpperCase() === "INTERESTED";
    const prev = best.get(key);
    if (!prev || atMs > prev.atMs || (atMs === prev.atMs && sentMs >= prev.sentMs)) {
      best.set(key, { atMs, sentMs, interested });
    }
  });
  return [...best.entries()].map(([key, v]) => ({
    key,
    replyAt: new Date(v.atMs).toISOString(),
    interested: v.interested,
  }));
}
