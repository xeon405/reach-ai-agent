import { cn } from "@/lib/utils";

// ============================================================================
// SPRITES — tiny top-down-ish game characters that live on the office floor.
// Agents have fixed looks matching their roles; contacts get a deterministic
// look from their real row so the same person always looks the same.
// Anchor point is the feet (0, 0); everything is drawn upward from there.
// ============================================================================

export type SpriteVariant = "boss" | "outreach" | "followup" | "reply" | "door" | "lifecycle";

type Palette = {
  shirt: string;
  shirtShade: string;
  skin: string;
  skinShade: string;
  hair: string;
  pants: string;
  detail?: string;
};

const AGENT_PALETTES: Record<SpriteVariant, Palette> = {
  boss: {
    shirt: "#1e293b",
    shirtShade: "#0f172a",
    skin: "#e8b48f",
    skinShade: "#d99d76",
    hair: "#111827",
    pants: "#0f172a",
    detail: "#ef4444",
  },
  outreach: {
    shirt: "#f59e0b",
    shirtShade: "#d97706",
    skin: "#f1c27d",
    skinShade: "#e0ad65",
    hair: "#5b3a1f",
    pants: "#475569",
    detail: "#fbbf24",
  },
  followup: {
    shirt: "#fb923c",
    shirtShade: "#ea580c",
    skin: "#d9a06b",
    skinShade: "#c48b58",
    hair: "#3f2a1a",
    pants: "#431407",
    detail: "#fdba74",
  },
  reply: {
    shirt: "#10b981",
    shirtShade: "#059669",
    skin: "#c68642",
    skinShade: "#b27635",
    hair: "#2f1b12",
    pants: "#334155",
    detail: "#111827",
  },
  door: {
    shirt: "#38bdf8",
    shirtShade: "#0ea5e9",
    skin: "#d9a06b",
    skinShade: "#c48b58",
    hair: "#7aaed6",
    pants: "#1e3a5f",
    detail: "#0f172a",
  },
  lifecycle: {
    shirt: "#fb7185",
    shirtShade: "#e11d48",
    skin: "#f6d0b1",
    skinShade: "#e6b995",
    hair: "#7c4a2d",
    pants: "#4c1d24",
    detail: "#fda4af",
  },
};

const CONTACT_SHIRTS = [
  ["#f59e0b", "#d97706"],
  ["#3b82f6", "#2563eb"],
  ["#10b981", "#059669"],
  ["#ec4899", "#db2777"],
  ["#8b5cf6", "#7c3aed"],
  ["#ef4444", "#dc2626"],
  ["#14b8a6", "#0d9488"],
  ["#f97316", "#ea580c"],
];
const CONTACT_SKINS = ["#f1c27d", "#e8b48f", "#c68642", "#d9a06b", "#f6d0b1", "#a86b3c"];
const CONTACT_HAIRS = ["#3f2a1a", "#1f2937", "#6b4423", "#0f172a", "#8a5a2b", "#cbd5e1"];

function spriteHash(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function AgentSprite({
  variant,
  className,
}: {
  variant: SpriteVariant;
  className?: string;
}) {
  const p = AGENT_PALETTES[variant];
  return (
    <g className={cn("office-sprite", className)}>
      <ellipse cx="0" cy="0" rx="12" ry="4.5" fill="rgba(20,14,30,0.24)" />
      {/* legs */}
      <rect
        x="-7"
        y="-9"
        width="5.5"
        height="9"
        rx="2.75"
        fill={p.pants}
        className="office-leg-l"
      />
      <rect
        x="1.5"
        y="-9"
        width="5.5"
        height="9"
        rx="2.75"
        fill={p.pants}
        className="office-leg-r"
      />
      {/* arms */}
      <rect x="-14" y="-27" width="5" height="16" rx="2.5" fill={p.shirtShade} />
      <rect x="9" y="-27" width="5" height="16" rx="2.5" fill={p.shirtShade} />
      {/* torso */}
      <rect x="-10" y="-29" width="20" height="22" rx="8" fill={p.shirt} />
      {variant === "boss" && (
        <>
          <path d="M-4.5 -29 L0 -18 L4.5 -29 Z" fill="#f8fafc" />
          <path d="M0 -23 L-2 -19.5 L0 -10.5 L2 -19.5 Z" fill={p.detail} />
        </>
      )}
      {variant !== "boss" && (
        <path
          d="M-3.5 -29 Q0 -25 3.5 -29"
          fill="none"
          stroke="rgba(0,0,0,0.16)"
          strokeWidth="1.2"
        />
      )}
      {/* head */}
      {variant === "door" ? (
        <>
          <path
            d="M0 -48 C-9.5 -48 -14 -40 -14 -33 C-14 -27 -11 -23 -7 -21 L7 -21 C11 -23 14 -27 14 -33 C14 -40 9.5 -48 0 -48 Z"
            fill={p.hair}
          />
          <path d="M-7 -21 Q0 -16 7 -21 L8 -17.5 Q0 -12 -8 -17.5 Z" fill={p.shirtShade} />
          <circle cx="0" cy="-35" r="8.8" fill={p.skin} />
          <path
            d="M-8.5 -37 C-7.5 -43.5 -4 -46 0 -46 C4 -46 7.5 -43.5 8.5 -37 C6 -42 3.5 -43.5 0 -43.5 C-3.5 -43.5 -6 -42 -8.5 -37 Z"
            fill={p.hair}
          />
        </>
      ) : (
        <>
          <circle cx="0" cy="-36" r="9.5" fill={p.skin} />
          <circle cx="-9.4" cy="-35" r="1.8" fill={p.skinShade} />
          <circle cx="9.4" cy="-35" r="1.8" fill={p.skinShade} />
          {variant === "lifecycle" && <circle cx="0" cy="-46" r="4" fill={p.hair} />}
          {variant === "outreach" ? (
            <>
              <path
                d="M-9.5 -38 C-8.5 -45 -4.5 -49 0 -49 C5 -49 8.5 -45 9.5 -38 Z"
                fill={p.shirtShade}
              />
              <path d="M-11.5 -38 L11.5 -38 L12.5 -36.5 L-12.5 -36.5 Z" fill={p.shirtShade} />
            </>
          ) : (
            <path
              d="M-9.5 -36 C-9.5 -44 -5.5 -47 0 -47 C5.5 -47 9.5 -44 9.5 -36 C7 -41 4 -42.5 0 -42.5 C-4 -42.5 -7 -41 -9.5 -36 Z"
              fill={p.hair}
            />
          )}
        </>
      )}
      {/* face */}
      <circle cx="-3.2" cy="-35.5" r="1.15" fill="#1f2937" />
      <circle cx="3.2" cy="-35.5" r="1.15" fill="#1f2937" />
      <path
        d="M-2.4 -31.8 Q0 -29.8 2.4 -31.8"
        stroke="#1f2937"
        strokeWidth="1"
        strokeLinecap="round"
        fill="none"
      />
      {variant === "boss" && (
        <g stroke="#0f172a" strokeWidth="0.9" fill="none">
          <circle cx="-3.2" cy="-35.5" r="2.3" />
          <circle cx="3.2" cy="-35.5" r="2.3" />
          <path d="M-0.9 -35.5 H0.9" />
        </g>
      )}
      {variant === "reply" && (
        <g>
          <path
            d="M-9.5 -36 C-9.5 -47 9.5 -47 9.5 -36"
            fill="none"
            stroke={p.detail}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <rect x="-12" y="-38" width="4" height="7" rx="2" fill={p.detail} />
          <rect x="8" y="-38" width="4" height="7" rx="2" fill={p.detail} />
          <path
            d="M10 -31 Q10 -26 4.5 -26"
            fill="none"
            stroke={p.detail}
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <circle cx="4" cy="-26" r="1.5" fill={p.detail} />
        </g>
      )}
      {variant === "outreach" && (
        <g transform="rotate(-8 -14 -14)">
          <rect x="-20" y="-19" width="11" height="8" rx="1.2" fill="#fffdf7" stroke="#d6c39a" />
          <path
            d="M-19.5 -18 L-14.5 -14 L-9.5 -18"
            fill="none"
            stroke="#d6c39a"
            strokeWidth="0.8"
          />
        </g>
      )}
      {variant === "lifecycle" && (
        <g transform="rotate(7 14 -14)">
          <rect x="10" y="-20" width="10" height="13" rx="1.5" fill="#fff7f8" stroke="#e9b7c0" />
          <path
            d="M12.5 -15 H17.5 M12.5 -12 H16.5"
            stroke="#d8a0ab"
            strokeWidth="1"
            strokeLinecap="round"
          />
        </g>
      )}
    </g>
  );
}

export function ContactSprite({ seed, className }: { seed: string; className?: string }) {
  const h = spriteHash(seed);
  const [shirt, shirtShade] = CONTACT_SHIRTS[h % CONTACT_SHIRTS.length];
  const skin = CONTACT_SKINS[(h >> 3) % CONTACT_SKINS.length];
  const hair = CONTACT_HAIRS[(h >> 6) % CONTACT_HAIRS.length];
  const longHair = (h >> 9) % 3 === 0;
  return (
    <g className={cn("office-sprite office-contact-sprite", className)}>
      <ellipse cx="0" cy="0" rx="9.5" ry="3.6" fill="rgba(20,14,30,0.22)" />
      <rect x="-5.5" y="-7" width="4.5" height="7" rx="2.25" fill="#3f3f46" />
      <rect x="1" y="-7" width="4.5" height="7" rx="2.25" fill="#3f3f46" />
      <rect x="-11" y="-21" width="4" height="12" rx="2" fill={shirtShade} />
      <rect x="7" y="-21" width="4" height="12" rx="2" fill={shirtShade} />
      <rect x="-8" y="-23" width="16" height="18" rx="6.5" fill={shirt} />
      {longHair && <rect x="-8.5" y="-37" width="17" height="15" rx="7" fill={hair} />}
      <circle cx="0" cy="-29" r="7.8" fill={skin} />
      <path
        d="M-7.8 -29 C-7.8 -36 -4.5 -38.5 0 -38.5 C4.5 -38.5 7.8 -36 7.8 -29 C5.8 -33 3.2 -34.5 0 -34.5 C-3.2 -34.5 -5.8 -33 -7.8 -29 Z"
        fill={hair}
      />
      <circle cx="-2.6" cy="-29" r="0.95" fill="#1f2937" />
      <circle cx="2.6" cy="-29" r="0.95" fill="#1f2937" />
    </g>
  );
}

export type ReplyBubbleKind = "paused" | "ai" | "waiting";

export function ReplyBubble({ kind }: { kind: ReplyBubbleKind }) {
  const fill = kind === "paused" ? "#f59e0b" : kind === "ai" ? "#10b981" : "#94a3b8";
  return (
    <g transform="translate(13 -47)">
      <rect
        x="0"
        y="0"
        width="19"
        height="14"
        rx="6"
        fill={kind === "waiting" ? "#f8fafc" : fill}
        stroke={kind === "waiting" ? "#cbd5e1" : "none"}
        strokeWidth="1"
      />
      <path
        d="M4 13 L3 18 L9 13.5"
        fill={kind === "waiting" ? "#f8fafc" : fill}
        stroke={kind === "waiting" ? "#cbd5e1" : "none"}
        strokeWidth="1"
      />
      {kind === "paused" ? (
        <text
          x="9.5"
          y="11"
          textAnchor="middle"
          fontSize="10"
          fontWeight="800"
          fill="#fff"
          fontFamily="Inter, system-ui, sans-serif"
        >
          !
        </text>
      ) : (
        <>
          <circle cx="5.5" cy="7" r="1.25" fill={kind === "ai" ? "#fff" : "#64748b"} />
          <circle cx="9.5" cy="7" r="1.25" fill={kind === "ai" ? "#fff" : "#64748b"} />
          <circle cx="13.5" cy="7" r="1.25" fill={kind === "ai" ? "#fff" : "#64748b"} />
        </>
      )}
    </g>
  );
}
