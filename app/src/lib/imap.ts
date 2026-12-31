// The mail protocol (IMAP), as little of it as Kozu needs: sign in, open "All Mail" to look only, search, read. The
// mailbox is opened with EXAMINE, which lets the server refuse every change, and mails are read with PEEK, so nothing is
// ever marked read. There is no command here that sends, moves or deletes. Pure: the line itself is handed in.
export type Wire = { send(b: Uint8Array): Promise<void>; /** Empty when the other side closed. */ receive(): Promise<Uint8Array>; close(): Promise<void> };
export type MailProblem = "offline" | "password" | "off" | "server";
export class MailError extends Error {
  code: MailProblem;
  constructor(code: MailProblem, message: string) { super(message); this.code = code; }
}
export type RawMail = { uid: number; at: number; size: number; body?: Uint8Array };

const LINE = 64 * 1024, LITERAL = 24 * 1024 * 1024;
const bytes = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return b; };
export const latin = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return s; };
const quote = (s: string) => { if (/[^\x20-\x7e]/.test(s)) throw new MailError("password", "Only plain letters, digits and signs can be used there."); return `"${s.replace(/[\\"]/g, "\\$&")}"`; };
/** One answer line; long pieces (mails) come as bytes beside it, marked {0}, {1} in the text. */
type Reply = { text: string; parts: Uint8Array[] };

export class Imap {
  private queue: Uint8Array[] = []; private head = 0; private have = 0; private n = 0;
  uidValidity = 0; uidNext = 0;
  private constructor(private wire: Wire) {}

  static async open(wire: Wire, user: string, password: string) {
    const c = new Imap(wire);
    try {
      const hello = await c.reply();
      if (!/^\* (OK|PREAUTH)/i.test(hello.text)) throw new MailError("server", "The mail server did not answer as expected.");
      try { await c.ask(`LOGIN ${quote(user)} ${quote(password)}`); } catch (e: any) {
        if (e instanceof MailError && e.code !== "server") throw e;
        const why = String(e?.message || "");
        if (/application-specific/i.test(why)) throw new MailError("password", "Gmail wants an app password here, not your normal one.");
        if (/imap|disabled|web login/i.test(why)) throw new MailError("off", "Gmail blocked this sign-in. Open Gmail once in your browser, then try again.");
        throw new MailError("password", "Gmail did not accept that address and app password.");
      }
      return c;
    } catch (e) { await wire.close(); throw e; }
  }

  /** Bytes up to the end of a line, or exactly n of them. */
  private async more() {
    let b: Uint8Array;
    try { b = await this.wire.receive(); } catch { throw new MailError("offline", "The connection to Gmail dropped."); }
    if (!b.length) throw new MailError("offline", "Gmail closed the connection.");
    this.queue.push(b); this.have += b.length;
  }
  private take(n: number) {
    const out = new Uint8Array(n);
    let at = 0;
    while (at < n) {
      const b = this.queue[0], piece = b.subarray(this.head, this.head + n - at);
      out.set(piece, at); at += piece.length; this.head += piece.length;
      if (this.head >= b.length) { this.queue.shift(); this.head = 0; }
    }
    this.have -= n;
    return out;
  }
  private async line() {
    for (let seen = 0, q = 0; ;) {
      for (; q < this.queue.length; q++) {
        const b = this.queue[q], from = q ? 0 : this.head, i = b.indexOf(10, from);
        if (i >= 0) return latin(this.take(seen + i - from + 1)).replace(/\r?\n$/, "");
        seen += b.length - from;
        if (seen > LINE) throw new MailError("server", "The mail server's answer was not understood.");
      }
      await this.more();
    }
  }
  private async reply(): Promise<Reply> {
    let text = "";
    const parts: Uint8Array[] = [];
    for (;;) {
      const l = await this.line(), m = /\{(\d{1,9})\}$/.exec(l);
      if (!m) return { text: text + l, parts };
      const n = Number(m[1]);
      if (n > LITERAL || parts.length > 200) throw new MailError("server", "That mail is too big.");
      while (this.have < n) await this.more();
      text += l.slice(0, -m[0].length) + `{${parts.length}}`;
      parts.push(this.take(n));
    }
  }
  /** Sends one command and gives each answer to `each` as it comes. */
  private async ask(command: string, each?: (r: Reply) => void) {
    const tag = `k${++this.n}`;
    try { await this.wire.send(bytes(`${tag} ${command}\r\n`)); } catch { throw new MailError("offline", "The connection to Gmail dropped."); }
    for (;;) {
      const r = await this.reply();
      if (r.text.startsWith(tag + " ")) {
        const rest = r.text.slice(tag.length + 1);
        if (/^OK\b/i.test(rest)) return;
        throw new MailError("server", rest.replace(/^(NO|BAD)\s*/i, "").slice(0, 200));
      }
      if (/^\* BYE/i.test(r.text)) throw new MailError("offline", "Gmail closed the connection.");
      each?.(r);
    }
  }

  /** All Mail has another name in every language but always the same mark. Hidden by the owner: the inbox instead. */
  async look() {
    let box = `"INBOX"`;
    await this.ask(`LIST "" "*"`, (r) => { const m = /^\* LIST \(([^)]*)\) (?:"[^"]*"|NIL) (.+)$/i.exec(r.text); if (m && /\\All\b/i.test(m[1])) box = m[2] === "{0}" ? quote(latin(r.parts[0])) : m[2]; });
    await this.ask(`EXAMINE ${box}`, (r) => {
      this.uidValidity = Number(/\[UIDVALIDITY (\d+)\]/i.exec(r.text)?.[1]) || this.uidValidity;
      this.uidNext = Number(/\[UIDNEXT (\d+)\]/i.exec(r.text)?.[1]) || this.uidNext;
    });
  }
  /** Gmail's own search, oldest first; only mails after `after` when given. */
  async search(query: string, after = 0) {
    const out: number[] = [];
    await this.ask(`UID SEARCH ${after ? `UID ${after + 1}:* ` : ""}X-GM-RAW ${quote(query)}`, (r) => { const m = /^\* SEARCH((?: \d+)*)/i.exec(r.text); if (m) for (const x of m[1].split(" ")) if (x) out.push(Number(x)); });
    return [...new Set(out)].filter((u) => u > after).sort((a, b) => a - b); // "n:*" always names the last mail, also an older one
  }
  /** Whole mails, or only the first `max` bytes of each, as they come in. */
  async read(uids: number[], each: (m: RawMail) => void, max?: number) {
    if (!uids.length) return;
    await this.ask(`UID FETCH ${uids.join(",")} (UID INTERNALDATE RFC822.SIZE BODY.PEEK[]${max ? `<0.${max}>` : ""})`, (r) => {
      const m = mailOf(r);
      if (m?.body) each(m);
    });
  }
  async sizes(uids: number[]) {
    const out = new Map<number, number>();
    if (uids.length) await this.ask(`UID FETCH ${uids.join(",")} (UID RFC822.SIZE)`, (r) => { const m = mailOf(r); if (m) out.set(m.uid, m.size); });
    return out;
  }
  async close() { try { await this.ask("LOGOUT"); } catch {} await this.wire.close(); }
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "05-Jan-2027 10:11:12 +0530" -> ms */
export function internalDate(s: string) {
  const m = /^\s*(\d{1,2})-([a-z]{3})-(\d{4}) (\d\d):(\d\d):(\d\d) ([+-])(\d\d)(\d\d)$/i.exec(s);
  if (!m) return 0;
  return Date.UTC(+m[3], MONTHS.indexOf(m[2].toLowerCase()), +m[1], +m[4], +m[5], +m[6]) - (m[7] === "-" ? -1 : 1) * (+m[8] * 60 + +m[9]) * 60_000;
}
function mailOf(r: Reply): RawMail | null {
  if (!/^\* \d+ FETCH /i.test(r.text)) return null;
  const uid = Number(/\bUID (\d+)/i.exec(r.text)?.[1]);
  if (!uid) return null;
  return { uid, size: Number(/RFC822\.SIZE (\d+)/i.exec(r.text)?.[1]) || 0, at: internalDate(/INTERNALDATE "([^"]+)"/i.exec(r.text)?.[1] || ""), body: /BODY\[\](?:<\d+>)? \{(\d+)\}/i.test(r.text) ? r.parts[Number(/BODY\[\](?:<\d+>)? \{(\d+)\}/i.exec(r.text)![1])] : undefined };
}
