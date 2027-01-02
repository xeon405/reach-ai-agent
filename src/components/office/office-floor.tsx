import { useCallback, useEffect, useMemo, useRef } from "react";
import type { OfficeData, OfficeRoomId } from "@/lib/office-data";
import {
  AGENTS,
  FLOOR_HEIGHT,
  FLOOR_WIDTH,
  buildReturnRoute,
  buildTargetRoute,
  getContactPlacements,
  type ActivityTarget,
  type AgentConfig,
  type AgentId,
  type Point,
} from "@/components/office/office-floor-config";
import { OfficeFloorMap } from "@/components/office/office-floor-map";
import { AgentSprite, ContactSprite, ReplyBubble } from "@/components/office/office-sprites";
import { personLabel } from "@/components/office/people";

// ============================================================================
// OFFICE FLOOR — the living scene: the drawn floor plus agents who work,
// walk to the break nook, report to the Boss, and real contacts standing in
// the rooms their real state puts them in.
//
// Movement is purely presentational. Positions are driven by real data for
// where people are; agent breaks are the only "life" simulation and never
// change counts or imply work that did not happen.
// ============================================================================

type OfficeFloorProps = {
  data: OfficeData;
  onOpenRoom: (room: OfficeRoomId) => void;
  onOpenBoss: () => void;
};

type SimPhase = "working" | "toTarget" | "atTarget" | "returning";

type Sim = {
  cfg: AgentConfig;
  phase: SimPhase;
  x: number;
  y: number;
  facing: 1 | -1;
  route: Point[];
  outbound: Point[];
  routeIndex: number;
  target: ActivityTarget | null;
  nextDecisionAt: number;
  atUntil: number;
  label: string;
  tone: "default" | "amber";
};

const AGENT_ROOM: Record<AgentId, OfficeRoomId | "boss"> = {
  boss: "boss",
  door: "reception",
  outreach: "outreach",
  followup: "followup",
  reply: "reply",
  lifecycle: "didntbuy",
};

const ROOM_TITLES: Record<OfficeRoomId, string> = {
  reception: "Reception",
  outreach: "Outreach room",
  followup: "Follow-up corridor",
  reply: "Reply room",
  didntbuy: "Didn't buy yet",
  records: "Records room",
};

function bossLabel(needsYou: number): string {
  if (needsYou <= 0) return "Boss";
  return `Boss · ${needsYou} need${needsYou === 1 ? "s" : ""} you`;
}

function labelWidth(label: string): number {
  return Math.max(54, Math.ceil(label.length * 6.3 + 22));
}

export function OfficeFloor({ data, onOpenRoom, onOpenBoss }: OfficeFloorProps) {
  const needsYou = data.reviewTotal + data.alerts.length;
  const placements = useMemo(() => getContactPlacements(data), [data]);

  const rootRefs = useRef<Partial<Record<AgentId, SVGGElement | null>>>({});
  const flipRefs = useRef<Partial<Record<AgentId, SVGGElement | null>>>({});
  const bodyRefs = useRef<Partial<Record<AgentId, SVGGElement | null>>>({});
  const labelRectRefs = useRef<Partial<Record<AgentId, SVGRectElement | null>>>({});
  const labelTextRefs = useRef<Partial<Record<AgentId, SVGTextElement | null>>>({});
  const simsRef = useRef<Sim[]>([]);
  const needsYouRef = useRef(needsYou);

  const paintLabel = useCallback(
    (id: AgentId, label: string, tone: "default" | "amber" = "default") => {
      const textEl = labelTextRefs.current[id];
      const rectEl = labelRectRefs.current[id];
      if (textEl) textEl.textContent = label;
      if (rectEl) {
        const w = labelWidth(label);
        rectEl.setAttribute("x", String(-w / 2));
        rectEl.setAttribute("width", String(w));
        rectEl.setAttribute(
          "class",
          tone === "amber" ? "of-agent-label of-agent-label--amber" : "of-agent-label",
        );
      }
      const root = rootRefs.current[id];
      if (root) {
        const cfg = AGENTS.find((a) => a.id === id);
        const dest =
          id === "boss"
            ? "open Boss office"
            : `open ${ROOM_TITLES[AGENT_ROOM[id] as OfficeRoomId]}`;
        root.setAttribute("aria-label", `${cfg?.name ?? id} — ${label}. Click to ${dest}`);
      }
    },
    [],
  );

  // Keep the Boss label / pending state in sync with live data without
  // restarting the walk around the office.
  useEffect(() => {
    needsYouRef.current = needsYou;
    const bossSim = simsRef.current.find((s) => s.cfg.id === "boss");
    if (!bossSim || bossSim.phase === "working") {
      paintLabel("boss", bossLabel(needsYou), needsYou > 0 ? "amber" : "default");
    }
  }, [needsYou, paintLabel]);

  useEffect(() => {
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let seed = 20270101;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const start = performance.now();
    const sims: Sim[] = AGENTS.map((cfg) => ({
      cfg,
      phase: "working",
      x: cfg.home.x,
      y: cfg.home.y,
      facing: 1,
      route: [],
      outbound: [],
      routeIndex: 0,
      target: null,
      nextDecisionAt: start + cfg.initialDelayMs,
      atUntil: 0,
      label: cfg.workLabel,
      tone: "default",
    }));
    simsRef.current = sims;

    for (const sim of sims) {
      const root = rootRefs.current[sim.cfg.id];
      if (root) {
        root.setAttribute("transform", `translate(${sim.x} ${sim.y})`);
      }
      const initialLabel =
        sim.cfg.id === "boss" ? bossLabel(needsYouRef.current) : sim.cfg.workLabel;
      paintLabel(
        sim.cfg.id,
        initialLabel,
        sim.cfg.id === "boss" && needsYouRef.current > 0 ? "amber" : "default",
      );
    }

    if (reduceMotion) {
      return () => {
        simsRef.current = [];
      };
    }

    const place = (sim: Sim) => {
      const root = rootRefs.current[sim.cfg.id];
      if (root)
        root.setAttribute("transform", `translate(${sim.x.toFixed(2)} ${sim.y.toFixed(2)})`);
    };

    const setWalking = (sim: Sim, walking: boolean) => {
      const body = bodyRefs.current[sim.cfg.id];
      if (body) {
        body.setAttribute("class", walking ? "office-agent-body office-walk" : "office-agent-body");
      }
    };

    const face = (sim: Sim, dir: 1 | -1) => {
      if (sim.facing === dir) return;
      sim.facing = dir;
      const flip = flipRefs.current[sim.cfg.id];
      if (!flip) return;
      if (dir < 0) flip.setAttribute("transform", "scale(-1 1)");
      else flip.removeAttribute("transform");
    };

    const setLabel = (sim: Sim, label: string, tone: "default" | "amber" = "default") => {
      sim.label = label;
      sim.tone = tone;
      paintLabel(sim.cfg.id, label, tone);
    };

    const workLabelFor = (sim: Sim) => {
      if (sim.cfg.id === "boss") {
        const n = needsYouRef.current;
        return { label: bossLabel(n), tone: n > 0 ? ("amber" as const) : ("default" as const) };
      }
      return { label: sim.cfg.workLabel, tone: "default" as const };
    };

    const workDuration = (sim: Sim) =>
      sim.cfg.workMinMs + rand() * (sim.cfg.workMaxMs - sim.cfg.workMinMs);
    const stayDuration = (sim: Sim) =>
      sim.cfg.stayMinMs + rand() * (sim.cfg.stayMaxMs - sim.cfg.stayMinMs);

    const depart = (sim: Sim, now: number) => {
      if (sim.cfg.id === "boss" && needsYouRef.current > 0) {
        sim.nextDecisionAt = now + 3000;
        return;
      }
      const pool = sim.cfg.targets;
      if (pool.length === 0) {
        sim.nextDecisionAt = now + workDuration(sim);
        return;
      }
      const target = pool[Math.floor(rand() * pool.length) % pool.length];
      const route = buildTargetRoute(sim.cfg, target);
      if (route.length === 0) {
        sim.nextDecisionAt = now + workDuration(sim);
        return;
      }
      sim.target = target;
      sim.outbound = route;
      sim.route = route;
      sim.routeIndex = 0;
      sim.phase = "toTarget";
      setWalking(sim, true);
      setLabel(sim, target.label, "default");
    };

    const beginReturn = (sim: Sim) => {
      sim.route = buildReturnRoute(sim.cfg, sim.outbound);
      sim.routeIndex = 0;
      sim.phase = "returning";
      setWalking(sim, true);
      setLabel(sim, "Back to work", "default");
    };

    let raf = 0;
    let last = start;
    const frame = (now: number) => {
      const dt = Math.min(0.06, Math.max(0, (now - last) / 1000));
      last = now;

      for (const sim of sims) {
        if (sim.phase === "working") {
          if (sim.cfg.id === "boss" && needsYouRef.current > 0) {
            // The Boss waits at the desk while decisions are on your desk.
            sim.nextDecisionAt = Math.max(sim.nextDecisionAt, now + 3000);
            continue;
          }
          if (now >= sim.nextDecisionAt) {
            depart(sim, now);
          }
          continue;
        }

        if (sim.phase === "atTarget") {
          if (sim.cfg.id === "boss" && needsYouRef.current > 0) {
            sim.atUntil = Math.min(sim.atUntil, now + 500);
          }
          if (now >= sim.atUntil) beginReturn(sim);
          continue;
        }

        // walking (toTarget or returning)
        let budget = sim.cfg.speed * dt;
        while (budget > 0 && sim.routeIndex < sim.route.length) {
          const next = sim.route[sim.routeIndex];
          const dx = next.x - sim.x;
          const dy = next.y - sim.y;
          const dist = Math.hypot(dx, dy);
          if (dist <= budget + 0.001) {
            sim.x = next.x;
            sim.y = next.y;
            budget -= dist;
            sim.routeIndex += 1;
            if (Math.abs(dx) > 1) face(sim, dx < 0 ? -1 : 1);
          } else {
            const nx = dx / dist;
            sim.x += nx * budget;
            sim.y += (dy / dist) * budget;
            if (Math.abs(nx) > 0.25) face(sim, nx < 0 ? -1 : 1);
            budget = 0;
          }
        }
        place(sim);

        if (sim.routeIndex >= sim.route.length) {
          if (sim.phase === "toTarget") {
            sim.phase = "atTarget";
            sim.atUntil = now + stayDuration(sim);
            setWalking(sim, false);
          } else {
            sim.phase = "working";
            sim.nextDecisionAt = now + workDuration(sim);
            setWalking(sim, false);
            const back = workLabelFor(sim);
            setLabel(sim, back.label, back.tone);
          }
        }
      }

      raf = window.requestAnimationFrame(frame);
    };

    raf = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(raf);
      simsRef.current = [];
    };
  }, [paintLabel]);

  return (
    <svg
      viewBox={`0 0 ${FLOOR_WIDTH} ${FLOOR_HEIGHT}`}
      className="office-floor-svg mx-auto block h-auto w-full"
      role="img"
      aria-label="Top-down office floor with rooms, agents and real contacts"
    >
      <OfficeFloorMap
        data={data}
        needsYou={needsYou}
        onOpenRoom={onOpenRoom}
        onOpenBoss={onOpenBoss}
      />

      {/* real contacts standing where their real state puts them */}
      {placements.map((p) => {
        const name = personLabel(p.person);
        const shown = name.length > 20 ? `${name.slice(0, 19)}…` : name;
        const w = Math.max(42, Math.ceil(shown.length * 5.9 + 16));
        const labelY = p.bubbleKind ? -66 : -50;
        return (
          <g
            key={p.key}
            transform={`translate(${p.x} ${p.y})`}
            className="office-person"
            role="button"
            tabIndex={0}
            aria-label={`${name} — open ${ROOM_TITLES[p.room]}`}
            onClick={() => onOpenRoom(p.room)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpenRoom(p.room);
              }
            }}
          >
            <title>{`${name}${p.person.company ? ` — ${p.person.company}` : ""}${p.person.email ? ` · ${p.person.email}` : ""}`}</title>
            <rect x="-14" y="-40" width="28" height="42" fill="transparent" />
            <ContactSprite seed={`${p.person.id ?? name}:${p.person.email ?? ""}`} />
            {p.bubbleKind && <ReplyBubble kind={p.bubbleKind} />}
            <g
              className="office-person-label"
              transform={`translate(0 ${labelY})`}
              pointerEvents="none"
            >
              <rect x={-w / 2} y="-10" width={w} height="20" rx="10" className="of-agent-label" />
              <text x="0" y="3.5" textAnchor="middle" className="of-agent-label-text">
                {shown}
              </text>
            </g>
          </g>
        );
      })}

      {/* agents */}
      {AGENTS.map((cfg) => {
        const isBoss = cfg.id === "boss";
        const initialLabel = isBoss ? bossLabel(needsYou) : cfg.workLabel;
        const initialTone = isBoss && needsYou > 0 ? "amber" : "default";
        const w = labelWidth(initialLabel);
        const destRoom = AGENT_ROOM[cfg.id];
        return (
          <g
            key={cfg.id}
            ref={(el) => {
              rootRefs.current[cfg.id] = el;
            }}
            transform={`translate(${cfg.home.x} ${cfg.home.y})`}
            className="office-agent"
            role="button"
            tabIndex={0}
            aria-label={
              isBoss
                ? `${cfg.name} — ${initialLabel}. Click to open Boss office`
                : `${cfg.name} — ${initialLabel}. Click to open ${ROOM_TITLES[destRoom as OfficeRoomId]}`
            }
            onClick={() => (isBoss ? onOpenBoss() : onOpenRoom(destRoom as OfficeRoomId))}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                if (isBoss) onOpenBoss();
                else onOpenRoom(destRoom as OfficeRoomId);
              }
            }}
          >
            <rect x="-18" y="-52" width="36" height="54" fill="transparent" />
            <g
              ref={(el) => {
                flipRefs.current[cfg.id] = el;
              }}
            >
              <g
                ref={(el) => {
                  bodyRefs.current[cfg.id] = el;
                }}
                className="office-agent-body"
              >
                <AgentSprite variant={cfg.variant} />
              </g>
            </g>
            <g className="office-agent-label" transform="translate(0 -58)" pointerEvents="none">
              <rect
                ref={(el) => {
                  labelRectRefs.current[cfg.id] = el;
                }}
                x={-w / 2}
                y="-11"
                width={w}
                height="22"
                rx="11"
                className={
                  initialTone === "amber"
                    ? "of-agent-label of-agent-label--amber"
                    : "of-agent-label"
                }
              />
              <text
                ref={(el) => {
                  labelTextRefs.current[cfg.id] = el;
                }}
                x="0"
                y="3.7"
                textAnchor="middle"
                className="of-agent-label-text"
              >
                {initialLabel}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}
