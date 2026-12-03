import { motion } from "motion/react";
import { STYLES, typeOf, network, maskedNumber, formatNumber } from "../lib/cards.js";

// The card face. `reveal` shows the full number; otherwise long numbers are masked.
export default function WalletCard({ card, reveal = false, layoutId, onClick, className = "", style }) {
  const t = typeOf(card.kind);
  const v = card.values || {};
  const face = t.face(v);
  const st = STYLES[card.style || t.style] || STYLES.graphite;
  const numberField = t.fields.find((f) => f.primary);
  const number = reveal ? formatNumber(face.number, numberField?.mask) : maskedNumber(face.number, numberField?.mask);
  const net = card.kind === "payment" ? network(v.number) : "";
  return (
    <motion.div
      layoutId={layoutId}
      onClick={onClick}
      className={`wcard ${st.ink === "light" ? "light-ink" : ""} ${onClick ? "cursor-pointer" : ""} ${className}`}
      style={{ background: st.bg, ...style }}
      transition={{ type: "spring", stiffness: 380, damping: 36 }}
    >
      <div className="absolute inset-0 p-[6%] flex flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[17px] font-semibold tracking-tight truncate">{face.title}</div>
            {face.tag && <div className="text-[12px] opacity-75 truncate mt-0.5">{face.tag}</div>}
          </div>
          <div className="text-[13px] font-bold tracking-wider opacity-90 shrink-0 italic">{net || <span className="not-italic text-xl">{t.emoji}</span>}</div>
        </div>
        {card.kind === "payment" && (
          <div className="mt-[7%] w-[13%] aspect-[1.3] rounded-[5px] bg-gradient-to-br from-[#f6e3b4] to-[#b8925a] opacity-90 shadow-inner" aria-hidden />
        )}
        <div className="mt-auto">
          {number && <div className="card-number truncate">{number}</div>}
          <div className="flex items-end justify-between gap-3 mt-1.5">
            <div className="text-[12px] uppercase tracking-wider opacity-85 truncate">{face.name}</div>
            {face.right && <div className="text-[12px] opacity-85 shrink-0 tnum">{face.right}</div>}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
