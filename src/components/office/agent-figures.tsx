import { cn } from "@/lib/utils";

// ============================================================================
// OFFICE AGENTS — small original SVG characters for each room.
//
// They are deliberately simple flat illustrations (same face across roles,
// different clothes / accessory) so the office reads as one team. No external
// images to download and no emoji rendering differences between platforms.
// ============================================================================

export type AgentVariant = "boss" | "outreach" | "reply" | "door" | "lifecycle";

type FigureProps = {
  variant: AgentVariant;
  size?: number;
  /** Gentle idle hop. Disabled automatically by prefers-reduced-motion CSS. */
  animated?: boolean;
  className?: string;
};

type Palette = {
  shirt: string;
  shirtShade: string;
  skin: string;
  skinShade: string;
  hair: string;
  detail?: string;
};

const PALETTES: Record<AgentVariant, Palette> = {
  boss: {
    shirt: "#1e293b",
    shirtShade: "#0f172a",
    skin: "#e8b48f",
    skinShade: "#d99d76",
    hair: "#111827",
    detail: "#ef4444",
  },
  outreach: {
    shirt: "#f59e0b",
    shirtShade: "#d97706",
    skin: "#f1c27d",
    skinShade: "#e0ad65",
    hair: "#5b3a1f",
    detail: "#fbbf24",
  },
  reply: {
    shirt: "#10b981",
    shirtShade: "#059669",
    skin: "#c68642",
    skinShade: "#b27635",
    hair: "#2f1b12",
    detail: "#111827",
  },
  door: {
    shirt: "#38bdf8",
    shirtShade: "#0ea5e9",
    skin: "#d9a06b",
    skinShade: "#c48b58",
    hair: "#7aaed6",
    detail: "#0f172a",
  },
  lifecycle: {
    shirt: "#fb7185",
    shirtShade: "#e11d48",
    skin: "#f6d0b1",
    skinShade: "#e6b995",
    hair: "#7c4a2d",
    detail: "#fda4af",
  },
};

/** Common face: two eyes, a small smile and soft cheeks. */
function Face({ variant, p }: { variant: AgentVariant; p: Palette }) {
  return (
    <>
      <circle cx="40" cy="37" r="2.5" fill="#1f2937" />
      <circle cx="56" cy="37" r="2.5" fill="#1f2937" />
      <circle cx="34.5" cy="43" r="3" fill="#f87171" opacity="0.22" />
      <circle cx="61.5" cy="43" r="3" fill="#f87171" opacity="0.22" />
      <path
        d="M42 45.5 Q48 50.5 54 45.5"
        stroke="#1f2937"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      {variant === "boss" && (
        <g stroke="#0f172a" strokeWidth="1.6" fill="none">
          <circle cx="40" cy="37" r="5.2" />
          <circle cx="56" cy="37" r="5.2" />
          <path d="M45.2 37 H50.8" />
          <path d="M31 35 L28 33" />
        </g>
      )}
      {variant === "reply" && (
        <g>
          <path
            d="M25 36 C25 13 71 13 71 36"
            fill="none"
            stroke={p.detail}
            strokeWidth="4"
            strokeLinecap="round"
          />
          <rect x="20" y="31" width="9" height="15" rx="4.5" fill={p.detail} />
          <rect x="67" y="31" width="9" height="15" rx="4.5" fill={p.detail} />
          <path
            d="M71 45 Q71 57 58 57"
            fill="none"
            stroke={p.detail}
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="57" cy="57" r="3.2" fill={p.detail} />
        </g>
      )}
    </>
  );
}

export function AgentFigure({ variant, size = 64, animated = true, className }: FigureProps) {
  const p = PALETTES[variant];
  const height = Math.round((size * 112) / 96);

  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 96 112"
      aria-hidden="true"
      className={cn("shrink-0 overflow-visible", animated && "office-bob", className)}
    >
      {/* floor shadow */}
      <ellipse
        cx="48"
        cy="104"
        rx="27"
        ry="5.5"
        fill="currentColor"
        opacity="0.1"
        className="text-foreground"
      />

      {/* arms */}
      <rect x="13" y="69" width="13" height="29" rx="6.5" fill={p.shirtShade} />
      <rect x="70" y="69" width="13" height="29" rx="6.5" fill={p.shirtShade} />

      {/* torso */}
      <rect x="25" y="60" width="46" height="43" rx="20" fill={p.shirt} />

      {variant === "boss" && (
        <>
          <path d="M40 60 L48 79 L56 60 Z" fill="#f8fafc" />
          <path d="M48 70 L43.5 75 L48 94 L52.5 75 Z" fill={p.detail} />
          <path d="M33 62 L42 82 L35 88 L26 66 Z" fill={p.shirtShade} opacity="0.55" />
          <path d="M63 62 L54 82 L61 88 L70 66 Z" fill={p.shirtShade} opacity="0.55" />
        </>
      )}
      {variant !== "boss" && (
        <path
          d="M41 60 Q48 67 55 60"
          fill="none"
          stroke="rgba(0,0,0,0.14)"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      )}

      {/* neck */}
      <rect x="43" y="52" width="10" height="12" rx="4" fill={p.skinShade} />

      {variant === "door" ? (
        <>
          {/* headscarf silhouette behind the face */}
          <path
            d="M48 7 C30 7 19 21 19 40 C19 56 25 65 34 68 L62 68 C71 65 77 56 77 40 C77 21 66 7 48 7 Z"
            fill={p.hair}
          />
          <path d="M34 68 Q48 78 62 68 L64 74 Q48 84 32 74 Z" fill={p.shirtShade} opacity="0.85" />
          <circle cx="48" cy="37" r="19" fill={p.skin} />
          <path
            d="M29 34 C31 20 39 14 48 14 C57 14 65 20 67 34 C62 24 56 21 48 21 C40 21 34 24 29 34 Z"
            fill={p.hair}
            opacity="0.92"
          />
          <Face variant={variant} p={p} />
        </>
      ) : (
        <>
          <circle cx="48" cy="36" r="21" fill={p.skin} />
          <circle cx="27" cy="38" r="4" fill={p.skinShade} />
          <circle cx="69" cy="38" r="4" fill={p.skinShade} />
          {/* hair */}
          {variant === "lifecycle" && <circle cx="48" cy="11" r="8" fill={p.hair} />}
          <path
            d="M27 34 C27 17 36 10 48 10 C60 10 69 17 69 34 C64 24 56 20 48 20 C40 20 32 24 27 34 Z"
            fill={p.hair}
          />
          {variant === "outreach" && (
            <path
              d="M27 27 C31 13 41 8 48 8 C58 8 67 14 70 27 L77 29 C78 30 78 32 76 32 L27 32 Z"
              fill={p.shirtShade}
            />
          )}
          <Face variant={variant} p={p} />
        </>
      )}

      {/* role props */}
      {variant === "outreach" && (
        <g transform="rotate(-9 79 84)">
          <rect x="68" y="73" width="23" height="16" rx="2.5" fill="#fffdf7" stroke="#d6c39a" />
          <path d="M69 75 L79.5 83 L90 75" fill="none" stroke="#d6c39a" strokeWidth="1.5" />
        </g>
      )}
      {variant === "outreach" && <circle cx="74" cy="98" r="5" fill={p.skin} />}

      {variant === "lifecycle" && (
        <g transform="rotate(7 79 84)">
          <rect x="68" y="70" width="21" height="27" rx="3" fill="#fff7f8" stroke="#e9b7c0" />
          <rect x="74" y="67" width="9" height="5" rx="2" fill="#e9b7c0" />
          <path
            d="M72 79 H84 M72 84 H82 M72 89 H81"
            stroke="#d8a0ab"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>
      )}
      {variant === "lifecycle" && <circle cx="74" cy="98" r="5" fill={p.skin} />}

      {variant === "boss" && (
        <g transform="rotate(8 79 84)">
          <rect x="68" y="72" width="20" height="25" rx="2.5" fill="#f8fafc" stroke="#cbd5e1" />
          <path
            d="M72 79 H84 M72 84 H82 M72 89 H80"
            stroke="#94a3b8"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </g>
      )}
      {variant === "boss" && <circle cx="75" cy="98" r="5" fill={p.skin} />}

      {variant === "reply" && <circle cx="74" cy="98" r="5" fill={p.skin} />}
      {variant === "door" && <circle cx="74" cy="98" r="5" fill={p.skin} />}
      {/* left hand */}
      <circle cx="19" cy="98" r="5" fill={p.skin} />
    </svg>
  );
}

/** A tiny envelope used for mail traffic around the office. */
export function MailParcel({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 34 24" className={cn("h-4 w-6", className)} aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="32"
        height="22"
        rx="4"
        fill="var(--color-card)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M2.5 4 L17 14 L31.5 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A speech bubble with typing dots for the reply room. */
export function TypingBubble({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 44 32" className={cn("h-7 w-10", className)} aria-hidden="true">
      <rect
        x="1.5"
        y="1.5"
        width="41"
        height="23"
        rx="11.5"
        fill="var(--color-card)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M12 24 L10 30 L20 24.5"
        fill="var(--color-card)"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="15" cy="13" r="2" fill="currentColor" className="office-dot" />
      <circle cx="22" cy="13" r="2" fill="currentColor" className="office-dot office-dot-2" />
      <circle cx="29" cy="13" r="2" fill="currentColor" className="office-dot office-dot-3" />
    </svg>
  );
}
