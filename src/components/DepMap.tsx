"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export interface MapNode {
  id: string;
  name: string;
  kind: string;
  href: string;
  tone: string;
  label: string;
}

const COL_W = 210;
const NODE_W = 180;
const NODE_H = 46;
const ROW_GAP = 14;
const PAD = 16;

/**
 * Which declaration in this file uses which, drawn left to right: definitions and basic lemmas
 * on the left, the results built from them on the right. Colour is the status label.
 */
export function DepMap({ nodes, edges, hot = [] }: { nodes: MapNode[]; edges: [string, string][]; hot?: string[] }) {
  const hotSet = new Set(hot);
  const [hover, setHover] = useState<string | null>(null);

  const { pos, width, height, near } = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    const deps = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
    const near = new Map<string, Set<string>>(nodes.map((n) => [n.id, new Set([n.id])]));
    for (const [from, to] of edges) {
      if (!ids.has(from) || !ids.has(to) || from === to) continue;
      deps.get(to)!.push(from);
      near.get(to)!.add(from);
      near.get(from)!.add(to);
    }
    // Column = length of the longest chain of uses below a node (cycles are cut by the visiting set).
    const depth = new Map<string, number>();
    const visiting = new Set<string>();
    const d = (id: string): number => {
      if (depth.has(id)) return depth.get(id)!;
      if (visiting.has(id)) return 0;
      visiting.add(id);
      const v = Math.max(-1, ...deps.get(id)!.map(d)) + 1;
      visiting.delete(id);
      depth.set(id, v);
      return v;
    };
    nodes.forEach((n) => d(n.id));
    const cols: string[][] = [];
    for (const n of nodes) (cols[depth.get(n.id)!] ??= []).push(n.id);
    const pos = new Map<string, { x: number; y: number }>();
    cols.forEach((col, c) => col.forEach((id, r) => pos.set(id, { x: PAD + c * COL_W, y: PAD + r * (NODE_H + ROW_GAP) })));
    const rows = Math.max(1, ...cols.map((c) => c?.length ?? 0));
    return { pos, near, width: PAD * 2 + Math.max(1, cols.length) * COL_W - (COL_W - NODE_W), height: PAD * 2 + rows * (NODE_H + ROW_GAP) - ROW_GAP };
  }, [nodes, edges]);

  const lit = hover ? near.get(hover) : null;
  if (nodes.length === 0) return <p className="empty">No declarations to map.</p>;

  return (
    <div className="map-scroll">
      <svg width={width} height={height} className="map" role="img" aria-label="Which declarations use which">
        <defs>
          <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L8 4 L0 8 z" fill="currentColor" />
          </marker>
          <marker id="arrow-hot" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L8 4 L0 8 z" fill="#ff3b30" />
          </marker>
        </defs>
        {edges.map(([from, to], i) => {
          const a = pos.get(from);
          const b = pos.get(to);
          if (!a || !b || from === to) return null;
          const on = !!lit && lit.has(from) && lit.has(to) && (from === hover || to === hover);
          const x1 = a.x + NODE_W;
          const y1 = a.y + NODE_H / 2;
          const x2 = b.x;
          const y2 = b.y + NODE_H / 2;
          const back = x2 <= x1;
          const dpath = back
            ? `M${a.x + NODE_W / 2} ${a.y + NODE_H} C ${a.x + NODE_W / 2} ${a.y + NODE_H + 30}, ${b.x + NODE_W / 2} ${b.y + NODE_H + 30}, ${b.x + NODE_W / 2} ${b.y + NODE_H}`
            : `M${x1} ${y1} C ${x1 + 40} ${y1}, ${x2 - 40} ${y2}, ${x2 - 2} ${y2}`;
          const isHot = hotSet.has(`${from}>${to}`);
          return (
            <path
              key={i}
              d={dpath}
              className={`map-edge${isHot ? " hot" : ""}${on ? " on" : lit ? " dim" : ""}`}
              markerEnd={isHot ? "url(#arrow-hot)" : "url(#arrow)"}
            />
          );
        })}
        {nodes.map((n) => {
          const p = pos.get(n.id)!;
          const dim = lit && !lit.has(n.id);
          return (
            <Link key={n.id} href={n.href} onMouseEnter={() => setHover(n.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}>
              <g transform={`translate(${p.x} ${p.y})`} className={`map-node tone-${n.tone}${dim ? " dim" : ""}${hover === n.id ? " on" : ""}`}>
                <rect width={NODE_W} height={NODE_H} rx={12} />
                <circle cx={14} cy={NODE_H / 2} r={4.5} className="dot" />
                <text x={26} y={19} className="map-name">
                  {n.name.length > 22 ? `${n.name.slice(0, 21)}…` : n.name}
                </text>
                <text x={26} y={35} className="map-kind">
                  {n.kind} · {n.label}
                </text>
                <title>{`${n.name} (${n.kind}): ${n.label}`}</title>
              </g>
            </Link>
          );
        })}
      </svg>
    </div>
  );
}
