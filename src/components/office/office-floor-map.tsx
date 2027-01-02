import { memo, type ReactNode } from "react";
import type { OfficeData, OfficeRoomId } from "@/lib/office-data";
import {
  DOORS,
  ROOM_RECTS,
  STAGE_CENTERS,
  type FloorRoomKey,
} from "@/components/office/office-floor-config";
import { FOLLOWUP_STAGE_LABELS, followupBucket } from "@/lib/office-helpers";
import { cn } from "@/lib/utils";

// ============================================================================
// FLOOR PLAN — the drawn top-down office. Floors, walls, doors, furniture and
// room signage live here; moving agents and contacts are layered on top by
// OfficeFloor. Every label value comes from the real account data.
// ============================================================================

type MapProps = {
  data: OfficeData;
  needsYou: number;
  onOpenRoom: (room: OfficeRoomId) => void;
  onOpenBoss: () => void;
};

function Pill({
  x,
  y,
  right,
  label,
  tone = "neutral",
  h = 22,
}: {
  x?: number;
  y: number;
  right?: number;
  label: string;
  tone?: "neutral" | "amber" | "green" | "rose" | "dashed" | "sky";
  h?: number;
}) {
  const w = Math.max(46, Math.ceil(label.length * 6.2 + 20));
  const rx = right !== undefined ? right - w : (x ?? 0);
  return (
    <g pointerEvents="none">
      <rect x={rx} y={y} width={w} height={h} rx={h / 2} className={`of-pill of-pill--${tone}`} />
      <text
        x={rx + w / 2}
        y={y + h / 2 + 3.7}
        textAnchor="middle"
        className={`of-pill-text of-pill-text--${tone}`}
      >
        {label}
      </text>
    </g>
  );
}

function RoomLabel({
  x,
  y,
  eyebrow,
  title,
  note,
  titleSize = 22,
}: {
  x: number;
  y: number;
  eyebrow: string;
  title: string;
  note?: string;
  titleSize?: number;
}) {
  return (
    <g pointerEvents="none">
      <text x={x} y={y} className="of-eyebrow">
        {eyebrow}
      </text>
      <text x={x} y={y + 25} className="of-title" style={{ fontSize: titleSize }}>
        {title}
      </text>
      {note && (
        <text x={x} y={y + 45} className="of-note">
          {note}
        </text>
      )}
    </g>
  );
}

function Plant({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} pointerEvents="none">
      <ellipse cx="0" cy="0" rx="13" ry="5" fill="rgba(20,14,30,0.22)" />
      <path d="M-10 -3 L10 -3 L7.5 -22 L-7.5 -22 Z" fill="var(--of-pot)" />
      <path d="M-8 -22 H8" stroke="var(--of-pot-edge)" strokeWidth="2" />
      <g className="office-plant">
        <ellipse
          cx="-8"
          cy="-35"
          rx="8"
          ry="14"
          transform="rotate(-28 -8 -35)"
          fill="var(--of-leaf)"
        />
        <ellipse
          cx="8"
          cy="-35"
          rx="8"
          ry="14"
          transform="rotate(28 8 -35)"
          fill="var(--of-leaf)"
        />
        <ellipse cx="0" cy="-41" rx="7.5" ry="15" fill="var(--of-leaf-2)" />
        <ellipse
          cx="-3"
          cy="-30"
          rx="6"
          ry="11"
          transform="rotate(-50 -3 -30)"
          fill="var(--of-leaf-2)"
        />
        <ellipse
          cx="4"
          cy="-30"
          rx="6"
          ry="11"
          transform="rotate(48 4 -30)"
          fill="var(--of-leaf)"
        />
      </g>
    </g>
  );
}

function RoomHit({
  room,
  label,
  onOpen,
  children,
}: {
  room: OfficeRoomId;
  label: string;
  onOpen: (room: OfficeRoomId) => void;
  children: ReactNode;
}) {
  const rect = ROOM_RECTS[room === "followup" ? "corridor" : room];
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={label}
      className="office-room"
      onClick={() => onOpen(room)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(room);
        }
      }}
    >
      {children}
      <rect
        x={rect.x}
        y={rect.y}
        width={rect.w}
        height={rect.h}
        className="office-room-glow"
        pointerEvents="none"
      />
    </g>
  );
}

function FloorPatterns() {
  return (
    <defs>
      <pattern id="of-pat-sky" width="64" height="64" patternUnits="userSpaceOnUse">
        <rect width="64" height="64" fill="var(--of-floor-reception)" />
        <rect width="32" height="32" fill="var(--of-floor-reception-alt)" />
        <rect x="32" y="32" width="32" height="32" fill="var(--of-floor-reception-alt)" />
      </pattern>
      <pattern id="of-pat-wood-warm" width="96" height="72" patternUnits="userSpaceOnUse">
        <rect width="96" height="72" fill="var(--of-floor-outreach)" />
        <rect width="48" height="72" fill="var(--of-floor-outreach-alt)" />
        <path
          d="M48 0V72 M0 36H48 M48 24H96"
          fill="none"
          stroke="var(--of-floor-line)"
          strokeWidth="1.2"
        />
      </pattern>
      <pattern id="of-pat-carpet-green" width="22" height="22" patternUnits="userSpaceOnUse">
        <rect width="22" height="22" fill="var(--of-floor-reply)" />
        <circle cx="5" cy="5" r="1.3" fill="var(--of-floor-reply-alt)" />
        <circle cx="16" cy="16" r="1.3" fill="var(--of-floor-reply-alt)" />
      </pattern>
      <pattern id="of-pat-wood-light" width="96" height="72" patternUnits="userSpaceOnUse">
        <rect width="96" height="72" fill="var(--of-floor-corridor)" />
        <rect width="48" height="72" fill="var(--of-floor-corridor-alt)" />
        <path
          d="M48 0V72 M0 36H48 M48 24H96"
          fill="none"
          stroke="var(--of-floor-line)"
          strokeWidth="1.1"
        />
      </pattern>
      <pattern id="of-pat-rose" width="48" height="48" patternUnits="userSpaceOnUse">
        <rect width="48" height="48" fill="var(--of-floor-didntbuy)" />
        <path d="M48 0H0V48" fill="none" stroke="var(--of-floor-didntbuy-alt)" strokeWidth="2" />
      </pattern>
      <pattern id="of-pat-wood-boss" width="96" height="72" patternUnits="userSpaceOnUse">
        <rect width="96" height="72" fill="var(--of-floor-boss)" />
        <rect width="48" height="72" fill="var(--of-floor-boss-alt)" />
        <path
          d="M48 0V72 M0 36H48 M48 24H96"
          fill="none"
          stroke="var(--of-floor-line)"
          strokeWidth="1.2"
        />
      </pattern>
      <pattern id="of-pat-stone" width="56" height="56" patternUnits="userSpaceOnUse">
        <rect width="56" height="56" fill="var(--of-floor-records)" />
        <path d="M56 0H0V56" fill="none" stroke="var(--of-floor-records-alt)" strokeWidth="1.6" />
      </pattern>
      <pattern id="of-pat-break" width="56" height="56" patternUnits="userSpaceOnUse">
        <rect width="56" height="56" fill="var(--of-floor-break)" />
        <rect width="28" height="28" fill="var(--of-floor-break-alt)" />
        <rect x="28" y="28" width="28" height="28" fill="var(--of-floor-break-alt)" />
      </pattern>
      <pattern
        id="of-hatch"
        width="14"
        height="14"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <line x1="0" y1="0" x2="0" y2="14" stroke="var(--of-closed-hatch)" strokeWidth="4" />
      </pattern>
    </defs>
  );
}

function Windows() {
  const top = [260, 430, 730, 1010, 1310];
  const bottom = [448, 650, 920, 1180];
  return (
    <g pointerEvents="none">
      {top.map((x) => (
        <g key={`wt-${x}`}>
          <rect x={x} y={21} width={104} height={14} rx={3} fill="var(--of-window)" />
          <rect
            x={x}
            y={21}
            width={104}
            height={14}
            rx={3}
            fill="none"
            stroke="var(--of-wall-edge)"
            strokeWidth="1.6"
          />
          <path d={`M${x + 52} 22 V34`} stroke="var(--of-wall-edge)" strokeWidth="1.4" />
        </g>
      ))}
      {bottom.map((x) => (
        <g key={`wb-${x}`}>
          <rect x={x} y={965} width={104} height={14} rx={3} fill="var(--of-window)" />
          <rect
            x={x}
            y={965}
            width={104}
            height={14}
            rx={3}
            fill="none"
            stroke="var(--of-wall-edge)"
            strokeWidth="1.6"
          />
          <path d={`M${x + 52} 966 V978`} stroke="var(--of-wall-edge)" strokeWidth="1.4" />
        </g>
      ))}
    </g>
  );
}

function DoorThresholds() {
  const doors = Object.values(DOORS);
  return (
    <g pointerEvents="none">
      {doors.map((d) => {
        const y = d.side === "top" ? 408 : 576;
        return (
          <g key={d.x + d.side}>
            <rect
              x={d.x - d.width / 2}
              y={y}
              width={d.width}
              height={16}
              fill="var(--of-threshold)"
            />
            <rect
              x={d.x - d.width / 2}
              y={y}
              width={3}
              height={16}
              fill="var(--of-wall-edge)"
              opacity="0.55"
            />
            <rect
              x={d.x + d.width / 2 - 3}
              y={y}
              width={3}
              height={16}
              fill="var(--of-wall-edge)"
              opacity="0.55"
            />
          </g>
        );
      })}
      {/* front entrance on the left outer wall of Reception */}
      <rect x={20} y={160} width={16} height={88} fill="var(--of-threshold)" />
      <rect x={20} y={160} width={16} height={3} fill="var(--of-wall-edge)" opacity="0.55" />
      <rect x={20} y={245} width={16} height={3} fill="var(--of-wall-edge)" opacity="0.55" />
    </g>
  );
}

function OfficeFurniture({ data, needsYou, onOpenRoom, onOpenBoss }: MapProps) {
  const activeCampaigns = data.campaigns.filter((c) => c.status === "active").length;
  const stepCounts = [0, 0, 0, 0];
  for (const f of data.followups) stepCounts[followupBucket(f.followup_step)] += 1;
  const needLabel = `${needsYou} need${needsYou === 1 ? "s" : ""} you`;

  const reception = ROOM_RECTS.reception;
  const outreach = ROOM_RECTS.outreach;
  const reply = ROOM_RECTS.reply;
  const corridor = ROOM_RECTS.corridor;
  const didntbuy = ROOM_RECTS.didntbuy;
  const boss = ROOM_RECTS.boss;
  const records = ROOM_RECTS.records;
  const breakNook = ROOM_RECTS.break;

  return (
    <>
      <FloorPatterns />
      {/* backdrop + building */}
      <rect x="0" y="0" width="1500" height="1000" fill="var(--of-bg)" />
      <rect x="24" y="27" width="1460" height="960" rx="12" fill="rgba(18,12,28,0.22)" />
      <rect
        x="20"
        y="20"
        width="1460"
        height="960"
        rx="10"
        fill="var(--of-wall)"
        stroke="var(--of-wall-edge)"
        strokeWidth="2"
      />

      {/* ── RECEPTION (next build) ─────────────────────────────── */}
      <RoomHit
        room="reception"
        label="Open Reception — next build, waiting for signup events"
        onOpen={onOpenRoom}
      >
        <rect
          x={reception.x}
          y={reception.y}
          width={reception.w}
          height={reception.h}
          fill="url(#of-pat-sky)"
        />
        {/* doormat */}
        <rect
          x="42"
          y="172"
          width="46"
          height="92"
          rx="6"
          fill="var(--of-doormat)"
          stroke="var(--of-doormat-edge)"
        />
        <path
          d="M50 184 H80 M50 192 H80"
          stroke="var(--of-doormat-edge)"
          strokeWidth="2"
          opacity="0.5"
        />
        <rect x="156" y="246" width="160" height="56" rx="12" fill="rgba(20,14,30,0.16)" />
        <rect
          x="152"
          y="236"
          width="168"
          height="54"
          rx="12"
          fill="var(--of-wood)"
          stroke="var(--of-wood-edge)"
          strokeWidth="2"
        />
        <rect x="214" y="244" width="52" height="18" rx="4" fill="var(--of-metal-dark)" />
        <rect x="218" y="247" width="44" height="9" rx="2" fill="var(--of-screen)" />
        <rect x="198" y="270" width="58" height="10" rx="4" fill="var(--of-metal)" />
        <circle cx="292" cy="264" r="5" fill="var(--of-mug)" />
        <path d="M297 262 Q302 264 297 267" fill="none" stroke="var(--of-mug)" strokeWidth="1.5" />
        {/* empty waiting bench */}
        <rect
          x="232"
          y="346"
          width="86"
          height="38"
          rx="9"
          fill="var(--of-sofa)"
          stroke="var(--of-sofa-edge)"
        />
        <rect x="238" y="351" width="36" height="20" rx="6" fill="var(--of-sofa-cushion)" />
        <rect x="276" y="351" width="36" height="20" rx="6" fill="var(--of-sofa-cushion)" />
        <Plant x={70} y={380} scale={0.92} />
        <rect
          x="36"
          y="36"
          width="296"
          height="372"
          fill="var(--of-closed-tint)"
          pointerEvents="none"
        />
        <rect
          x="36"
          y="36"
          width="296"
          height="372"
          fill="url(#of-hatch)"
          opacity="0.5"
          pointerEvents="none"
        />
        <RoomLabel
          x={52}
          y={62}
          eyebrow="DOOR AGENT"
          title="Reception"
          note="Front door · not connected yet"
        />
        <Pill right={316} y={48} label="NEXT BUILD" tone="dashed" />
        {/* small lock sign on the desk */}
        <g transform="translate(162 258)" pointerEvents="none">
          <rect
            x="0"
            y="0"
            width="34"
            height="22"
            rx="5"
            fill="var(--of-pill-bg)"
            stroke="var(--of-pill-border)"
            strokeDasharray="3 2"
          />
          <rect
            x="14"
            y="8"
            width="7"
            height="6"
            rx="1.5"
            fill="none"
            stroke="var(--of-label-muted)"
            strokeWidth="1.4"
          />
          <path
            d="M15.5 8 V6.5 A2 2 0 0 1 19.5 6.5 V8"
            fill="none"
            stroke="var(--of-label-muted)"
            strokeWidth="1.4"
          />
        </g>
      </RoomHit>

      {/* ── OUTREACH ROOM ──────────────────────────────────────── */}
      <RoomHit
        room="outreach"
        label={`Open Outreach room — ${activeCampaigns} active campaigns, ${data.sentToday} sent today`}
        onOpen={onOpenRoom}
      >
        <rect
          x={outreach.x}
          y={outreach.y}
          width={outreach.w}
          height={outreach.h}
          fill="url(#of-pat-wood-warm)"
        />
        <rect
          x="486"
          y="120"
          width="214"
          height="160"
          rx="18"
          fill="var(--of-rug-warm)"
          stroke="var(--of-rug-warm-edge)"
          strokeWidth="2"
        />
        {/* agent desk */}
        <rect x="520" y="204" width="160" height="52" rx="11" fill="rgba(20,14,30,0.18)" />
        <rect
          x="514"
          y="192"
          width="168"
          height="56"
          rx="11"
          fill="var(--of-wood)"
          stroke="var(--of-wood-edge)"
          strokeWidth="2"
        />
        <rect x="574" y="198" width="56" height="22" rx="4" fill="var(--of-metal-dark)" />
        <rect
          x="579"
          y="202"
          width="46"
          height="12"
          rx="2"
          fill="var(--of-screen)"
          className="office-screen"
        />
        <rect x="576" y="228" width="52" height="9" rx="3" fill="var(--of-metal)" />
        <rect x="530" y="206" width="28" height="18" rx="2" fill="var(--of-paper)" />
        <path d="M534 211 H554 M534 216 H550" stroke="var(--of-paper-line)" strokeWidth="1.5" />
        <circle cx="660" cy="204" r="6" fill="var(--of-mug)" />
        <path d="M666 202 Q672 204 666 208" fill="none" stroke="var(--of-mug)" strokeWidth="1.5" />
        {/* chair behind desk */}
        <rect
          x="582"
          y="168"
          width="26"
          height="24"
          rx="8"
          fill="var(--of-chair)"
          stroke="var(--of-chair-edge)"
        />
        {/* side worktable + mail */}
        <rect x="366" y="300" width="100" height="56" rx="10" fill="rgba(20,14,30,0.16)" />
        <rect
          x="364"
          y="290"
          width="102"
          height="58"
          rx="10"
          fill="var(--of-table)"
          stroke="var(--of-table-edge)"
          strokeWidth="2"
        />
        <rect
          x="374"
          y="300"
          width="28"
          height="20"
          rx="2"
          fill="var(--of-paper)"
          transform="rotate(-6 374 300)"
        />
        <rect
          x="408"
          y="306"
          width="26"
          height="18"
          rx="2"
          fill="var(--of-paper)"
          transform="rotate(5 408 306)"
        />
        <rect x="438" y="298" width="18" height="24" rx="2" fill="var(--of-paper)" />
        <circle cx="450" cy="334" r="5" fill="var(--of-mug)" />
        {/* campaign board (real counts) */}
        <rect x="748" y="96" width="154" height="66" rx="9" fill="rgba(20,14,30,0.14)" />
        <rect
          x="744"
          y="90"
          width="154"
          height="66"
          rx="9"
          fill="var(--of-board)"
          stroke="var(--of-board-edge)"
          strokeWidth="2"
        />
        <text x="821" y="106" textAnchor="middle" className="of-board-label">
          CAMPAIGNS
        </text>
        <text x="784" y="133" textAnchor="middle" className="of-board-number">
          {activeCampaigns}
        </text>
        <text x="784" y="147" textAnchor="middle" className="of-board-caption">
          ACTIVE
        </text>
        <text x="858" y="133" textAnchor="middle" className="of-board-number">
          {data.sentToday}
        </text>
        <text x="858" y="147" textAnchor="middle" className="of-board-caption">
          SENT TODAY
        </text>
        {/* copier / printer */}
        <rect x="812" y="308" width="78" height="66" rx="9" fill="rgba(20,14,30,0.18)" />
        <rect
          x="808"
          y="300"
          width="78"
          height="68"
          rx="9"
          fill="var(--of-metal)"
          stroke="var(--of-metal-dark)"
          strokeWidth="2"
        />
        <rect x="816" y="308" width="62" height="18" rx="4" fill="var(--of-metal-dark)" />
        <rect x="822" y="312" width="26" height="10" rx="2" fill="var(--of-paper)" />
        <circle cx="872" cy="314" r="3.5" fill="var(--of-green)" className="office-blink" />
        <rect
          x="818"
          y="336"
          width="58"
          height="22"
          rx="3"
          fill="var(--of-metal-dark)"
          opacity="0.55"
        />
        <rect
          x="826"
          y="340"
          width="42"
          height="5"
          rx="2.5"
          fill="var(--of-paper)"
          opacity="0.75"
        />
        <Plant x={894} y={388} scale={0.85} />
        <RoomLabel
          x={366}
          y={62}
          eyebrow="COLD EMAIL AGENT"
          title="Outreach room"
          note={`${activeCampaigns} active campaign${activeCampaigns === 1 ? "" : "s"} · ${data.sentToday} sent today · ${data.queuedEmails} in queue`}
        />
      </RoomHit>

      {/* ── REPLY ROOM ─────────────────────────────────────────── */}
      <RoomHit
        room="reply"
        label={`Open Reply room — ${data.repliedLeads} replied, ${data.pausedReplies} need${data.pausedReplies === 1 ? "s" : ""} you`}
        onOpen={onOpenRoom}
      >
        <rect
          x={reply.x}
          y={reply.y}
          width={reply.w}
          height={reply.h}
          fill="url(#of-pat-carpet-green)"
        />
        <rect
          x="1108"
          y="126"
          width="196"
          height="154"
          rx="18"
          fill="var(--of-rug-green)"
          stroke="var(--of-rug-green-edge)"
          strokeWidth="2"
        />
        {/* lounge sofa */}
        <rect x="950" y="246" width="60" height="142" rx="12" fill="rgba(20,14,30,0.16)" />
        <rect x="946" y="240" width="14" height="140" rx="6" fill="var(--of-sofa-edge)" />
        <rect
          x="956"
          y="240"
          width="52"
          height="140"
          rx="10"
          fill="var(--of-sofa)"
          stroke="var(--of-sofa-edge)"
          strokeWidth="2"
        />
        <rect x="962" y="246" width="40" height="58" rx="6" fill="var(--of-sofa-cushion)" />
        <rect x="962" y="310" width="40" height="62" rx="6" fill="var(--of-sofa-cushion)" />
        {/* coffee table */}
        <rect x="1030" y="300" width="58" height="56" rx="10" fill="rgba(20,14,30,0.16)" />
        <rect
          x="1028"
          y="294"
          width="58"
          height="56"
          rx="10"
          fill="var(--of-table)"
          stroke="var(--of-table-edge)"
          strokeWidth="2"
        />
        <circle cx="1056" cy="320" r="5" fill="var(--of-mug)" />
        <rect
          x="1048"
          y="334"
          width="24"
          height="10"
          rx="2"
          fill="var(--of-paper)"
          transform="rotate(-8 1048 334)"
        />
        {/* side table right */}
        <circle cx="1361" cy="338" r="36" fill="rgba(20,14,30,0.16)" />
        <circle
          cx="1361"
          cy="334"
          r="36"
          fill="var(--of-table)"
          stroke="var(--of-table-edge)"
          strokeWidth="2"
        />
        <circle cx="1361" cy="334" r="5" fill="var(--of-mug)" />
        <circle cx="1350" cy="326" r="4" fill="var(--of-green)" />
        {/* agent desk */}
        <rect x="1112" y="192" width="172" height="54" rx="11" fill="rgba(20,14,30,0.18)" />
        <rect
          x="1108"
          y="180"
          width="176"
          height="58"
          rx="11"
          fill="var(--of-wood)"
          stroke="var(--of-wood-edge)"
          strokeWidth="2"
        />
        <rect x="1164" y="187" width="58" height="22" rx="4" fill="var(--of-metal-dark)" />
        <rect
          x="1169"
          y="191"
          width="48"
          height="12"
          rx="2"
          fill="var(--of-screen)"
          className="office-screen"
        />
        <rect x="1168" y="217" width="52" height="9" rx="3" fill="var(--of-metal)" />
        <rect x="1120" y="194" width="26" height="18" rx="2" fill="var(--of-paper)" />
        <path d="M1124 199 H1142 M1124 204 H1138" stroke="var(--of-paper-line)" strokeWidth="1.5" />
        <circle
          cx="1262"
          cy="204"
          r="15"
          fill="none"
          stroke="var(--of-metal-dark)"
          strokeWidth="3"
        />
        <rect x="1248" y="202" width="7" height="12" rx="3" fill="var(--of-metal-dark)" />
        <rect x="1268" y="202" width="7" height="12" rx="3" fill="var(--of-metal-dark)" />
        <rect
          x="1187"
          y="158"
          width="26"
          height="24"
          rx="8"
          fill="var(--of-chair)"
          stroke="var(--of-chair-edge)"
        />
        <Plant x={1436} y={386} scale={0.84} />
        <RoomLabel
          x={952}
          y={62}
          eyebrow="REPLY AGENT"
          title="Reply room"
          note={`${data.repliedLeads} replied · ${data.aiHandledLeads} AI answered · ${data.pausedReplies} need${data.pausedReplies === 1 ? "s" : ""} you`}
        />
        {data.pausedReplies > 0 && (
          <Pill
            right={1444}
            y={48}
            label={`${data.pausedReplies} need${data.pausedReplies === 1 ? "s" : ""} you`}
            tone="amber"
          />
        )}
      </RoomHit>

      {/* ── FOLLOW-UP CORRIDOR ─────────────────────────────────── */}
      <RoomHit
        room="followup"
        label={`Open Follow-up corridor — ${data.followupsTotal} active sequences`}
        onOpen={onOpenRoom}
      >
        <rect
          x={corridor.x}
          y={corridor.y}
          width={corridor.w}
          height={corridor.h}
          fill="url(#of-pat-wood-light)"
        />
        <rect
          x="230"
          y="468"
          width="1192"
          height="84"
          rx="22"
          fill="var(--of-runner)"
          stroke="var(--of-runner-edge)"
          strokeWidth="2"
        />
        <rect
          x="240"
          y="476"
          width="1172"
          height="68"
          rx="16"
          fill="none"
          stroke="var(--of-runner-edge)"
          strokeWidth="1.2"
          strokeDasharray="6 6"
          opacity="0.55"
        />
        {STAGE_CENTERS.map((cx, i) => (
          <g key={cx}>
            <rect
              x={cx - 62}
              y="482"
              width="124"
              height="66"
              rx="14"
              fill="var(--of-stage-mat)"
              stroke="var(--of-stage-border)"
              strokeWidth="1.6"
              strokeDasharray="5 4"
            />
            <rect
              x={cx - 48}
              y="438"
              width="96"
              height="24"
              rx="12"
              fill="var(--of-pill-bg)"
              stroke="var(--of-stage-border)"
              strokeWidth="1.4"
            />
            <text x={cx} y="454.5" textAnchor="middle" className="of-stage-label">
              {FOLLOWUP_STAGE_LABELS[i]} · {stepCounts[i]}
            </text>
          </g>
        ))}
        <Plant x={58} y={554} scale={0.82} />
        <Plant x={1438} y={552} scale={0.82} />
        <RoomLabel
          x={56}
          y={448}
          eyebrow="FOLLOW-UP AGENT"
          title="Follow-up corridor"
          note={`${data.followupsTotal} active sequence${data.followupsTotal === 1 ? "" : "s"}`}
          titleSize={20}
        />
      </RoomHit>

      {/* ── DIDN'T BUY YET (next build) ────────────────────────── */}
      <RoomHit
        room="didntbuy"
        label="Open Didn't buy yet room — next build, waiting for signup events"
        onOpen={onOpenRoom}
      >
        <rect
          x={didntbuy.x}
          y={didntbuy.y}
          width={didntbuy.w}
          height={didntbuy.h}
          fill="url(#of-pat-rose)"
        />
        <rect x="128" y="756" width="160" height="52" rx="11" fill="rgba(20,14,30,0.18)" />
        <rect
          x="124"
          y="744"
          width="168"
          height="56"
          rx="11"
          fill="var(--of-wood)"
          stroke="var(--of-wood-edge)"
          strokeWidth="2"
        />
        <rect x="180" y="750" width="52" height="20" rx="4" fill="var(--of-metal-dark)" />
        <rect x="184" y="753" width="44" height="11" rx="2" fill="var(--of-screen)" opacity="0.6" />
        <rect x="190" y="778" width="46" height="9" rx="3" fill="var(--of-metal)" opacity="0.7" />
        <rect x="136" y="756" width="26" height="18" rx="2" fill="var(--of-paper)" />
        <rect
          x="202"
          y="724"
          width="26"
          height="22"
          rx="8"
          fill="var(--of-chair)"
          stroke="var(--of-chair-edge)"
        />
        {/* filing cabinet */}
        <rect
          x="62"
          y="770"
          width="50"
          height="66"
          rx="6"
          fill="var(--of-metal)"
          stroke="var(--of-metal-dark)"
          strokeWidth="2"
        />
        <path d="M62 792 H112 M62 814 H112" stroke="var(--of-metal-dark)" strokeWidth="1.5" />
        <rect x="80" y="780" width="14" height="4" rx="2" fill="var(--of-metal-dark)" />
        <rect x="80" y="802" width="14" height="4" rx="2" fill="var(--of-metal-dark)" />
        <rect x="80" y="824" width="14" height="4" rx="2" fill="var(--of-metal-dark)" />
        {/* empty waiting bench */}
        <rect
          x="214"
          y="884"
          width="98"
          height="46"
          rx="10"
          fill="var(--of-sofa)"
          stroke="var(--of-sofa-edge)"
        />
        <rect x="221" y="890" width="40" height="24" rx="6" fill="var(--of-sofa-cushion)" />
        <rect x="265" y="890" width="40" height="24" rx="6" fill="var(--of-sofa-cushion)" />
        <Plant x={70} y={928} scale={0.85} />
        <rect
          x="36"
          y="592"
          width="296"
          height="372"
          fill="var(--of-closed-tint)"
          pointerEvents="none"
        />
        <rect
          x="36"
          y="592"
          width="296"
          height="372"
          fill="url(#of-hatch)"
          opacity="0.5"
          pointerEvents="none"
        />
        <RoomLabel
          x={52}
          y={618}
          eyebrow="LIFECYCLE AGENT"
          title="Didn't buy yet"
          note="Waiting on signup events"
          titleSize={20}
        />
        <Pill right={316} y={604} label="NEXT BUILD" tone="dashed" />
      </RoomHit>

      {/* ── BOSS OFFICE ────────────────────────────────────────── */}
      <g
        role="button"
        tabIndex={0}
        aria-label={
          needsYou > 0
            ? `Open Boss office — ${needsYou} thing${needsYou === 1 ? "" : "s"} need${needsYou === 1 ? "s" : ""} you`
            : "Open Boss office"
        }
        className="office-room"
        onClick={onOpenBoss}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onOpenBoss();
          }
        }}
      >
        <rect x={boss.x} y={boss.y} width={boss.w} height={boss.h} fill="url(#of-pat-wood-boss)" />
        <rect
          x="448"
          y="654"
          width="302"
          height="262"
          rx="24"
          fill="var(--of-rug-violet)"
          stroke="var(--of-rug-violet-edge)"
          strokeWidth="2"
        />
        <rect
          x="462"
          y="668"
          width="274"
          height="234"
          rx="16"
          fill="none"
          stroke="var(--of-rug-violet-edge)"
          strokeWidth="1.2"
          strokeDasharray="7 6"
          opacity="0.6"
        />
        {/* sofa along left wall */}
        <rect x="356" y="700" width="14" height="142" rx="6" fill="var(--of-sofa-edge)" />
        <rect
          x="366"
          y="700"
          width="50"
          height="142"
          rx="10"
          fill="var(--of-sofa)"
          stroke="var(--of-sofa-edge)"
          strokeWidth="2"
        />
        <rect x="372" y="706" width="38" height="60" rx="6" fill="var(--of-sofa-cushion)" />
        <rect x="372" y="770" width="38" height="64" rx="6" fill="var(--of-sofa-cushion)" />
        {/* coffee table */}
        <rect x="452" y="752" width="58" height="50" rx="10" fill="rgba(20,14,30,0.16)" />
        <rect
          x="450"
          y="746"
          width="58"
          height="50"
          rx="10"
          fill="var(--of-table)"
          stroke="var(--of-table-edge)"
          strokeWidth="2"
        />
        <rect
          x="460"
          y="756"
          width="24"
          height="16"
          rx="2"
          fill="var(--of-paper)"
          transform="rotate(-7 460 756)"
        />
        <circle cx="492" cy="778" r="5" fill="var(--of-mug)" />
        {/* executive desk */}
        <rect x="524" y="722" width="172" height="84" rx="15" fill="rgba(20,14,30,0.2)" />
        <rect
          x="518"
          y="712"
          width="172"
          height="86"
          rx="14"
          fill="var(--of-wood-dark)"
          stroke="var(--of-wood-edge)"
          strokeWidth="2"
        />
        <rect x="536" y="726" width="128" height="56" rx="8" fill="var(--of-desk-inset)" />
        <rect x="582" y="730" width="50" height="24" rx="4" fill="var(--of-metal-dark)" />
        <rect
          x="586"
          y="734"
          width="42"
          height="15"
          rx="2"
          fill="var(--of-screen)"
          className="office-screen"
        />
        <rect x="548" y="758" width="30" height="18" rx="2" fill="var(--of-paper)" />
        <path d="M552 763 H572 M552 768 H568" stroke="var(--of-paper-line)" strokeWidth="1.4" />
        <circle cx="636" cy="748" r="8" fill="var(--of-metal-dark)" />
        <path d="M632 746 Q636 742 640 746" fill="none" stroke="var(--of-metal)" strokeWidth="2" />
        {/* permission slips pile (real count) */}
        {needsYou > 0 && (
          <g className="office-pulse">
            <ellipse cx="656" cy="760" rx="24" ry="17" fill="var(--of-amber-glow)" opacity="0.55" />
            <rect
              x="640"
              y="746"
              width="32"
              height="24"
              rx="3"
              fill="var(--of-amber-bg)"
              stroke="var(--of-amber-border)"
              strokeWidth="1.6"
              transform="rotate(-8 656 758)"
            />
            <rect
              x="644"
              y="742"
              width="32"
              height="24"
              rx="3"
              fill="var(--of-amber-bg)"
              stroke="var(--of-amber-border)"
              strokeWidth="1.6"
              transform="rotate(6 660 754)"
            />
            <text
              x="660"
              y="761"
              textAnchor="middle"
              fontSize="11"
              fontWeight="800"
              fill="var(--of-amber-fg)"
              transform="rotate(6 660 754)"
            >
              {needsYou}
            </text>
          </g>
        )}
        {/* boss chair */}
        <rect
          x="592"
          y="684"
          width="30"
          height="26"
          rx="9"
          fill="var(--of-chair)"
          stroke="var(--of-chair-edge)"
        />
        {/* bookshelf along right wall */}
        <rect
          x="778"
          y="634"
          width="52"
          height="216"
          rx="7"
          fill="var(--of-wood-dark)"
          stroke="var(--of-wood-edge)"
          strokeWidth="2"
        />
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}>
            <rect
              x="784"
              y={644 + i * 40}
              width="40"
              height="4"
              rx="2"
              fill="var(--of-wood-edge)"
              opacity="0.55"
            />
            <rect x="785" y={650 + i * 40} width="7" height="22" rx="1.5" fill="var(--of-book-a)" />
            <rect x="794" y={652 + i * 40} width="6" height="20" rx="1.5" fill="var(--of-book-b)" />
            <rect x="802" y={649 + i * 40} width="7" height="23" rx="1.5" fill="var(--of-book-c)" />
            <rect x="811" y={653 + i * 40} width="6" height="19" rx="1.5" fill="var(--of-book-b)" />
          </g>
        ))}
        {/* floor lamp + plant */}
        <g>
          <circle cx="774" cy="892" r="26" fill="var(--of-lamp-glow)" opacity="0.35" />
          <circle
            cx="774"
            cy="892"
            r="15"
            fill="var(--of-lamp)"
            stroke="var(--of-lamp-edge)"
            strokeWidth="2"
          />
          <circle cx="774" cy="892" r="4" fill="var(--of-lamp-edge)" />
        </g>
        <Plant x={806} y={932} scale={0.85} />
        <Plant x={372} y={930} scale={0.85} />
        <RoomLabel
          x={366}
          y={618}
          eyebrow="BOSS OFFICE"
          title="Boss office"
          note="Brings only decisions to you"
        />
        {needsYou > 0 && <Pill right={816} y={604} label={needLabel} tone="amber" />}
        <rect
          x={boss.x}
          y={boss.y}
          width={boss.w}
          height={boss.h}
          className="office-room-glow"
          pointerEvents="none"
        />
      </g>

      {/* ── RECORDS ROOM ───────────────────────────────────────── */}
      <RoomHit
        room="records"
        label={`Open Records room — ${data.contactsTotal} contacts on file`}
        onOpen={onOpenRoom}
      >
        <rect
          x={records.x}
          y={records.y}
          width={records.w}
          height={records.h}
          fill="url(#of-pat-stone)"
        />
        {[0, 1].map((col) =>
          [0, 1].map((row) => {
            const x = col === 0 ? 862 : 1054;
            const y = 710 + row * 92;
            return (
              <g key={`${col}-${row}`}>
                <rect
                  x={x + 4}
                  y={y + 5}
                  width="60"
                  height="84"
                  rx="7"
                  fill="rgba(20,14,30,0.18)"
                />
                <rect
                  x={x}
                  y={y}
                  width="60"
                  height="84"
                  rx="7"
                  fill="var(--of-metal)"
                  stroke="var(--of-metal-dark)"
                  strokeWidth="2"
                />
                <path
                  d={`M${x} ${y + 28} H${x + 60} M${x} ${y + 56} H${x + 60}`}
                  stroke="var(--of-metal-dark)"
                  strokeWidth="1.6"
                />
                <rect
                  x={x + 22}
                  y={y + 10}
                  width="16"
                  height="5"
                  rx="2.5"
                  fill="var(--of-metal-dark)"
                />
                <rect
                  x={x + 22}
                  y={y + 38}
                  width="16"
                  height="5"
                  rx="2.5"
                  fill="var(--of-metal-dark)"
                />
                <rect
                  x={x + 22}
                  y={y + 66}
                  width="16"
                  height="5"
                  rx="2.5"
                  fill="var(--of-metal-dark)"
                />
              </g>
            );
          }),
        )}
        {/* reading table + open folder */}
        <rect x="936" y="886" width="102" height="54" rx="10" fill="rgba(20,14,30,0.16)" />
        <rect
          x="932"
          y="878"
          width="102"
          height="54"
          rx="10"
          fill="var(--of-table)"
          stroke="var(--of-table-edge)"
          strokeWidth="2"
        />
        <rect
          x="948"
          y="888"
          width="32"
          height="24"
          rx="2"
          fill="var(--of-paper)"
          transform="rotate(-6 948 888)"
        />
        <rect
          x="966"
          y="886"
          width="32"
          height="24"
          rx="2"
          fill="var(--of-paper)"
          transform="rotate(6 966 886)"
        />
        <path d="M972 892 H990 M972 897 H986" stroke="var(--of-paper-line)" strokeWidth="1.4" />
        {/* archive boxes */}
        <rect
          x="1060"
          y="904"
          width="52"
          height="40"
          rx="4"
          fill="var(--of-box)"
          stroke="var(--of-box-edge)"
          strokeWidth="2"
        />
        <path d="M1060 916 H1112" stroke="var(--of-box-edge)" strokeWidth="2" />
        <rect x="1068" y="920" width="20" height="9" rx="2" fill="var(--of-paper)" />
        <rect
          x="1066"
          y="892"
          width="42"
          height="16"
          rx="3"
          fill="var(--of-box)"
          stroke="var(--of-box-edge)"
          strokeWidth="2"
        />
        <Plant x={880} y={930} scale={0.8} />
        <RoomLabel
          x={866}
          y={618}
          eyebrow="ARCHIVE"
          title="Records room"
          note={`${data.contactsTotal} contact${data.contactsTotal === 1 ? "" : "s"} · ${data.campaigns.length} campaign${data.campaigns.length === 1 ? "" : "s"}`}
          titleSize={20}
        />
      </RoomHit>

      {/* ── BREAK NOOK ─────────────────────────────────────────── */}
      <g aria-label="Break nook — where agents take breaks">
        <rect
          x={breakNook.x}
          y={breakNook.y}
          width={breakNook.w}
          height={breakNook.h}
          fill="url(#of-pat-break)"
        />
        {/* fridge */}
        <rect x="1400" y="634" width="58" height="88" rx="9" fill="rgba(20,14,30,0.18)" />
        <rect
          x="1396"
          y="628"
          width="58"
          height="88"
          rx="9"
          fill="var(--of-metal)"
          stroke="var(--of-metal-dark)"
          strokeWidth="2"
        />
        <path d="M1425 630 V714" stroke="var(--of-metal-dark)" strokeWidth="1.6" />
        <rect x="1416" y="656" width="4" height="18" rx="2" fill="var(--of-metal-dark)" />
        <rect x="1430" y="656" width="4" height="18" rx="2" fill="var(--of-metal-dark)" />
        <rect x="1404" y="638" width="14" height="14" rx="3" fill="var(--of-paper)" opacity="0.8" />
        {/* water cooler */}
        <rect
          x="1162"
          y="688"
          width="34"
          height="44"
          rx="7"
          fill="var(--of-metal)"
          stroke="var(--of-metal-dark)"
          strokeWidth="2"
        />
        <circle
          cx="1179"
          cy="702"
          r="13"
          fill="var(--of-water)"
          stroke="var(--of-water-edge)"
          strokeWidth="2"
        />
        <path
          d="M1173 696 Q1176 692 1181 692"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.7"
        />
        <rect x="1172" y="722" width="14" height="5" rx="2" fill="var(--of-metal-dark)" />
        {/* break table + chairs */}
        <circle cx="1291" cy="764" r="55" fill="rgba(20,14,30,0.16)" />
        <circle
          cx="1291"
          cy="758"
          r="55"
          fill="var(--of-table)"
          stroke="var(--of-table-edge)"
          strokeWidth="2"
        />
        <circle
          cx="1291"
          cy="758"
          r="41"
          fill="none"
          stroke="var(--of-table-edge)"
          strokeWidth="1.2"
          opacity="0.45"
        />
        <circle cx="1270" cy="746" r="6" fill="var(--of-mug)" />
        <circle cx="1312" cy="778" r="6" fill="var(--of-mug)" />
        <circle cx="1302" cy="736" r="8" fill="var(--of-green)" opacity="0.85" />
        {[
          [1218, 786],
          [1364, 786],
          [1290, 850],
        ].map(([cx, cy]) => (
          <g key={`${cx}-${cy}`}>
            <rect x={cx + 4} y={cy + 4} width="26" height="24" rx="8" fill="rgba(20,14,30,0.16)" />
            <rect
              x={cx - 13}
              y={cy - 12}
              width="26"
              height="24"
              rx="8"
              fill="var(--of-chair)"
              stroke="var(--of-chair-edge)"
            />
          </g>
        ))}
        {/* kitchen counter along bottom wall */}
        <rect x="1160" y="904" width="288" height="50" rx="8" fill="rgba(20,14,30,0.18)" />
        <rect
          x="1158"
          y="898"
          width="290"
          height="50"
          rx="8"
          fill="var(--of-counter)"
          stroke="var(--of-counter-edge)"
          strokeWidth="2"
        />
        <rect
          x="1170"
          y="907"
          width="88"
          height="34"
          rx="6"
          fill="var(--of-counter-top)"
          stroke="var(--of-counter-edge)"
          strokeWidth="1.4"
        />
        {/* sink */}
        <rect x="1244" y="912" width="70" height="26" rx="8" fill="var(--of-metal-dark)" />
        <rect x="1252" y="917" width="54" height="16" rx="5" fill="var(--of-water)" opacity="0.6" />
        <path
          d="M1279 911 V899 Q1279 894 1288 894"
          fill="none"
          stroke="var(--of-metal)"
          strokeWidth="3"
          strokeLinecap="round"
        />
        {/* coffee machine */}
        <rect x="1364" y="906" width="58" height="36" rx="7" fill="var(--of-metal-dark)" />
        <rect x="1372" y="912" width="26" height="20" rx="4" fill="var(--of-metal)" />
        <rect x="1404" y="914" width="12" height="8" rx="2" fill="var(--of-screen)" />
        <rect x="1380" y="942" width="22" height="8" rx="3" fill="var(--of-mug)" />
        <g className="office-steam" pointerEvents="none">
          <circle cx="1390" cy="898" r="4" fill="var(--of-steam)" />
          <circle cx="1396" cy="890" r="3" fill="var(--of-steam)" />
          <circle cx="1386" cy="886" r="2.5" fill="var(--of-steam)" />
        </g>
        <Plant x={1440} y={884} scale={0.78} />
        <RoomLabel
          x={1168}
          y={618}
          eyebrow="BREAK NOOK"
          title="Break nook"
          note="Coffee, water & breathers"
          titleSize={20}
        />
      </g>

      <DoorThresholds />
      <Windows />
    </>
  );
}

export const OfficeFloorMap = memo(OfficeFurniture);
export type { FloorRoomKey };
