// A small icon for what a note, folder or label is about, worked out on the phone from its own words. An emoji the
// owner picked always wins. Matching is by whole words (English, Hinglish, Hindi, Gujarati). Pure and tested.
import type { NoteLike } from "./notes";

// First match wins, so the more telling subjects come first.
const SUBJECTS = [
  ["cake", "birthday|bday|anniversary|janamdin|जन्मदिन|જન્મદિવસ"],
  ["travel", "trip|travel|flight|itinerary|packing|hotel|tour|vacation|holiday|safar|yatra|यात्रा|सफर|પ્રવાસ"],
  ["cook", "recipes?|cook(?:ing)?|ingredients|रेसिपी|રેસીપી"],
  ["cart", "shopping|groceries|grocery|kirana|sabzi|ration|to buy|wishlist|सब्जी|किराना|શાક|કરિયાણું"],
  ["gym", "gym|workout|exercise|fitness|diet|yoga|कसरत|કસરત"],
  ["medical", "doctor|medicines?|dawa|hospital|prescription|health|blood|दवा|डॉक्टर|દવા"],
  ["school", "stud(?:y|ies)|exams?|class(?:es)?|homework|college|school|syllabus|course|पढ़ाई|परीक्षा|અભ્યાસ|પરીક્ષા"],
  ["book", "books?|reading|chapter|kitab|किताब|પુસ્તક"],
  ["people", "meetings?|minutes|agenda|interview|team|मीटिंग|મીટિંગ"],
  ["tax", "gst|tax(?:es)?|itr|invoice"],
  ["cash", "money|budget|expenses?|kharcha|loan|emi|salary|udhaar|hisab|पैसे|खर्च|खर्चा|हिसाब|ખર્ચ|હિસાબ|પૈસા"],
  ["invest", "ipos?|stocks?|shares|mutual funds?|sip|invest(?:ment|ments|ing)?"],
  ["idea", "ideas?|brainstorm|inspiration|concept|विचार|વિચાર"],
  ["target", "goals?|targets?|habits?|resolutions?|लक्ष्य|ધ્યેય"],
  ["calendar", "week(?:ly)? plan|week|schedule|timetable|plan(?:ner)?|routine"],
  ["diary", "journal|diary|dear diary|डायरी|ડાયરી"],
  ["film", "movies?|films?|series|shows|watchlist|फिल्म|ફિલ્મ"],
  ["music", "songs?|music|lyrics|playlist|गाने|ગીત"],
  ["food", "food|restaurants?|menu|lunch|dinner|breakfast|chai|khana|खाना|ખાવાનું"],
  ["home", "home|house|rent|ghar|room|furniture|घर|ઘર"],
  ["tools", "repairs?|plumber|electrician|fix|maintenance"],
  ["car", "car|gaadi|garage|driving|गाड़ी|ગાડી"],
  ["bike", "bike|scooter|activa|cycle"],
  ["gift", "gifts?|presents?|तोहफा|ભેટ"],
  ["family", "family|kids?|baby|parents|mummy|papa|परिवार|પરિવાર"],
  ["pet", "dog|cat|pets?|vet"],
  ["code", "code|coding|api|bugs?|github|website|app"],
  ["laptop", "work|office|project|client|काम|કામ"],
  ["lock", "private|secret"],
  ["star", "important|favou?rites?|best"],
] as const;
export type NoteIcon = (typeof SUBJECTS)[number][0] | "checklist" | "mic" | "draw" | "photo" | "table";
// \b does not know Indian letters, so the edges are spelled out.
const RULES = SUBJECTS.map(([icon, words]) => [icon, new RegExp(`(?:^|[^\\p{L}\\p{M}\\p{N}])(?:${words})(?=$|[^\\p{L}\\p{M}\\p{N}])`, "iu")] as const);

export function iconFor(words: string): NoteIcon | undefined {
  return RULES.find(([, re]) => re.test(words))?.[0];
}
/** Title first, then folder and labels, then what the note is made of. Nothing for a locked note: its words stay in. */
export function noteIcon(n: Pick<NoteLike, "title" | "blocks" | "labels" | "folder" | "locked"> & { emoji?: string }): NoteIcon | undefined {
  if (n.emoji || n.locked) return undefined;
  const subject = iconFor(n.title || "") || iconFor([n.folder, ...(n.labels || [])].filter(Boolean).join(" , "));
  if (subject) return subject;
  const b = n.blocks || [];
  if (b.some((x) => x.au)) return "mic";
  if (b.some((x) => x.k === "c")) return "checklist";
  if (b.some((x) => x.ink)) return "draw";
  if (b.some((x) => x.k === "tb")) return "table";
  return b.some((x) => x.k === "p") ? "photo" : undefined;
}
