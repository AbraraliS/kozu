import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Imap, internalDate, latin, type Wire } from "../src/lib/imap";
import { appPassword, asSms, base64, isCardStatement, mailDay, openMail, plainOf, readAlert, signedBy } from "../src/lib/mail";
import { leftOn } from "../src/lib/bills";
import { readBankSms } from "../src/lib/sms";
import { readCardSms } from "../src/lib/billsms";
import { memoryStore } from "../src/lib/store";
import { enableSync } from "../src/lib/sync";
import { forBackup, getStore, setStore, useVault } from "../src/lib/vault";

// Made-up mails, names, cards and passwords only.
vi.mock("../modules/kosh-sms", () => ({ listSms: async () => [] }));
vi.mock("../modules/kosh-mail", () => ({ mailSupported: () => true, openGmail: async () => { throw new Error("no network in tests"); } }));
vi.mock("../src/lib/hooks", () => ({}));
const { addBox, allBoxes, checkMail, checkMailQuietly, doneWaiting, fetchWaiting, removeBox, setMailLine } = await import("../src/lib/mailstore");

const enc = (s: string) => Uint8Array.from(Buffer.from(s, "latin1"));
type M = { uid: number; raw: string; at?: string; kind: "bill" | "alert" };
/** A pretend Gmail: answers the way Gmail's own pages describe, in pieces of any size. */
function gmail(box: { mails: M[]; user?: string; pass?: string; validity?: number; piece?: number; dropAt?: number; log: string[] }) {
  return async (): Promise<Wire> => {
    let out = Buffer.from("* OK Gimap ready for requests\r\n", "latin1"), closed = false, reads = 0;
    const say = (s: string) => { out = Buffer.concat([out, Buffer.from(s, "latin1")]); };
    return {
      send: async (b) => {
        const line = latin(b).trimEnd(), [tag, ...r] = line.split(" "), cmd = r.join(" ");
        box.log.push(cmd.replace(/^(LOGIN \S+) .*/, "$1 ***"));
        if (cmd.startsWith("LOGIN")) return say(cmd === `LOGIN "${box.user || "a@example.com"}" "${box.pass || "abcdabcdabcdabcd"}"` ? `* CAPABILITY IMAP4rev1\r\n${tag} OK authenticated (Success)\r\n` : `${tag} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
        if (cmd.startsWith("LIST")) return say(`* LIST (\\HasNoChildren) "/" "INBOX"\r\n* LIST (\\HasChildren \\Noselect) "/" "[Gmail]"\r\n* LIST (\\All \\HasNoChildren) "/" {16}\r\n[Gmail]/All Mail\r\n${tag} OK Success\r\n`);
        if (cmd.startsWith("EXAMINE")) return say(`* ${box.mails.length} EXISTS\r\n* OK [UIDVALIDITY ${box.validity || 7}] UIDs valid.\r\n* OK [UIDNEXT ${Math.max(0, ...box.mails.map((m) => m.uid)) + 1}] Predicted next UID.\r\n${tag} OK [READ-ONLY] EXAMINE\r\n`);
        if (cmd.startsWith("UID SEARCH")) {
          const from = Number(/UID (\d+):\*/.exec(cmd)?.[1] || 0), kind = cmd.includes("filename:pdf") ? "bill" : "alert", all = box.mails.filter((m) => m.kind === kind);
          return say(`* SEARCH${all.filter((m) => m.uid >= from).map((m) => " " + m.uid).join("") || (from && all.length ? " " + all[all.length - 1].uid : "")}\r\n${tag} OK SEARCH completed (Success)\r\n`);
        }
        if (cmd.startsWith("UID FETCH")) {
          const ids = cmd.split(" ")[2].split(",").map(Number), max = Number(/<0\.(\d+)>/.exec(cmd)?.[1] || 0);
          for (const m of box.mails.filter((x) => ids.includes(x.uid))) {
            const raw = max ? m.raw.slice(0, max) : m.raw;
            say(cmd.includes("BODY") ? `* 1 FETCH (UID ${m.uid} RFC822.SIZE ${m.raw.length} INTERNALDATE "${m.at || " 5-Jan-2027 10:00:00 +0530"}" BODY[]${max ? "<0>" : ""} {${raw.length}}\r\n${raw})\r\n` : `* 1 FETCH (UID ${m.uid} RFC822.SIZE ${m.raw.length})\r\n`);
          }
          return say(`${tag} OK Success\r\n`);
        }
        if (cmd === "LOGOUT") return say(`* BYE LOGOUT Requested\r\n${tag} OK bye\r\n`);
        throw new Error("Kozu asked for something it never should: " + cmd);
      },
      receive: async () => {
        await new Promise((r) => setTimeout(r, 0));
        if (closed || (box.dropAt && ++reads > box.dropAt)) return new Uint8Array(0);
        const n = Math.min(out.length, box.piece || 7919), b = out.subarray(0, n);
        out = out.subarray(n);
        return new Uint8Array(b);
      },
      close: async () => { closed = true; },
    };
  };
}
const pdf = (n: string) => readFileSync(new URL(`./fixtures/pdf/${n}.pdf`, import.meta.url));
const good = (d: string) => `Authentication-Results: mx.google.com;\r\n       dkim=pass header.i=@${d} header.s=s1 header.b=AbCd12;\r\n       spf=pass (google.com: domain of x@${d} designates 192.0.2.1 as permitted sender) smtp.mailfrom=x@${d};\r\n       dmarc=pass (p=REJECT sp=REJECT dis=NONE) header.from=${d}\r\n`;
const statement = (bank: string, from: string, file: string, id: string, subject = `${bank} Bank Credit Card Statement for the period`, auth = good(from.split("@")[1])) =>
  `Delivered-To: a@example.com\r\n${auth}From: "${bank} Bank" <${from}>\r\nMessage-ID: <${id}@example>\r\nSubject: =?UTF-8?B?${Buffer.from(subject).toString("base64")}?=\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed;\r\n boundary="b1"\r\n\r\npreamble\r\n--b1\r\nContent-Type: multipart/alternative; boundary=b2\r\n\r\n--b2\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n<p>Dear Customer,=20=\r\n your statement</p>\r\n--b2--\r\n--b1\r\nContent-Type: application/octet-stream; name="s.pdf"\r\nContent-Disposition: attachment; filename="s.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n${pdf(file).toString("base64").replace(/.{76}/g, "$&\r\n")}\r\n--b1--\r\n`;
const alert = (from: string, text: string, id: string, auth = good(from.split("@")[1])) => `${auth}From: <${from}>\r\nMessage-ID: <${id}@example>\r\nSubject: alert\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<html><style>p{}</style><p>${text}</p></html>\r\n`;

const v = () => useVault.getState(), rows = (t: string) => Object.values((v().data as any)[t]) as any[];
beforeEach(async () => { setStore(memoryStore()); await v().init(); await v().createVault("a long test password"); });
const known = () => v().put("card", { cardType: "pan", holder: "TEST PERSON", dob: "1990-01-01" } as any);

describe("who a mail is from", () => {
  const h = (raw: string) => signedBy(openMail(enc(raw)).headers), body = "\r\nhi";
  it("the bank's own signature, checked by Gmail, old and new addresses", () => {
    expect(h(`${good("icici.bank.in")}From: ICICI <credit_cards@icici.bank.in>\r\n${body}`)).toBe("icici");
    expect(h(`${good("mailer.hdfcbank.net")}From: a@hdfcbank.net\r\n${body}`)).toBe("hdfc");
  });
  it.each([
    ["no result at all", `From: a@icicibank.com\r\n${body}`],
    ["written by the sender, under Gmail's own", `Authentication-Results: mx.google.com; dkim=none\r\n${good("icicibank.com")}From: a@icicibank.com\r\n${body}`],
    ["another server's word", `${good("icicibank.com").replace("mx.google.com", "mx.evil.example")}From: a@icicibank.com\r\n${body}`],
    ["signed by someone else", `${good("evil.example")}From: ICICI <a@icicibank.com>\r\n${body}`],
    ["signed by the bank, shown as another sender", `${good("icicibank.com")}From: "a@icicibank.com" <x@evil.example>\r\n${body}`],
    ["a look-alike", `${good("icicibank.com.evil.example")}From: a@icicibank.com.evil.example\r\n${body}`],
    ["a name that only ends alike", `${good("myicicibank.com")}From: a@myicicibank.com\r\n${body}`],
    ["failed", `${good("icicibank.com").replace("dkim=pass", "dkim=fail")}From: a@icicibank.com\r\n${body}`],
    ["hidden in a comment", `Authentication-Results: mx.google.com; spf=pass (x; dkim=pass header.i=@icicibank.com;) smtp.mailfrom=a@evil.example\r\nFrom: a@icicibank.com\r\n${body}`],
    ["hidden in a quoted address", `Authentication-Results: mx.google.com; spf=pass smtp.mailfrom="; dkim=pass header.i=@icicibank.com;"@evil.example\r\nFrom: a@icicibank.com\r\n${body}`],
    ["two senders", `${good("icicibank.com")}From: a@icicibank.com\r\nFrom: b@evil.example\r\n${body}`],
  ])("nobody: %s", (_n, raw) => expect(h(raw)).toBeUndefined());
});

const ALERTS: ["hdfc" | "icici" | "idfc" | "cred", string, object][] = [
  ["hdfc", "We would like to inform you that Rs. 1,234.50 has been debited from your HDFC Bank Credit Card ending 1111 towards EXAMPLE CAFE on 05 Dec, 2026 at 10:11:12 . To check your available balance", { kind: "spend", last4: "1111", a: 123450, day: "2026-12-05", who: "EXAMPLE CAFE" }],
  ["hdfc", "Transaction Details: Rs.45.00 has been debited from your RuPay Credit Card (ending 1111) Paid to: shop@upi Date: 05-12-26 UPI Transaction Reference Number: 1", { a: 4500, day: "2026-12-05", who: "shop@upi" }],
  ["icici", "Your ICICI Bank Credit Card XX1111 has been used for a transaction of INR 2,000.00 on Dec 05, 2026 at 01:02:03. Info: EXAMPLE STORE. The Available Credit Limit on your card is INR 98,000.00 and Total", { a: 200000, who: "EXAMPLE STORE" }],
  ["icici", "We have received payment of INR 5,000.00 towards your ICICI Bank Credit Card XX1111 on Dec 05, 2026.", { kind: "paid", bank: "icici", last4: "1111", a: 500000, day: "2026-12-05" }],
  ["idfc", "Payment of Rs. 1,000.00 has been received on your FIRST Wealth Credit Card ending with XX1111 on 05 Dec 2026. Do not share", { kind: "paid", a: 100000 }],
  ["cred", "your credit card payment was successful in 4.9 seconds HDFC Bank •••• 1111 payment details amount paid ₹500.00 payment date Dec 11, 2026 credited to card Dec 11, 2026 transaction summary", { kind: "paid", bank: "hdfc", a: 50000, day: "2026-12-11" }],
];
describe("alerts", () => {
  it.each(ALERTS)("%s: %s", (by, text, want) => {
    const a = readAlert(by, text)!;
    expect(a).toMatchObject(want);
    const s = asSms(a, "m:x", 0);
    if (a.kind === "paid") expect(readCardSms(s.body, s.address)).toMatchObject({ kind: "paid", bank: a.bank, last: a.last4, a: a.a, day: a.day });
    else expect(readBankSms(s.body, s.address)).toMatchObject({ amount: a.a / 100, direction: "out", last4: a.last4 });
  });
  it.each([["icici", "Pay INR 500 today"], ["icici", "Credit Card XX1111 has been used for a transaction of USD 20.00 on Dec 05, 2026 at 01:02:03. Info: X. The Available Credit Limit"], ["hdfc", "Rs.45.00 is debited from your account 1111 to x on 05-12-26"], ["icici", ALERTS[0][1]], ["cred", "HDFC Bank •••• 1111 bill summary total amount due ₹500.00 due date Dec 21, 2026"]] as const)("not one: %s %s", (by, t) => expect(readAlert(by, t)).toBeNull());
  it("days", () => { expect(mailDay("5 December 2026")).toBe("2026-12-05"); for (const x of ["31 Feb 2026", "05/2026", "5 Foo 2026"]) expect(mailDay(x)).toBeUndefined(); });
  it("subjects and passwords", () => {
    expect(isCardStatement("Your HDFC Bank - Example Credit Card Statement")).toBe(true); expect(isCardStatement("Savings account statement")).toBe(false);
    expect(appPassword("abcd efgh ijkl mnop")).toBe("abcdefghijklmnop"); for (const x of ["", "MyRealPassword1!", "abcdefgh"]) expect(appPassword(x)).toBeNull();
    expect(plainOf("<style>a</style>Paid &#8377;5&nbsp;at <b>A&amp;B")).toBe("Paid ₹5 at A&B");
  });
});

describe("a mail's parts", () => {
  it("any length of base64, broken over lines or cut off", () => {
    for (let n = 0; n < 40; n++) { const b = Buffer.from(Array.from({ length: n }, (_, i) => (i * 37 + n) & 255)), t = b.toString("base64").replace(/.{10}/g, "$&\r\n"); expect(Buffer.from(base64(enc(t))).equals(b)).toBe(true); }
    expect(Buffer.from(base64(enc("QUJDRE"))).toString()).toBe("ABCD");
  });
  it("odd mails: no body, no end mark, a mark inside text, words in two pieces", () => {
    expect(openMail(enc("Subject: a")).subject).toBe("a");
    const m = openMail(enc('Subject: =?UTF-8?B?4oK5?= =?UTF-8?Q?5_ok?=\nContent-Type: multipart/mixed; boundary="x+y"\n\n--x+y\n\none --x+y two\n--x+yz\n--x+y\nContent-Type: application/pdf\nContent-Transfer-Encoding: base64\n\nQUJD\nREVG'));
    expect(m.subject).toBe("₹5 ok"); expect(m.text).toBe("one --x+y two --x+yz"); expect(m.pdfs.map((p) => Buffer.from(p).toString())).toEqual(["ABCDEF"]);
  });
});

describe("the line to Gmail", () => {
  it("gives the same answers in pieces of any size, and only looks", async () => {
    for (const piece of [1, 13, 100000]) {
      const log: string[] = [], c = await Imap.open(await gmail({ mails: [{ uid: 5, raw: "A: b\r\n\r\nx {3}\r\ny)", kind: "bill" }, { uid: 9, raw: "Z", kind: "bill" }], piece, log })(), "a@example.com", "abcdabcdabcdabcd");
      await c.look();
      expect([c.uidValidity, c.uidNext]).toEqual([7, 10]);
      expect(await c.search("filename:pdf")).toEqual([5, 9]);
      expect(await c.search("filename:pdf", 9)).toEqual([]); // the server names the last one again
      const got: string[] = [];
      await c.read([5, 9], (m) => got.push(latin(m.body!)));
      expect(got).toEqual(["A: b\r\n\r\nx {3}\r\ny)", "Z"]);
      await c.close();
      expect(log.every((l) => /^(LOGIN|LIST|EXAMINE|UID SEARCH|UID FETCH \S+ \(UID.*(BODY\.PEEK\[\]|RFC822\.SIZE)|LOGOUT)/.test(l))).toBe(true);
    }
  });
  it("says what is wrong", async () => {
    await expect(Imap.open(await gmail({ mails: [], log: [] })(), "a@example.com", "wrongwrongwrongw")).rejects.toMatchObject({ code: "password" });
    await expect(Imap.open(await gmail({ mails: [], log: [], dropAt: 1 })(), "a@example.com", "abcdabcdabcdabcd")).rejects.toMatchObject({ code: "offline" });
  });
  it("cannot be broken out of with a line break", async () => { const log: string[] = []; await expect(Imap.open(await gmail({ mails: [], log })(), 'a"\r\nk9 DELETE x', "p")).rejects.toMatchObject({ code: "password" }); expect(log).toEqual([]); });
  it("times", () => expect(internalDate("05-Jan-2027 10:00:00 +0530")).toBe(Date.UTC(2027, 0, 5, 4, 30)));
});

describe("mail becomes bills", () => {
  it("reads a locked statement from the bank, keeps no mail, and does it once", async () => {
    await known();
    const box = { mails: [{ uid: 3, raw: statement("ICICI", "credit_cards@icici.bank.in", "icici", "s1"), kind: "bill" as const }, { uid: 4, raw: statement("ICICI", "credit_cards@icici.bank.in", "icici", "s2", undefined, ""), kind: "bill" as const }], log: [] as string[] };
    setMailLine(gmail(box));
    await addBox(" A@Example.com ", "abcdabcdabcdabcd", false);
    expect(await checkMail()).toMatchObject({ bills: 1 });
    expect(rows("bill")).toHaveLength(1);
    expect(rows("card").find((c) => c.cardType === "payment")).toMatchObject({ billPassword: "test0101" });
    expect(await checkMail()).toMatchObject({ bills: 0 });
    expect(box.log.filter((l) => l.includes("BODY.PEEK")).length).toBe(2); // each mail was fetched one time
    expect(await checkMail({ older: true })).toMatchObject({ bills: 0 });
    expect(rows("bill")).toHaveLength(1);
    expect(JSON.stringify(v().data)).not.toContain("your statement");
  });
  it("a statement it cannot open waits for its password, and is fetched again then", async () => {
    setMailLine(gmail({ mails: [{ uid: 3, raw: statement("HDFC", "emailstatements.cards@hdfcbank.bank.in", "hdfc", "s1"), kind: "bill" }], log: [] }));
    const b = await addBox("a@example.com", "abcdabcdabcdabcd", false);
    await checkMail(); await checkMail();
    expect(allBoxes()[0].waiting).toMatchObject([{ uid: 3, bank: "hdfc", why: "locked" }]);
    expect(Buffer.from(await fetchWaiting({ box: b.id, uid: 3 })).equals(pdf("hdfc"))).toBe(true);
    await doneWaiting({ box: b.id, uid: 3 }, true);
    expect(allBoxes()[0].waiting).toEqual([]);
  });
  it("one bank's mail cannot speak for another bank's card", async () => {
    await known();
    setMailLine(gmail({ mails: [{ uid: 3, raw: statement("HDFC", "emailstatements.cards@hdfcbank.bank.in", "icici", "s1"), kind: "bill" }], log: [] }));
    await addBox("a@example.com", "abcdabcdabcdabcd", false);
    await checkMail();
    expect(rows("bill")).toHaveLength(0);
    expect(allBoxes()[0].waiting).toMatchObject([{ why: "check" }]);
  });
  it("a payment told by mail in two accounts and by SMS counts once", async () => {
    const day = new Date(Date.now() - 86400_000), d = `${day.toLocaleString("en-US", { month: "short" })} ${String(day.getDate()).padStart(2, "0")}, ${day.getFullYear()}`, iso = (n: number) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
    const raw = alert("credit_cards@icici.bank.in", `We have received payment of INR 200.00 towards your ICICI Bank Credit Card XX1111 on ${d}.`, "p1");
    await v().put("bill", { bank: "icici", last4: "1111", day: iso(-9), due: iso(9), total: 60000, from: "sms", heard: [{ id: "77", a: 20000, d: iso(-2) }] } as any);
    const one = gmail({ mails: [{ uid: 8, raw, kind: "alert" }], log: [] }), two = gmail({ mails: [{ uid: 2, raw, kind: "alert" }], user: "b@example.com", log: [] });
    setMailLine(one); await addBox("a@example.com", "abcdabcdabcdabcd", false);
    setMailLine(two); await addBox("b@example.com", "abcdabcdabcdabcd", false);
    let n = 0; setMailLine(() => (n++ % 2 ? two() : one()));
    await checkMail();
    expect(allBoxes().map((b) => b.problem)).toEqual([undefined, undefined]);
    expect(rows("bill")[0].heard).toHaveLength(2);
    expect(leftOn(rows("bill")[0])).toBe(40000);
  });
  it("spends are only suggested when asked for, into the inbox, once", async () => {
    const day = new Date(), text = `Rs. 1,234.50 has been debited from your HDFC Bank Credit Card ending 1111 towards EXAMPLE CAFE on ${String(day.getDate()).padStart(2, "0")} ${day.toLocaleString("en-US", { month: "short" })}, ${day.getFullYear()} at 10:11:12 .`;
    const at = `${String(day.getUTCDate()).padStart(2, "0")}-${day.toLocaleString("en-US", { month: "short", timeZone: "UTC" })}-${day.getUTCFullYear()} 00:00:01 +0000`;
    const box = { mails: [{ uid: 8, raw: alert("alerts@hdfcbank.bank.in", text, "x1"), at, kind: "alert" as const }], log: [] as string[] };
    setMailLine(gmail(box));
    const b = await addBox("a@example.com", "abcdabcdabcdabcd", false);
    await checkMail();
    expect(rows("pending")).toHaveLength(0);
    await v().put("mail", { ...allBoxes()[0], spends: true, alerts: 0 } as any);
    expect(await checkMail()).toMatchObject({ spends: 1 });
    expect(rows("pending")[0]).toMatchObject({ source: "sms", proposal: { kind: "expense", amount: 1234.5 } });
    await v().put("mail", { ...allBoxes()[0], alerts: 0 } as any);
    await checkMail();
    expect(rows("pending")).toHaveLength(1);
    expect(b.id).toBe(allBoxes()[0].id);
  });
});

describe("the accounts", () => {
  it("only a password that works is kept; a refused one is not tried again by itself", async () => {
    const log: string[] = [], box = { mails: [], log, pass: "abcdabcdabcdabcd" };
    setMailLine(gmail(box));
    await expect(addBox("a@example.com", "zzzzzzzzzzzzzzzz", false)).rejects.toMatchObject({ code: "password" });
    expect(allBoxes()).toHaveLength(0);
    await addBox("a@example.com", "abcdabcdabcdabcd", false);
    box.pass = "changedchangedch";
    await expect(checkMail()).rejects.toMatchObject({ code: "password" });
    const n = log.length;
    await checkMailQuietly();
    expect(log.length).toBe(n);
    expect(allBoxes()[0].problem).toBe("password");
  });
  it("one removed during a check stays gone, and is not in the bin", async () => {
    await known();
    setMailLine(gmail({ mails: [{ uid: 3, raw: statement("ICICI", "credit_cards@icici.bank.in", "icici", "s1"), kind: "bill" }], piece: 400, log: [] }));
    const b = await addBox("a@example.com", "abcdabcdabcdabcd", false), run = checkMail();
    await new Promise((r) => setTimeout(r, 5));
    await removeBox(b.id);
    await run;
    expect(rows("mail")).toHaveLength(0); expect(rows("bin")).toHaveLength(0);
  });
  it("the password is stored locked, never synced and not in a backup", async () => {
    setMailLine(gmail({ mails: [], log: [] }));
    const b = await addBox("a@example.com", "abcdabcdabcdabcd", false), all = await getStore().all();
    expect(JSON.stringify(all)).not.toContain("abcdabcd");
    expect(all.some((r) => r.id === b.id)).toBe(true);
    expect(forBackup(all).some((r) => r.id === b.id)).toBe(false);
    const sent: any[] = [];
    vi.stubGlobal("fetch", async (url: string, init: any) => { const body = init?.body ? JSON.parse(init.body) : {}; sent.push(body); return { ok: true, json: async () => (url.endsWith("/sync") ? { cursor: 0, records: [], keyinfo: body.keyinfo } : { ok: true }) } as any; });
    await enableSync("https://sync.example");
    vi.unstubAllGlobals();
    expect(sent.flatMap((x) => x.push || []).filter((r: any) => !r.deleted).map((r: any) => r.id)).not.toContain(b.id);
  });
  it("the phone's part can only reach Gmail, over a checked line", () => {
    const kt = readFileSync(new URL("../modules/kosh-mail/android/src/main/java/dev/criza/kosh/mail/KoshMailModule.kt", import.meta.url), "utf8");
    expect(kt).toContain('const val HOST = "imap.gmail.com"');
    expect(kt).toMatch(/AsyncFunction\("open"\) Coroutine \{ ->/); // takes no address
    expect(kt).toContain('endpointIdentificationAlgorithm = "HTTPS"');
  });
});
