// Wallet: a stack of cards like a real wallet. Tap one to bring it forward.
import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Plus, Eye, EyeOff, Copy, Pencil, Trash2, QrCode, Camera, ImagePlus, RotateCcw, ScanLine, X } from "lucide-react";
import { Button, Segmented, SegmentedButton } from "konsta/react";
import { toast } from "sonner";
import { useVault, savePhoto, loadPhoto, deletePhoto } from "../lib/vault.js";
import { CARD_TYPES, GROUPS, STYLES, typeOf, expiringSoon, daysLeft, formatNumber, luhnOk, network } from "../lib/cards.js";
import { compressImage, pickFile, scanBarcode } from "../lib/image.js";
import { copyText } from "../lib/format.js";
import WalletCard from "../components/WalletCard.jsx";
import Barcode, { BARCODE_FORMATS } from "../components/Barcode.jsx";
import { Chips, Empty, FormSheet, haptic, spring } from "../ui.jsx";

const PEEK = 58; // visible strip of each stacked card, like Apple/Samsung Wallet

export default function Wallet({ intent, clearIntent }) {
  const cards = useVault((s) => s.data.card);
  const [group, setGroup] = useState("all");
  const [open, setOpen] = useState(null);
  const [editing, setEditing] = useState(null);
  const [picking, setPicking] = useState(false);
  const [used, setUsed] = useState(() => JSON.parse(localStorage.getItem("kosh.used") || "{}"));
  // Remember on this device which card was opened last (ids only, nothing secret).
  const markUsed = (id) => {
    const next = { ...used, [id]: Date.now() };
    localStorage.setItem("kosh.used", JSON.stringify(next));
    setUsed(next);
  };
  useEffect(() => {
    if (intent === "card") {
      setPicking(true);
      clearIntent();
    }
  }, [intent]);

  const list = useMemo(
    () =>
      Object.values(cards)
        .filter((c) => group === "all" || typeOf(c.kind).group === group)
        // The last card in the stack is the one shown in full, so the most recently used goes last.
        .sort((a, b) => (used[a.id] || a.createdAt || 0) - (used[b.id] || b.createdAt || 0)),
    [cards, group, used],
  );
  const soon = useMemo(() => expiringSoon(Object.values(cards)), [cards]);
  const openCard = list.find((c) => c.id === open);

  return (
    <div className="absolute inset-0 overflow-y-auto tab-safe">
      <header className="px-5 pt-[max(20px,env(safe-area-inset-top))] flex items-end justify-between">
        <h1 className="large-title">Wallet</h1>
        <button onClick={() => (haptic(), setPicking(true))} aria-label="Add card" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-primary active:bg-fill">
          <Plus className="w-7 h-7" />
        </button>
      </header>
      <Chips items={GROUPS} value={group} onChange={setGroup} className="mt-3 mb-5" />

      {!list.length ? (
        <Empty
          icon="💳"
          title={group === "all" ? "Add your first card" : "Nothing here yet"}
          text="Bank cards, Aadhaar, PAN, licence, passport, loyalty cards and tickets. All encrypted on this phone."
          action={<Button rounded inline onClick={() => setPicking(true)}>Add Card</Button>}
        />
      ) : (
        <div className="px-4">
          <div className="relative" style={{ height: `calc(${(list.length - 1) * PEEK}px + (100vw - 32px) / 1.586)`, maxHeight: "none" }}>
            {list.map((c, i) => (
              <motion.div
                key={c.id}
                className="absolute inset-x-0 pressable"
                style={{ top: i * PEEK, zIndex: i }}
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: open === c.id ? 0 : 1, y: 0 }}
                transition={{ ...spring, delay: i * 0.03 }}
              >
                <WalletCard card={c} layoutId={`card-${c.id}`} onClick={() => (haptic(), setOpen(c.id))} />
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {soon.length > 0 && (
        <section className="mt-8">
          <div className="section-label">Expiring Soon</div>
          <div className="group-card mx-4">
            {soon.map(({ card, exp }) => {
              const d = daysLeft(exp.date);
              return (
                <button key={card.id} onClick={() => setOpen(card.id)} className="w-full flex items-center gap-3 px-4 min-h-[52px] text-left active:bg-surface2 border-b hairline last:border-0">
                  <span className="text-xl">{typeOf(card.kind).emoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="truncate">{typeOf(card.kind).face(card.values || {}).title}</div>
                    <div className="caption">{exp.label}</div>
                  </div>
                  <span className={`text-[15px] tnum ${d < 0 ? "text-ios-red" : d < 15 ? "text-ios-orange" : "text-label2"}`}>{d < 0 ? "Expired" : `${d} days`}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <AnimatePresence>
        {openCard && <CardDetail key={openCard.id} card={openCard} onClose={() => (markUsed(openCard.id), setOpen(null))} onEdit={() => setEditing(openCard)} />}
      </AnimatePresence>

      <TypePicker opened={picking} onClose={() => setPicking(false)} onPick={(kind) => (setPicking(false), setEditing({ kind, values: {} }))} />
      <CardForm card={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

// ---------- Detail ----------
function CardDetail({ card, onClose, onEdit }) {
  const t = typeOf(card.kind);
  const [reveal, setReveal] = useState(false);
  const [shown, setShown] = useState({});
  const [side, setSide] = useState(null); // null | "front" | "back"
  const [photos, setPhotos] = useState({});
  const [code, setCode] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  useEffect(() => {
    Promise.all([loadPhoto(card.front), loadPhoto(card.back)]).then(([front, back]) => setPhotos({ front, back }));
  }, [card.id]);

  const copy = async (label, value) => {
    await copyText(value);
    haptic(12);
    toast.success(`${label} copied`, { description: "Clipboard clears in 45 seconds." });
  };
  const del = async () => {
    await deletePhoto(card.front);
    await deletePhoto(card.back);
    await useVault.getState().remove("card", card.id);
    toast("Card deleted");
    onClose();
  };

  return (
    <motion.div className="fixed inset-0 z-40 bg-bg overflow-y-auto" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <div className="sticky top-0 z-10 flex items-center justify-between px-2 pt-[max(8px,env(safe-area-inset-top))] pb-2 bg-bg/80 backdrop-blur-xl">
        <button onClick={onClose} className="min-h-11 px-3 text-primary text-[17px]">Done</button>
        <div className="flex">
          <button onClick={() => setReveal((r) => !r)} className="w-11 h-11 flex items-center justify-center text-primary" aria-label={reveal ? "Hide numbers" : "Show numbers"}>
            {reveal ? <EyeOff className="w-6 h-6" /> : <Eye className="w-6 h-6" />}
          </button>
          <button onClick={onEdit} className="w-11 h-11 flex items-center justify-center text-primary" aria-label="Edit card">
            <Pencil className="w-[22px] h-[22px]" />
          </button>
        </div>
      </div>

      <div className="px-4 pt-2">
        <WalletCard card={card} reveal={reveal} layoutId={`card-${card.id}`} />
        {(photos.front || photos.back) && (
          <div className="flex gap-2 mt-3">
            {photos.front && <button className="flex-1 min-h-11 rounded-xl bg-surface text-[15px] text-primary" onClick={() => setSide("front")}>Front Photo</button>}
            {photos.back && <button className="flex-1 min-h-11 rounded-xl bg-surface text-[15px] text-primary" onClick={() => setSide("back")}>Back Photo</button>}
          </div>
        )}
        {card.barcode?.value && (
          <button onClick={() => (haptic(), setCode(true))} className="w-full mt-3 min-h-[52px] rounded-xl bg-surface flex items-center justify-center gap-2 text-primary headline active:bg-surface2">
            <QrCode className="w-5 h-5" /> Show Code
          </button>
        )}
      </div>

      <div className="section-label mt-7">Details</div>
      <div className="group-card mx-4">
        {t.fields.map((f) => {
          const v = card.values?.[f.key];
          if (!v) return null;
          const display = f.type === "date" ? new Date(v).toLocaleDateString("en-IN", { dateStyle: "medium" }) : f.type === "datetime-local" ? new Date(v).toLocaleString("en-IN") : formatNumber(v, f.mask);
          const hide = f.secret && !shown[f.key];
          return (
            <div key={f.key} className="flex items-center gap-2 pl-4 pr-1 min-h-[56px] border-b hairline last:border-0">
              <button className="flex-1 min-w-0 text-left py-2 active:opacity-60" onClick={() => copy(f.label, v)}>
                <div className="caption">{f.label}</div>
                <div className={`text-[17px] selectable break-words ${f.mask ? "tnum tracking-wide" : ""}`}>{hide ? "••••••" : display}</div>
              </button>
              {f.secret && (
                <button className="w-11 h-11 flex items-center justify-center text-label2" onClick={() => setShown((s) => ({ ...s, [f.key]: !s[f.key] }))} aria-label={hide ? `Show ${f.label}` : `Hide ${f.label}`}>
                  {hide ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5" />}
                </button>
              )}
              <button className="w-11 h-11 flex items-center justify-center text-label2" onClick={() => copy(f.label, v)} aria-label={`Copy ${f.label}`}>
                <Copy className="w-[18px] h-[18px]" />
              </button>
            </div>
          );
        })}
        {(card.extra || []).filter((x) => x.label && x.value).map((x, i) => (
          <button key={i} className="w-full text-left px-4 py-2 min-h-[56px] border-b hairline last:border-0 active:bg-surface2" onClick={() => copy(x.label, x.value)}>
            <div className="caption">{x.label}</div>
            <div className="text-[17px] break-words">{x.value}</div>
          </button>
        ))}
      </div>
      {card.note && (
        <>
          <div className="section-label mt-7">Note</div>
          <div className="group-card mx-4 px-4 py-3 text-[17px] whitespace-pre-wrap selectable">{card.note}</div>
        </>
      )}
      <div className="mx-4 mt-8 mb-16">
        {confirmDel ? (
          <div className="group-card p-4 text-center">
            <div className="text-[15px] mb-3">Delete this card and its photos from all your devices?</div>
            <div className="flex gap-2">
              <Button rounded tonal onClick={() => setConfirmDel(false)}>Cancel</Button>
              <Button rounded className="!bg-ios-red" onClick={del}>Delete</Button>
            </div>
          </div>
        ) : (
          <button onClick={() => setConfirmDel(true)} className="w-full min-h-[52px] rounded-xl bg-surface text-ios-red text-[17px] flex items-center justify-center gap-2">
            <Trash2 className="w-5 h-5" /> Delete Card
          </button>
        )}
      </div>

      <AnimatePresence>
        {code && (
          <motion.div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCode(false)}>
            <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} transition={spring} className="w-full max-w-sm">
              <Barcode format={card.barcode.format} value={card.barcode.value} />
              <p className="text-center text-white/70 text-[15px] mt-4">Turn screen brightness up for the scanner. Tap to close.</p>
            </motion.div>
          </motion.div>
        )}
        {side && photos[side] && (
          <motion.div className="fixed inset-0 z-50 bg-black flex items-center justify-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSide(null)}>
            <img src={photos[side]} alt={`${side} of card`} className="max-w-full max-h-full object-contain" />
            <button className="absolute top-[max(16px,env(safe-area-inset-top))] right-4 w-11 h-11 rounded-full bg-white/15 flex items-center justify-center" aria-label="Close photo">
              <X className="w-6 h-6 text-white" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------- Add: choose a type ----------
function TypePicker({ opened, onClose, onPick }) {
  const groups = [
    ["payment", "Payment"],
    ["id", "Identity & documents"],
    ["pass", "Passes & memberships"],
    ["other", "Anything else"],
  ];
  return (
    <FormSheet opened={opened} onClose={onClose} title="Add to Wallet" left={<span />}>
      {groups.map(([g, label]) => (
        <div key={g} className="mt-6">
          <div className="section-label">{label}</div>
          <div className="grid grid-cols-2 gap-3 px-4">
            {CARD_TYPES.filter((t) => t.group === g).map((t) => (
              <button key={t.id} onClick={() => (haptic(), onPick(t.id))} className="pressable rounded-2xl overflow-hidden text-left">
                <div className="h-20 p-3 flex flex-col justify-between" style={{ background: STYLES[t.style].bg, color: STYLES[t.style].ink === "light" ? "#1c1c1e" : "#fff" }}>
                  <span className="text-2xl">{t.emoji}</span>
                  <span className="text-[15px] font-semibold">{t.label}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
    </FormSheet>
  );
}

// ---------- Add / edit form ----------
function CardForm({ card, onClose }) {
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(card ? { ...card, values: { ...(card.values || {}) }, extra: [...(card.extra || [])] } : null), [card]);
  if (!draft || !card) return <FormSheet opened={false} onClose={onClose} />;
  const t = typeOf(draft.kind);
  const setV = (k, v) => setDraft((d) => ({ ...d, values: { ...d.values, [k]: v } }));
  const save = async () => {
    setBusy(true);
    try {
      await useVault.getState().put("card", draft);
      haptic(15);
      toast.success(card.id ? "Card updated" : "Added to Wallet");
      onClose();
    } finally {
      setBusy(false);
    }
  };
  const addPhoto = async (side) => {
    const file = await pickFile("image/*", "environment");
    if (!file) return;
    const dataUrl = await compressImage(file);
    if (draft[side]) await deletePhoto(draft[side]);
    const id = await savePhoto(dataUrl);
    setDraft((d) => ({ ...d, [side]: id }));
    toast.success("Photo saved, encrypted");
  };
  const scan = async () => {
    const file = await pickFile("image/*", "environment");
    if (!file) return;
    const t0 = toast.loading("Reading code…");
    try {
      const res = await scanBarcode(file);
      toast.dismiss(t0);
      if (!res) return toast.error("No code found. Try a closer, sharper photo.");
      setDraft((d) => ({ ...d, barcode: res, values: { ...d.values, number: d.values.number || res.value } }));
      toast.success("Code added");
    } catch (e) {
      toast.dismiss(t0);
      toast.error(e.message);
    }
  };
  const num = draft.values.number;
  const cardWarn = draft.kind === "payment" && num && num.replace(/\D/g, "").length >= 12 && !luhnOk(num) ? "This card number looks mistyped." : "";

  return (
    <FormSheet opened onClose={onClose} title={card.id ? "Edit Card" : t.label} onSave={save} saveDisabled={busy}>
      <div className="px-4 pt-4">
        <WalletCard card={draft} reveal />
      </div>
      <div className="flex gap-2.5 px-4 mt-4 overflow-x-auto no-scrollbar">
        {Object.entries(STYLES).map(([id, s]) => (
          <button
            key={id}
            onClick={() => setDraft((d) => ({ ...d, style: id }))}
            className={`w-9 h-9 rounded-full shrink-0 ring-offset-2 ring-offset-bg ${(draft.style || t.style) === id ? "ring-2 ring-primary" : ""}`}
            style={{ background: s.bg }}
            aria-label={`Colour ${id}`}
          />
        ))}
      </div>

      <div className="section-label mt-6">Details</div>
      <div className="group-card mx-4">
        {t.fields.map((f) => (
          <label key={f.key} className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline last:border-0">
            <span className="w-32 shrink-0 text-[15px] text-label2">{f.label}</span>
            {f.options ? (
              <select className="flex-1 bg-transparent outline-none text-[17px] text-right py-3" value={draft.values[f.key] || ""} onChange={(e) => setV(f.key, e.target.value)}>
                <option value="">—</option>
                {f.options.map((o) => <option key={o}>{o}</option>)}
              </select>
            ) : f.multiline ? (
              <textarea className="flex-1 bg-transparent outline-none text-[17px] py-3 min-h-20" value={draft.values[f.key] || ""} onChange={(e) => setV(f.key, e.target.value)} />
            ) : (
              <input
                className={`flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3 placeholder:text-label3 ${f.mask ? "tnum" : ""}`}
                type={f.type || (f.secret ? "password" : "text")}
                inputMode={f.inputMode}
                autoComplete="off"
                placeholder={f.placeholder || ""}
                value={f.mask === "card" || f.mask === "aadhaar" ? formatNumber(draft.values[f.key], f.mask) : draft.values[f.key] || ""}
                onChange={(e) => setV(f.key, f.mask === "card" || f.mask === "aadhaar" ? e.target.value.replace(/\D/g, "").slice(0, f.mask === "card" ? 19 : 12) : f.mask === "upper" ? e.target.value.toUpperCase() : e.target.value)}
              />
            )}
          </label>
        ))}
      </div>
      {cardWarn && <div className="caption text-ios-orange px-8 mt-2">{cardWarn}</div>}
      {draft.kind === "payment" && network(num) && <div className="caption px-8 mt-2">{network(num)} card</div>}

      <div className="section-label mt-6">Photos</div>
      <div className="grid grid-cols-2 gap-3 px-4">
        {["front", "back"].map((side) => (
          <button key={side} onClick={() => addPhoto(side)} className="min-h-[52px] rounded-xl bg-surface flex items-center justify-center gap-2 text-primary text-[15px] active:bg-surface2">
            {draft[side] ? <RotateCcw className="w-5 h-5" /> : side === "front" ? <Camera className="w-5 h-5" /> : <ImagePlus className="w-5 h-5" />}
            {draft[side] ? `Replace ${side}` : `Add ${side}`}
          </button>
        ))}
      </div>

      <div className="section-label mt-6">Barcode or QR</div>
      <div className="group-card mx-4">
        <button onClick={scan} className="w-full flex items-center gap-3 px-4 min-h-[48px] text-primary border-b hairline active:bg-surface2">
          <ScanLine className="w-5 h-5" /> Scan from a photo
        </button>
        <label className="flex items-center gap-3 px-4 min-h-[48px] border-b hairline">
          <span className="w-32 shrink-0 text-[15px] text-label2">Format</span>
          <select className="flex-1 bg-transparent outline-none text-[17px] text-right" value={draft.barcode?.format || ""} onChange={(e) => setDraft((d) => ({ ...d, barcode: { ...(d.barcode || {}), format: e.target.value } }))}>
            <option value="">None</option>
            {BARCODE_FORMATS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-3 px-4 min-h-[48px]">
          <span className="w-32 shrink-0 text-[15px] text-label2">Value</span>
          <input className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right py-3" value={draft.barcode?.value || ""} onChange={(e) => setDraft((d) => ({ ...d, barcode: { format: d.barcode?.format || "qr_code", value: e.target.value } }))} />
        </label>
      </div>
      {draft.barcode?.value && <Barcode format={draft.barcode.format} value={draft.barcode.value} className="mx-4 mt-3" />}

      <div className="section-label mt-6">More Fields</div>
      <div className="group-card mx-4">
        {draft.extra.map((x, i) => (
          <div key={i} className="flex items-center gap-2 px-4 min-h-[48px] border-b hairline">
            <input className="w-32 bg-transparent outline-none text-[15px] text-label2" placeholder="Label" value={x.label} onChange={(e) => setDraft((d) => ({ ...d, extra: d.extra.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) }))} />
            <input className="flex-1 min-w-0 bg-transparent outline-none text-[17px] text-right" placeholder="Value" value={x.value} onChange={(e) => setDraft((d) => ({ ...d, extra: d.extra.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)) }))} />
            <button onClick={() => setDraft((d) => ({ ...d, extra: d.extra.filter((_, j) => j !== i) }))} className="w-9 h-9 text-ios-red" aria-label="Remove field">
              <X className="w-5 h-5 mx-auto" />
            </button>
          </div>
        ))}
        <button onClick={() => setDraft((d) => ({ ...d, extra: [...d.extra, { label: "", value: "" }] }))} className="w-full text-left px-4 min-h-[48px] text-primary active:bg-surface2">
          Add field
        </button>
      </div>

      <div className="section-label mt-6">Note</div>
      <textarea className="group-card mx-4 w-[calc(100%-32px)] px-4 py-3 text-[17px] outline-none min-h-24 block" placeholder="Anything else to remember" value={draft.note || ""} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} />
    </FormSheet>
  );
}
