// Notes: a private notebook with checklists, pins and colours. Rich text by TipTap (MIT).
import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Plus, Pin, PinOff, Search, ListChecks, List, Bold, Heading2, Trash2, Sparkles, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { useVault } from "../lib/vault.js";
import { chat, aiEnabled } from "../lib/ai.js";
import { Empty, haptic } from "../ui.jsx";

const NOTE_COLORS = [null, "#ff9f0a", "#ffd60a", "#30d158", "#64d2ff", "#bf5af2", "#ff453a"];

const textOf = (html) => {
  const d = document.createElement("div");
  d.innerHTML = html || "";
  d.querySelectorAll("li, p, h1, h2, h3").forEach((el) => el.append("\n"));
  return d.textContent.replace(/\n{3,}/g, "\n\n").trim();
};

export default function Notes({ intent, clearIntent }) {
  const notes = useVault((s) => s.data.note);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);
  useEffect(() => {
    if (intent === "note") {
      setOpen({});
      clearIntent();
    }
  }, [intent]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return Object.values(notes)
      .filter((n) => !s || `${n.title} ${n.text}`.toLowerCase().includes(s))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [notes, q]);
  const pinned = list.filter((n) => n.pinned);
  const rest = list.filter((n) => !n.pinned);

  return (
    <div className="absolute inset-0 overflow-y-auto tab-safe">
      <header className="px-5 pt-[max(20px,env(safe-area-inset-top))] flex items-end justify-between">
        <h1 className="large-title">Notes</h1>
        <button onClick={() => (haptic(), setOpen({}))} aria-label="New note" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-primary active:bg-fill">
          <Plus className="w-7 h-7" />
        </button>
      </header>
      <div className="mx-4 mt-3 mb-5 flex items-center gap-2 h-10 rounded-[10px] bg-fill px-3">
        <Search className="w-[18px] h-[18px] text-label2" />
        <input className="flex-1 bg-transparent outline-none text-[17px] placeholder:text-label2" placeholder="Search notes" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {!list.length ? (
        <Empty icon="📝" title={q ? "No matching notes" : "Your private notebook"} text="Lists, ideas, bills to pay, things to remember. Encrypted like everything else." />
      ) : (
        <>
          {pinned.length > 0 && <Grid label="Pinned" notes={pinned} onOpen={setOpen} />}
          <Grid label={pinned.length ? "Notes" : null} notes={rest} onOpen={setOpen} />
        </>
      )}
      {open && <Editor note={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Grid({ label, notes, onOpen }) {
  if (!notes.length) return null;
  return (
    <section className="mb-6">
      {label && <div className="section-label">{label}</div>}
      <div className="columns-2 gap-3 px-4">
        {notes.map((n) => {
          const done = (n.html?.match(/data-checked="true"/g) || []).length;
          const total = (n.html?.match(/data-type="taskItem"/g) || []).length;
          return (
            <motion.button
              layout
              key={n.id}
              onClick={() => (haptic(), onOpen(n))}
              className="pressable break-inside-avoid mb-3 w-full text-left rounded-2xl bg-surface p-4 relative overflow-hidden"
            >
              {n.color && <span className="absolute left-0 top-0 bottom-0 w-1" style={{ background: n.color }} />}
              {n.title && <div className="headline mb-1 line-clamp-2">{n.title}</div>}
              <div className="text-[15px] text-label2 whitespace-pre-line line-clamp-6 leading-snug">{n.text || "Empty note"}</div>
              <div className="caption mt-2 flex justify-between">
                <span>{new Date(n.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                {total > 0 && <span className="tnum">{done}/{total} ✓</span>}
              </div>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}

function Editor({ note, onClose }) {
  const [title, setTitle] = useState(note.title || "");
  const [color, setColor] = useState(note.color || null);
  const [pinned, setPinned] = useState(!!note.pinned);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [undo, setUndo] = useState(null);
  const editor = useEditor({
    extensions: [StarterKit, TaskList, TaskItem.configure({ nested: true }), Placeholder.configure({ placeholder: "Start writing…" })],
    content: note.html || "",
    immediatelyRender: true,
    editorProps: { attributes: { class: "prose-kosh outline-none min-h-[50vh] text-[17px] leading-relaxed selectable" } },
  });

  const save = async () => {
    const html = editor?.getHTML() || "";
    const text = textOf(html);
    if (!title.trim() && !text) {
      if (note.id) await useVault.getState().remove("note", note.id);
      return onClose();
    }
    if (note.id && html === note.html && title === (note.title || "") && color === (note.color || null) && pinned === !!note.pinned) return onClose();
    await useVault.getState().put("note", { ...note, title: title.trim(), html, text, color, pinned });
    onClose();
  };
  const del = async () => {
    if (note.id) await useVault.getState().remove("note", note.id);
    toast("Note deleted");
    onClose();
  };

  const ai = async (mode) => {
    if (!aiEnabled()) return toast.error("Turn on free AI in Home › Settings › AI first.");
    const text = textOf(editor.getHTML());
    if (!text) return;
    setBusy(true);
    const before = editor.getHTML();
    const prompts = {
      tidy: "Rewrite this note so it is clear and well organised. Keep every fact. Use short paragraphs or bullet points. Reply with the note only, in plain text with '- ' bullets and '[ ] ' for tasks.",
      tasks: "Turn this note into a checklist of concrete tasks. Reply with one task per line, each starting with '[ ] '. Nothing else.",
      summary: "Summarise this note in 2 to 4 short bullet points starting with '- '. Reply with the bullets only.",
    };
    try {
      const out = await chat([
        { role: "system", content: "You help the user with their private notes. Be concise. Never invent facts." },
        { role: "user", content: `${prompts[mode]}\n\nNote:\n${text}` },
      ]);
      const html = toHtml(out);
      if (mode === "summary") editor.commands.insertContentAt(0, `<p><strong>Summary</strong></p>${html}<hr>`);
      else editor.commands.setContent(html);
      setUndo(before);
      haptic(15);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const Tool = ({ on, active, label, children }) => (
    <button onMouseDown={(e) => e.preventDefault()} onClick={() => (haptic(), on())} aria-label={label} className={`w-11 h-11 rounded-full flex items-center justify-center ${active ? "text-primary bg-fill" : "text-label"}`}>
      {children}
    </button>
  );

  return (
    <motion.div className="fixed inset-0 z-40 bg-bg flex flex-col" initial={{ y: "100%" }} animate={{ y: 0 }} transition={{ type: "spring", stiffness: 380, damping: 40 }}>
      <div className="flex items-center justify-between px-2 pt-[max(8px,env(safe-area-inset-top))] pb-1">
        <button onClick={save} className="min-h-11 px-3 text-primary text-[17px] font-semibold">Done</button>
        <div className="flex items-center">
          {undo && (
            <button onClick={() => (editor.commands.setContent(undo), setUndo(null))} className="min-h-11 px-3 text-primary text-[15px] flex items-center gap-1">
              <Undo2 className="w-4 h-4" /> Undo AI
            </button>
          )}
          <button onClick={() => setPinned(!pinned)} className="w-11 h-11 flex items-center justify-center text-primary" aria-label={pinned ? "Unpin" : "Pin"}>
            {pinned ? <PinOff className="w-[22px] h-[22px]" /> : <Pin className="w-[22px] h-[22px]" />}
          </button>
          <button onClick={() => (confirmDel ? del() : setConfirmDel(true))} className={`min-h-11 px-3 flex items-center ${confirmDel ? "text-ios-red text-[15px] font-semibold" : "text-primary"}`} aria-label="Delete note">
            {confirmDel ? "Delete?" : <Trash2 className="w-[22px] h-[22px]" />}
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-5">
        <input className="w-full bg-transparent outline-none title2 py-2 placeholder:text-label3" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="flex gap-2.5 py-2">
          {NOTE_COLORS.map((c) => (
            <button key={c || "none"} onClick={() => setColor(c)} className={`w-6 h-6 rounded-full ring-offset-2 ring-offset-bg ${color === c ? "ring-2 ring-primary" : ""}`} style={{ background: c || "var(--k-fill)" }} aria-label={c ? `Colour ${c}` : "No colour"} />
          ))}
        </div>
        <EditorContent editor={editor} />
      </div>
      <div className="border-t hairline bg-surface/90 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
        <div className="flex items-center justify-between px-2 h-[52px]">
          <div className="flex">
            <Tool label="Checklist" active={editor?.isActive("taskList")} on={() => editor.chain().focus().toggleTaskList().run()}><ListChecks className="w-[22px] h-[22px]" /></Tool>
            <Tool label="Bullets" active={editor?.isActive("bulletList")} on={() => editor.chain().focus().toggleBulletList().run()}><List className="w-[22px] h-[22px]" /></Tool>
            <Tool label="Heading" active={editor?.isActive("heading")} on={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 className="w-[22px] h-[22px]" /></Tool>
            <Tool label="Bold" active={editor?.isActive("bold")} on={() => editor.chain().focus().toggleBold().run()}><Bold className="w-[22px] h-[22px]" /></Tool>
          </div>
          <AiMenu busy={busy} onPick={ai} />
        </div>
      </div>
    </motion.div>
  );
}

function AiMenu({ busy, onPick }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} disabled={busy} className="h-11 px-3 rounded-full flex items-center gap-1.5 text-primary text-[15px] font-medium" aria-label="AI tools">
        <Sparkles className={`w-5 h-5 ${busy ? "animate-pulse" : ""}`} /> {busy ? "Thinking…" : "AI"}
      </button>
      {open && (
        <motion.div initial={{ opacity: 0, scale: 0.9, y: 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} className="absolute right-0 bottom-12 w-56 rounded-2xl bg-surface2/95 backdrop-blur-xl shadow-2xl overflow-hidden origin-bottom-right">
          {[["tidy", "Tidy up"], ["tasks", "Make a checklist"], ["summary", "Add a summary"]].map(([id, l]) => (
            <button key={id} onClick={() => (setOpen(false), onPick(id))} className="w-full text-left px-4 min-h-11 text-[17px] border-b hairline last:border-0 active:bg-fill">{l}</button>
          ))}
        </motion.div>
      )}
    </div>
  );
}

// Plain AI text -> editor HTML (tasks, bullets, paragraphs).
function toHtml(text) {
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = String(text).replace(/\r/g, "").split("\n");
  let html = "";
  let mode = null;
  const close = () => {
    if (mode === "task") html += "</ul>";
    if (mode === "bullet") html += "</ul>";
    mode = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    const task = line.match(/^(?:[-*]\s*)?\[( |x|X)\]\s*(.*)$/);
    const bullet = !task && line.match(/^[-*•]\s+(.*)$/);
    if (task) {
      if (mode !== "task") (close(), (html += '<ul data-type="taskList">'), (mode = "task"));
      html += `<li data-type="taskItem" data-checked="${task[1] !== " "}"><p>${esc(task[2])}</p></li>`;
    } else if (bullet) {
      if (mode !== "bullet") (close(), (html += "<ul>"), (mode = "bullet"));
      html += `<li><p>${esc(bullet[1])}</p></li>`;
    } else {
      close();
      if (line) html += `<p>${esc(line.replace(/^#+\s*/, "").replace(/\*\*/g, ""))}</p>`;
    }
  }
  close();
  return html;
}
