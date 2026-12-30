// Pure helpers for the Meetings page (no React, no Supabase) so the split,
// URL safety and manual-booking row builder stay unit-testable.

export interface MeetingLike {
  id: string;
  lead_id?: string | null;
  campaign_id?: string | null;
  status?: string | null;
  provider?: string | null;
  provider_event_id?: string | null;
  booked_at?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  timezone?: string | null;
  invitee_email?: string | null;
  metadata?: unknown;
}

export interface MeetingLink {
  label: string;
  url: string;
}

/** Only http(s) URLs are ever rendered as clickable links. */
export function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > 2048) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Links stored on a meeting row: join, reschedule, cancel, booking page. */
export function meetingLinkList(metadata: unknown): MeetingLink[] {
  const m = metadata && typeof metadata === "object" && !Array.isArray(metadata)
    ? (metadata as Record<string, unknown>)
    : {};
  const out: MeetingLink[] = [];
  const seen = new Set<string>();
  const add = (label: string, key: string) => {
    const url = safeExternalUrl(m[key]);
    if (url && !seen.has(url)) {
      seen.add(url);
      out.push({ label, url });
    }
  };
  add("Join meeting", "join_url");
  add("Join meeting", "meeting_url");
  add("Reschedule", "reschedule_url");
  add("Cancel booking", "cancel_url");
  add("Booking page", "scheduling_url");
  return out;
}

/** The moment a meeting happens: start_time when known, else booked_at. */
export function meetingTimestamp(m: MeetingLike): number {
  const raw = m.start_time || m.booked_at || "";
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Upcoming: scheduled meetings whose start_time is in the future, plus
 * scheduled rows with no start_time yet (so a manual mark never vanishes).
 * Past: everything else — past scheduled, completed, no_show, cancelled.
 */
export function splitMeetings<T extends MeetingLike>(
  meetings: readonly T[],
  now = Date.now(),
): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const m of meetings) {
    const status = String(m.status ?? "scheduled").toLowerCase();
    const t = meetingTimestamp(m);
    if (status === "scheduled" && (!m.start_time || t >= now)) upcoming.push(m);
    else past.push(m);
  }
  // Undated scheduled meetings go to the bottom of Upcoming, not the top.
  const sortKey = (m: T) => (m.start_time ? meetingTimestamp(m) : Number.POSITIVE_INFINITY);
  upcoming.sort((a, b) => sortKey(a) - sortKey(b) || meetingTimestamp(a) - meetingTimestamp(b));
  past.sort((a, b) => meetingTimestamp(b) - meetingTimestamp(a));
  return { upcoming, past };
}

export function formatMeetingTime(
  iso: string | null | undefined,
  timezone?: string | null,
): string {
  if (!iso) return "Time not set";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "Time not set";
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timezone ? { timeZone: timezone } : {}),
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

/** Default for datetime-local: next full hour (local time), at least 1h ahead. */
export function defaultMeetingTimeLocal(now = new Date()): string {
  const d = new Date(now.getTime());
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface ManualMeetingInput {
  userId: string;
  leadId: string;
  campaignId?: string | null;
  inviteeEmail?: string | null;
  startTimeIso?: string | null;
  timezone?: string | null;
  joinUrl?: string | null;
  note?: string | null;
  source?: "booking_request" | "manual";
  classificationId?: number | null;
  now?: Date;
}

export interface ManualMeetingRow {
  user_id: string;
  lead_id: string;
  campaign_id: string | null;
  provider: "manual";
  provider_event_id: null;
  start_time: string | null;
  end_time: string | null;
  timezone: string | null;
  status: "scheduled";
  invitee_email: string | null;
  metadata: Record<string, string | number | boolean | null>;
  booked_at: string;
}

export function buildManualMeetingRow(
  input: ManualMeetingInput,
): { ok: true; row: ManualMeetingRow } | { ok: false; error: string } {
  const userId = input.userId.trim();
  const leadId = input.leadId.trim();
  if (!userId) return { ok: false, error: "Not signed in." };
  if (!leadId) return { ok: false, error: "Pick a lead first." };

  let startIso: string | null = null;
  let endIso: string | null = null;
  if (input.startTimeIso) {
    const d = new Date(input.startTimeIso);
    if (!Number.isFinite(d.getTime())) return { ok: false, error: "Enter a valid meeting date and time." };
    startIso = d.toISOString();
    endIso = new Date(d.getTime() + 30 * 60 * 1000).toISOString();
  }

  let joinUrl: string | null = null;
  if (input.joinUrl && input.joinUrl.trim()) {
    joinUrl = safeExternalUrl(input.joinUrl);
    if (!joinUrl) return { ok: false, error: "Meeting link must start with http:// or https://." };
  }

  const timezone = input.timezone?.trim() || null;
  const note = input.note?.trim() || null;
  const metadata: Record<string, string | number | boolean | null> = {
    source: input.source ?? "manual",
    created_manually: true,
  };
  if (joinUrl) metadata.join_url = joinUrl;
  if (note) metadata.note = note.slice(0, 1000);
  if (input.classificationId != null) metadata.classification_id = input.classificationId;

  const now = input.now ?? new Date();
  return {
    ok: true,
    row: {
      user_id: userId,
      lead_id: leadId,
      campaign_id: input.campaignId ?? null,
      provider: "manual",
      provider_event_id: null,
      start_time: startIso,
      end_time: endIso,
      timezone,
      status: "scheduled",
      invitee_email: input.inviteeEmail?.trim() || null,
      metadata,
      booked_at: now.toISOString(),
    },
  };
}
