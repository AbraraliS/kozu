// Sankey diagram of money flow (Recharts, MIT). Loaded only when the Money tab shows it.
import { ResponsiveContainer, Sankey, Tooltip } from "recharts";
import { money } from "../lib/format.js";

export default function FlowChart({ graph, hidden }) {
  return (
    <div style={{ height: Math.max(220, graph.nodes.length * 44) }}>
      <ResponsiveContainer>
        <Sankey
          data={graph}
          nodePadding={26}
          nodeWidth={8}
          margin={{ left: 4, right: 120, top: 8, bottom: 8 }}
          link={{ stroke: "var(--color-primary)", strokeOpacity: 0.16 }}
          node={<FlowNode hidden={hidden} />}
        >
          <Tooltip formatter={(v) => money(v, { hidden })} contentStyle={{ background: "var(--k-surface2)", border: "none", borderRadius: 12, color: "var(--k-label)" }} />
        </Sankey>
      </ResponsiveContainer>
    </div>
  );
}

function FlowNode({ x, y, width, height, payload, hidden }) {
  if (!payload) return null;
  return (
    <g>
      <rect x={x} y={y} width={width} height={Math.max(2, height)} rx={3} fill={payload.color || "#8e8e93"} />
      <text x={x + width + 6} y={y + height / 2} dy="0.35em" fontSize={12} fill="var(--k-label)">
        {payload.name.length > 16 ? payload.name.slice(0, 15) + "…" : payload.name}
        <tspan fill="var(--k-label2)" dx={4}>{hidden ? "" : `₹${Math.round(payload.value).toLocaleString("en-IN")}`}</tspan>
      </text>
    </g>
  );
}

