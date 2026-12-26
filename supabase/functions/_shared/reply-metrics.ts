// ============================================================
// REPLY METRICS — one honest definition for every edge function.
//
// Replies/interested are counted per LEAD (distinct lead_id), never per
// emails_sent row: one human reply is attributed to the lead's canonical
// outbound row, follow-ups never multiply it, and automatic out-of-office
// replies are never marked replied.
//
// Reply rate = replied leads ÷ distinct leads emailed (contacted).
//
// No Supabase/Deno imports so Node unit tests can load the pure helpers.
// ============================================================

export type ReplyMetricRow = {
  id?: string | null;
  lead_id?: string | null;
  campaign_id?: string | null;
  sent_at?: string | null;
  opened?: boolean | null;
  replied?: boolean | null;
  reply_sentiment?: string | null;
  autoreplied?: boolean | null;
  last_lead_msg_at?: string | null;
};

/** Stable per-lead identity; falls back to the row id when a row is unlinked. */
export function leadMetricKey(
  row: Pick<ReplyMetricRow, "id" | "lead_id">,
  fallbackIndex = 0,
): string {
  if (row.lead_id) return `lead:${row.lead_id}`;
  if (row.id) return `email:${row.id}`;
  return `row:${fallbackIndex}`;
}

export function isInterestedReply(row: ReplyMetricRow): boolean {
  return (
    row.replied === true &&
    String(row.reply_sentiment ?? "").toUpperCase() === "INTERESTED"
  );
}

/** Distinct leads that received at least one email. */
export function countContactedLeads(rows: ReadonlyArray<ReplyMetricRow>): number {
  const keys = new Set<string>();
  rows.forEach((row, i) => keys.add(leadMetricKey(row, i)));
  return keys.size;
}

/** Distinct leads with a real human reply (canonical row replied=true). */
export function countRepliedLeads(rows: ReadonlyArray<ReplyMetricRow>): number {
  const keys = new Set<string>();
  rows.forEach((row, i) => {
    if (row.replied === true) keys.add(leadMetricKey(row, i));
  });
  return keys.size;
}

/** Distinct leads whose real reply was classified INTERESTED. */
export function countInterestedLeads(rows: ReadonlyArray<ReplyMetricRow>): number {
  const keys = new Set<string>();
  rows.forEach((row, i) => {
    if (isInterestedReply(row)) keys.add(leadMetricKey(row, i));
  });
  return keys.size;
}

/** Replied leads ÷ contacted leads (0..1). */
export function leadReplyRate(rows: ReadonlyArray<ReplyMetricRow>): number {
  const contacted = new Set<string>();
  const replied = new Set<string>();
  rows.forEach((row, i) => {
    const key = leadMetricKey(row, i);
    contacted.add(key);
    if (row.replied === true) replied.add(key);
  });
  if (contacted.size === 0) return 0;
  let n = 0;
  for (const key of replied) if (contacted.has(key)) n++;
  return n / contacted.size;
}

/** Interested leads ÷ contacted leads (0..1). */
export function leadInterestedRate(rows: ReadonlyArray<ReplyMetricRow>): number {
  const contacted = new Set<string>();
  const interested = new Set<string>();
  rows.forEach((row, i) => {
    const key = leadMetricKey(row, i);
    contacted.add(key);
    if (isInterestedReply(row)) interested.add(key);
  });
  if (contacted.size === 0) return 0;
  let n = 0;
  for (const key of interested) if (contacted.has(key)) n++;
  return n / contacted.size;
}

const REPLY_ROW_COLUMNS =
  "id, lead_id, campaign_id, sent_at, opened, replied, reply_sentiment, autoreplied, last_lead_msg_at";

const DEFAULT_PAGE_SIZE = 1000;
const DEFAULT_MAX_ROWS = 100_000;

export interface FetchReplyRowsOptions {
  userId: string;
  campaignId?: string | null;
  sinceIso?: string | null;
  repliedOnly?: boolean;
  pageSize?: number;
  maxRows?: number;
}

/**
 * Page through emails_sent (past PostgREST's 1000-row response cap) so
 * distinct-lead counts are computed from the full set, not a truncated page.
 * Throws on query error; callers decide whether to degrade or surface it.
 */
export async function fetchReplyRows(
  db: any,
  opts: FetchReplyRowsOptions,
): Promise<ReplyMetricRow[]> {
  const pageSize = Math.min(DEFAULT_PAGE_SIZE, Math.max(1, opts.pageSize ?? DEFAULT_PAGE_SIZE));
  const maxRows = Math.max(pageSize, opts.maxRows ?? DEFAULT_MAX_ROWS);
  const rows: ReplyMetricRow[] = [];

  for (let offset = 0; offset < maxRows; offset += pageSize) {
    let query = db
      .from("emails_sent")
      .select(REPLY_ROW_COLUMNS)
      .eq("user_id", opts.userId);
    if (opts.campaignId) query = query.eq("campaign_id", opts.campaignId);
    if (opts.sinceIso) query = query.gte("sent_at", opts.sinceIso);
    if (opts.repliedOnly) query = query.eq("replied", true);
    const { data, error } = await query
      .order("sent_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) {
      throw new Error(`reply metrics query failed: ${error.message ?? String(error)}`);
    }
    const page = (data ?? []) as ReplyMetricRow[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}
