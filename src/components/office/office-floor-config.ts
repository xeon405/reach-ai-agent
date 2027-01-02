import type { OfficeData, OfficeRoomId } from "@/lib/office-data";
import { followupBucket } from "@/lib/office-helpers";
import type { ReplyBubbleKind, SpriteVariant } from "@/components/office/office-sprites";

// ============================================================================
// FLOOR GEOMETRY + MOVEMENT — one shared source of truth for the drawn office
// and the little people walking around it. All coordinates are in the SVG's
// 1500×1000 viewBox.
// ============================================================================

export type Point = { x: number; y: number };

export type FloorRoomKey =
  | "reception"
  | "outreach"
  | "reply"
  | "corridor"
  | "didntbuy"
  | "boss"
  | "records"
  | "break";

export const FLOOR_WIDTH = 1500;
export const FLOOR_HEIGHT = 1000;
export const CORRIDOR_LANE_Y = 560;

export const ROOM_RECTS: Record<FloorRoomKey, { x: number; y: number; w: number; h: number }> = {
  reception: { x: 36, y: 36, w: 296, h: 372 },
  outreach: { x: 346, y: 36, w: 572, h: 372 },
  reply: { x: 932, y: 36, w: 532, h: 372 },
  corridor: { x: 36, y: 424, w: 1428, h: 152 },
  didntbuy: { x: 36, y: 592, w: 296, h: 372 },
  boss: { x: 346, y: 592, w: 486, h: 372 },
  records: { x: 846, y: 592, w: 288, h: 372 },
  break: { x: 1148, y: 592, w: 316, h: 372 },
};

export type DoorSpec = {
  x: number;
  width: number;
  side: "top" | "bottom";
  inside: Point;
  corridor: Point;
};

export const DOORS: Record<Exclude<FloorRoomKey, "corridor">, DoorSpec> = {
  reception: {
    x: 186,
    width: 80,
    side: "top",
    inside: { x: 186, y: 386 },
    corridor: { x: 186, y: 444 },
  },
  outreach: {
    x: 633,
    width: 100,
    side: "top",
    inside: { x: 633, y: 386 },
    corridor: { x: 633, y: 444 },
  },
  reply: {
    x: 1195,
    width: 100,
    side: "top",
    inside: { x: 1195, y: 386 },
    corridor: { x: 1195, y: 444 },
  },
  didntbuy: {
    x: 186,
    width: 80,
    side: "bottom",
    inside: { x: 186, y: 614 },
    corridor: { x: 186, y: 558 },
  },
  boss: {
    x: 589,
    width: 96,
    side: "bottom",
    inside: { x: 589, y: 614 },
    corridor: { x: 589, y: 558 },
  },
  records: {
    x: 990,
    width: 84,
    side: "bottom",
    inside: { x: 990, y: 614 },
    corridor: { x: 990, y: 558 },
  },
  break: {
    x: 1304,
    width: 120,
    side: "bottom",
    inside: { x: 1304, y: 614 },
    corridor: { x: 1304, y: 558 },
  },
};

export const STAGE_CENTERS = [420, 690, 960, 1230] as const;

export const BREAK_SPOTS = {
  coffee: {
    key: "coffee",
    label: "Coffee break",
    room: "break" as FloorRoomKey,
    x: 1388,
    y: 878,
    via: [
      { x: 1388, y: 660 },
      { x: 1388, y: 850 },
    ],
  },
  water: {
    key: "water",
    label: "Water cooler",
    room: "break" as FloorRoomKey,
    x: 1218,
    y: 690,
    via: [{ x: 1218, y: 660 }],
  },
  tableLeft: {
    key: "tableLeft",
    label: "Break table",
    room: "break" as FloorRoomKey,
    x: 1218,
    y: 794,
    via: [{ x: 1218, y: 660 }],
  },
  tableRight: {
    key: "tableRight",
    label: "Break table",
    room: "break" as FloorRoomKey,
    x: 1364,
    y: 794,
    via: [{ x: 1388, y: 660 }],
  },
  tableBottom: {
    key: "tableBottom",
    label: "Break table",
    room: "break" as FloorRoomKey,
    x: 1290,
    y: 870,
    via: [
      { x: 1218, y: 660 },
      { x: 1218, y: 856 },
      { x: 1290, y: 856 },
    ],
  },
  kitchen: {
    key: "kitchen",
    label: "Kitchen break",
    room: "break" as FloorRoomKey,
    x: 1310,
    y: 886,
    via: [
      { x: 1388, y: 660 },
      { x: 1388, y: 860 },
      { x: 1310, y: 880 },
    ],
  },
};

const BOSS_REPORT = {
  key: "boss",
  label: "Reporting to Boss",
  room: "boss" as FloorRoomKey,
  // stands in front of the Boss desk, reached around the right aisle
  x: 655,
  y: 846,
  via: [
    { x: 738, y: 650 },
    { x: 738, y: 846 },
  ],
};

const PATROL_SPOTS = STAGE_CENTERS.map((cx, i) => ({
  key: `patrol-${i}`,
  label: "Checking follow-ups",
  room: "corridor" as FloorRoomKey,
  x: cx + 12,
  y: CORRIDOR_LANE_Y,
}));

export type ActivityTarget = {
  key: string;
  label: string;
  room: FloorRoomKey;
  x: number;
  y: number;
  via?: Point[];
};

export type AgentId = "boss" | "door" | "outreach" | "followup" | "reply" | "lifecycle";

export type AgentConfig = {
  id: AgentId;
  name: string;
  variant: SpriteVariant;
  room: FloorRoomKey;
  home: Point;
  /** waypoints from home to the room's inside-door point (last point = door) */
  homeExit: Point[];
  speed: number;
  workLabel: string;
  targets: ActivityTarget[];
  initialDelayMs: number;
  workMinMs: number;
  workMaxMs: number;
  stayMinMs: number;
  stayMaxMs: number;
  /** optional footway when entering a room target; each target carries its own via */
};

const breakSpots = BREAK_SPOTS;
const bossReport = BOSS_REPORT;

export const AGENTS: AgentConfig[] = [
  {
    id: "door",
    name: "Door Agent",
    variant: "door",
    room: "reception",
    home: { x: 236, y: 214 },
    homeExit: [
      { x: 110, y: 214 },
      { x: 110, y: 386 },
      { x: 186, y: 386 },
    ],
    speed: 118,
    workLabel: "Door Agent",
    targets: [breakSpots.water, bossReport],
    initialDelayMs: 1500,
    workMinMs: 11000,
    workMaxMs: 18000,
    stayMinMs: 5000,
    stayMaxMs: 7500,
  },
  {
    id: "outreach",
    name: "Outreach Agent",
    variant: "outreach",
    room: "outreach",
    home: { x: 595, y: 168 },
    homeExit: [
      { x: 505, y: 168 },
      { x: 505, y: 374 },
      { x: 633, y: 386 },
    ],
    speed: 124,
    workLabel: "Outreach Agent",
    targets: [breakSpots.coffee, bossReport],
    initialDelayMs: 2600,
    workMinMs: 9500,
    workMaxMs: 16000,
    stayMinMs: 5000,
    stayMaxMs: 8000,
  },
  {
    id: "reply",
    name: "Reply Agent",
    variant: "reply",
    room: "reply",
    home: { x: 1200, y: 160 },
    homeExit: [
      { x: 1090, y: 160 },
      { x: 1090, y: 380 },
      { x: 1195, y: 386 },
    ],
    speed: 122,
    workLabel: "Reply Agent",
    targets: [breakSpots.tableLeft, bossReport, breakSpots.coffee],
    initialDelayMs: 2000,
    workMinMs: 10000,
    workMaxMs: 17000,
    stayMinMs: 5000,
    stayMaxMs: 8000,
  },
  {
    id: "followup",
    name: "Follow-up Agent",
    variant: "followup",
    room: "corridor",
    home: { x: 300, y: CORRIDOR_LANE_Y },
    homeExit: [],
    speed: 112,
    workLabel: "Follow-up Agent",
    targets: [...PATROL_SPOTS, breakSpots.tableRight, bossReport, breakSpots.tableBottom],
    initialDelayMs: 3200,
    workMinMs: 3500,
    workMaxMs: 6500,
    stayMinMs: 3000,
    stayMaxMs: 5200,
  },
  {
    id: "lifecycle",
    name: "Lifecycle Agent",
    variant: "lifecycle",
    room: "didntbuy",
    home: { x: 210, y: 734 },
    homeExit: [
      { x: 104, y: 734 },
      { x: 104, y: 636 },
      { x: 186, y: 636 },
      { x: 186, y: 614 },
    ],
    speed: 114,
    workLabel: "Lifecycle Agent",
    targets: [breakSpots.tableBottom],
    initialDelayMs: 5600,
    workMinMs: 19000,
    workMaxMs: 29000,
    stayMinMs: 5000,
    stayMaxMs: 8000,
  },
  {
    id: "boss",
    name: "Boss",
    variant: "boss",
    room: "boss",
    home: { x: 607, y: 712 },
    homeExit: [
      { x: 607, y: 636 },
      { x: 589, y: 614 },
    ],
    speed: 112,
    workLabel: "Boss",
    targets: [breakSpots.kitchen],
    initialDelayMs: 8000,
    workMinMs: 17000,
    workMaxMs: 26000,
    stayMinMs: 5500,
    stayMaxMs: 8000,
  },
];

function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    out.push(p);
  }
  return out;
}

export function buildTargetRoute(agent: AgentConfig, target: ActivityTarget): Point[] {
  if (agent.room === "corridor") {
    if (target.room === "corridor") {
      return [{ x: target.x, y: target.y }];
    }
    const tDoor = DOORS[target.room as Exclude<FloorRoomKey, "corridor">];
    const pts: Point[] = [
      { x: tDoor.x, y: CORRIDOR_LANE_Y },
      tDoor.corridor,
      tDoor.inside,
      ...(target.via ?? []),
      { x: target.x, y: target.y },
    ];
    return simplify(pts);
  }

  const ownDoor = DOORS[agent.room as Exclude<FloorRoomKey, "corridor">];
  const pts: Point[] = [...agent.homeExit, ownDoor.corridor, { x: ownDoor.x, y: CORRIDOR_LANE_Y }];

  if (target.room === "corridor") {
    pts.push({ x: target.x, y: target.y });
    return simplify(pts);
  }

  const tDoor = DOORS[target.room as Exclude<FloorRoomKey, "corridor">];
  pts.push({ x: tDoor.x, y: CORRIDOR_LANE_Y });
  pts.push(tDoor.corridor);
  pts.push(tDoor.inside);
  if (target.via) pts.push(...target.via);
  pts.push({ x: target.x, y: target.y });
  return simplify(pts);
}

export function buildReturnRoute(agent: AgentConfig, outbound: Point[]): Point[] {
  const pts = [...outbound].reverse();
  pts.push({ x: agent.home.x, y: agent.home.y });
  return simplify(pts);
}

// ----------------------------------------------------------------------------
// CONTACT PLACEMENT — real rows standing in the rooms, never invented people.
// ----------------------------------------------------------------------------

export type ContactPlacement = {
  key: string;
  room: OfficeRoomId;
  person: {
    id?: string;
    name?: string | null;
    company?: string | null;
    email?: string | null;
  };
  x: number;
  y: number;
  bubbleKind?: ReplyBubbleKind;
};

const REPLY_SLOTS: Point[] = [
  { x: 978, y: 296 },
  { x: 978, y: 352 },
  { x: 1056, y: 288 },
  { x: 1320, y: 342 },
  { x: 1402, y: 342 },
];

const OUTREACH_SLOTS: Point[] = [
  { x: 388, y: 282 },
  { x: 440, y: 282 },
  { x: 388, y: 378 },
  { x: 440, y: 378 },
  { x: 478, y: 330 },
];

const STAGE_SLOTS: Point[] = [
  { x: -26, y: 514 },
  { x: 26, y: 514 },
  { x: 0, y: 540 },
];

export function getContactPlacements(data: OfficeData): ContactPlacement[] {
  const placements: ContactPlacement[] = [];
  const replyLeadIds = new Set<string>();

  // Reply room: newest unique replied leads.
  const latestReply = new Map<string, OfficeData["replies"][number]>();
  for (const r of data.replies) {
    if (!r.lead || !r.lead_id) continue;
    if (!latestReply.has(r.lead_id)) latestReply.set(r.lead_id, r);
  }
  let replyIndex = 0;
  for (const [leadId, reply] of latestReply) {
    if (replyIndex >= REPLY_SLOTS.length) break;
    replyLeadIds.add(leadId);
    const leadRows = data.replies.filter((r) => r.lead_id === leadId);
    const paused = leadRows.some((r) => r.ai_paused);
    const ai = leadRows.some((r) => r.autoreplied || (r.ai_turns ?? 0) > 0);
    const bubbleKind: ReplyBubbleKind = paused ? "paused" : ai ? "ai" : "waiting";
    const slot = REPLY_SLOTS[replyIndex];
    placements.push({
      key: `reply-${leadId}`,
      room: "reply",
      person: reply.lead!,
      x: slot.x,
      y: slot.y,
      bubbleKind,
    });
    replyIndex += 1;
  }

  // Follow-up corridor: active follow-ups grouped by step, skipping anyone
  // already shown in the Reply room.
  const followupLeadIds = new Set<string>();
  const shownPerStage = [0, 0, 0, 0];
  for (const f of data.followups) {
    followupLeadIds.add(f.id);
    if (replyLeadIds.has(f.id)) continue;
    const stage = followupBucket(f.followup_step);
    const idx = shownPerStage[stage];
    if (idx >= STAGE_SLOTS.length) continue;
    shownPerStage[stage] += 1;
    const offset = STAGE_SLOTS[idx];
    placements.push({
      key: `followup-${f.id}`,
      room: "followup",
      person: f,
      x: STAGE_CENTERS[stage] + offset.x,
      y: offset.y,
    });
  }

  // Outreach room: contacts on file not already shown in the reply/follow-up
  // states, up to the table slots.
  const outreachLeads = data.recentLeads
    .filter((l) => !replyLeadIds.has(l.id) && !followupLeadIds.has(l.id))
    .slice(0, OUTREACH_SLOTS.length);
  outreachLeads.forEach((lead, i) => {
    const slot = OUTREACH_SLOTS[i];
    placements.push({
      key: `outreach-${lead.id}`,
      room: "outreach",
      person: lead,
      x: slot.x,
      y: slot.y,
    });
  });

  return placements.sort((a, b) => a.y - b.y);
}
