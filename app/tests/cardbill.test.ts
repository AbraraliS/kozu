import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { glance, passwords, readDay, readSheet, visible } from "../src/lib/cardbill";
import { setNativePdfHash } from "../src/lib/crypto";
import { openPdf, type Glyph } from "../src/lib/pdf";
import { isFee, shopCategory, shopName } from "../src/lib/shops";

// All made up. The layouts and several cases come from CardDocket's own tests (MIT).
const HDFC = `Credit Card No. 111111XXXXXX1111
Statement Date 16 Dec, 2026
PREVIOUS STATEMENT DUES FINANCE CHARGES TOTAL AMOUNT DUE
RECEIVED (Current Billing Cycle)
x C600.00
C1,000.00 C1,000.00 + C600.40 + C0.00 =
MINIMUM DUE DUE DATE
C200.00 05 Jan, 2027
DATE & TIME TRANSACTION DESCRIPTION AMOUNT PI
01/12/2026| 10:11 EXAMPLE CAFE C 600.40 l
02/12/2026| 00:00 PAYMENT + C 1,000.00 l
03/12/2026| 09:00 EXAMPLE EMI C -0.00 l`;
const ICICI = `1111XXXXXXXX1111
STATEMENT DATE side text
December 18, 2026
PAYMENT DUE DATE side text
more side text
January 5, 2027 side
Total Amount due Previous Balance Purchases / Charges Cash Advances Payments / Credits
\`350.00 = + + -
\`100.00 \`400.00 \`0.00 \`150.00
Minimum Amount due CREDIT SUMMARY
\`100.00
01/12/2026 12345678901 EXAMPLE STORE IN 4 400.00
9% 02/12/2026 12345678902 BBPS Payment received 0 150.00 CR`;
const IDFC = `Payment Due Date Statement Period
r40.00 DR r10.00 DR r1,000 05/Jan/2027 21/Nov/2026 - 20/Dec/2026
Opening Balance r100.00
Purchases + r40.00
EMI & Other Debits + r0.00
Payments & Refunds - r100.00
Card Number: XXXX 1111
Purchases, EMIs & Other Debits
05 Dec 26 EXAMPLE SHOP 40.00 DR
Payments & Other Credits
EXAMPLE BBPS PAYMENT
06 Dec 26 100.00 CR
REF`;
const AXIS = `Payment Due Date Statement Generation Date
640.00 Dr 100.00 Dr 17/11/2026 - 16/12/2026 05/01/2027 16/12/2026
111111******1111 90,000.00
Previous Balance - Payments - Credits + Purchase + Cash Advance + Other Debit&Charges = Total Payment Due
500.00 Dr 500.00 60.00 600.00 0.00 100.00 640.00 Dr
01/12/2026 EXAMPLE CAFE,GOA RESTAURANTS 600.00 Dr 6.00 Cr
02/12/2026 BBPS PAYMENT RECEIVED 500.00 Cr
03/12/2026 REFUND EXAMPLE 60.00 Cr
04/12/2026 GST 100.00 Dr`;

describe("reading a statement", () => {
  it("HDFC: read, and the rounding of its total is allowed", () => {
    const s = readSheet(HDFC)!;
    expect(s).toMatchObject({ issuer: "hdfc", proved: true, total: 60000, due: "2027-01-05", day: "2026-12-16", last4: "1111", rounded: -40, min: 20000, prev: 100000 });
  });
  it("a line that does not add up is caught, never corrected", () => {
    expect(readSheet(HDFC.replace("CAFE C 600.40", "CAFE C 700.40"))).toMatchObject({ proved: false, total: 60000 });
    expect(readSheet(ICICI.replace("`350.00", "`351.00"))!.proved).toBe(false); // only HDFC may round
  });
  it("ICICI, with side text in between", () => {
    const s = readSheet(ICICI)!;
    expect(s).toMatchObject({ issuer: "icici", proved: true, day: "2026-12-18", due: "2027-01-05", min: 10000 });
    expect(s.lines).toEqual([["2026-12-01", "EXAMPLE STORE IN", 40000], ["2026-12-02", "BBPS Payment received", -15000]]);
  });
  it("IDFC and HDFC, with a description that wraps around its amount", () => {
    const s = readSheet(IDFC)!;
    expect(s).toMatchObject({ issuer: "idfc", proved: true, total: 4000 });
    expect(s.lines.map((l) => l[1])).toEqual(["EXAMPLE SHOP", "EXAMPLE BBPS PAYMENT REF"]);
    expect(readSheet(HDFC.replace("01/12/2026| 10:11 EXAMPLE CAFE C 600.40 l", "EXAMPLE HOTEL\n01/12/2026 | 10:11 C 600.40 l\nGOA"))!.lines[0][1]).toBe("EXAMPLE HOTEL GOA");
  });
  it("Axis, with its cashback column", () => {
    const s = readSheet(AXIS)!;
    expect(s).toMatchObject({ issuer: "axis", proved: true, total: 64000, min: 10000, due: "2027-01-05", day: "2026-12-16", debits: 70000, credits: 56000 });
    expect(s.lines).toHaveLength(4);
  });
  it("anything else is not read", () => { for (const t of ["", "Dear customer, pay INR 500 today", AXIS.replace("Previous Balance", "Balance")]) expect(readSheet(t)).toBeNull(); });
  it("reads what is drawn, not what is hidden under it", () => {
    const ch = (text: string, x: number, font = "Mulish"): Glyph => ({ text, x0: x, x1: x + 3, top: 10, bottom: 16, font, size: 6 });
    expect(visible([ch("9", 1), ch("R", 1, "VartaSet3"), ch("5", 5), ch("A", 5, "VartaSet3"), ch("7", 40)]).map((c) => c.text).join("")).toBe("107");
  });
  it("another bank: only what its labels say, and nothing that is said two ways", () => {
    const t = "XXXX XXXX XXXX 4321 Total Amount Due: Rs. 4,720.00 Minimum Amount Due (Rs.) 236.00 Payment Due Date 06/01/2027";
    expect(glance(t)).toEqual({ total: 472000, min: 23600, due: "2027-01-06", last4: "4321" });
    expect(glance(`${t} Total Amount Due 9,999.00`).total).toBeUndefined();
  });
  it("dates must be real", () => { expect(readDay("05-Jan-27")).toBe("2027-01-05"); expect(readDay("January 5, 2027")).toBe("2027-01-05"); for (const x of ["31/02/2027", "5/13/2027", "05/01", "aa bb cc"]) expect(readDay(x)).toBeUndefined(); });
});

describe("locked files", () => {
  const file = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/pdf/${n}.pdf`, import.meta.url)));
  it.each([["icici", "test0101", "AES-128"], ["hdfc", "TEST2222", "AES-256"]])("%s opens with a password made from a name and a date or card", (n, pw) => {
    const pdf = openPdf(file(n));
    expect(pdf.locked).toBe(true);
    expect(pdf.unlock("wrong")).toBe(false);
    expect(() => pdf.lines()).toThrow(/locked/);
    const hit = passwords(["Mr Test Person"], ["1990-01-01"], ["2222"]).find((p) => pdf.unlock(p));
    expect(hit).toBe(pw);
    expect(readSheet(pdf.lines(visible).join("\n"))).toMatchObject({ issuer: n, proved: true });
  });
  it("a broken, cut or foreign file is refused, never half read", () => {
    const b = file("icici");
    expect(() => openPdf(new TextEncoder().encode("hello"))).toThrow(/not a PDF/);
    for (const n of [200, 900, b.length - 300]) { try { const p = openPdf(b.slice(0, n)); if (p.unlock("test0101")) expect(readSheet(p.lines().join("\n"))?.proved ?? true).toBe(true); } catch (e) { expect(e).toBeInstanceOf(Error); } }
  });
  it("a table of contents that is wrong is rebuilt", () => {
    const b = file("icici"), s = Buffer.from(b).toString("latin1"), at = s.lastIndexOf("startxref");
    const broken = Uint8Array.from(`${s.slice(0, at)}startxref\n7\n%%EOF`, (c) => c.charCodeAt(0));
    const p = openPdf(broken);
    expect(p.unlock("test0101")).toBe(true);
    expect(readSheet(p.lines(visible).join("\n"))?.proved).toBe(true);
  });
});

describe("shop names", () => {
  it("tidies the bank's text", () => expect(["UPI-EXAMPLE CAFE 123456789012", "shop@upi EXAMPLE SHOP", "Third Wave Coffee", "RAZ*EXAMPLE STORE IN", "", "EMI EXAMPLE RETAILPUNE + 12"].map(shopName)).toEqual(["Example Cafe", "Example Shop", "Third Wave Coffee", "Example Store", "No description", "Example Retail"]));
  it("names Kozu's categories, or none", () => expect(["ZOMATOMumbai", "InstamartGurugram", "SGST 9% ON FEE", "INDIAN OIL 12", "5% Swiggy Cash Back", "EXAMPLE PERSON"].map(shopCategory)).toEqual(["Food", "Groceries", "Fees & tax", "Fuel", "Refund", undefined]));
  it("knows a fee from a coffee", () => { expect(isFee("IGST ON FEE")).toBe(true); expect(isFee("EXAMPLE COFFEE")).toBe(false); });
});

describe("the phone's faster password check", () => {
  const pdf = () => openPdf(new Uint8Array(readFileSync(new URL("./fixtures/pdf/hdfc.pdf", import.meta.url))));
  it("is used only when it agrees with Kozu's own", () => {
    let n = 0;
    setNativePdfHash(() => { n++; return new Uint8Array(32); });
    expect(pdf().unlock("TEST2222")).toBe(true);
    expect(n).toBe(1); // asked once, answered wrong, never asked again
    setNativePdfHash(() => { throw new Error("no"); });
    expect(pdf().unlock("TEST2222")).toBe(true);
    setNativePdfHash(null);
  });
});
