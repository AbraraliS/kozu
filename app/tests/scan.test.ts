import { describe, expect, it } from "vitest";
import { gzip } from "pako";
import { readAadhaarQr, readBill, readIdText, readPaymentCard, readPaymentScreenshot, findDates } from "../src/lib/scan";
import { readBankSms, matchAccount } from "../src/lib/sms";
import { verhoeffOk, luhnOk, daysLeft, expiryDate } from "../src/lib/cards";
import type { Account } from "../src/lib/money";

describe("checks", () => {
  it("Luhn and Verhoeff", () => {
    expect(luhnOk("4111 1111 1111 1111")).toBe(true);
    expect(luhnOk("4111 1111 1111 1112")).toBe(false);
    expect(verhoeffOk("2341 2341 2346")).toBe(true);
    expect(verhoeffOk("2341 2341 2345")).toBe(false);
  });
  it("dates", () => {
    expect(findDates("DOB: 14/03/1990 issued 12-Mar-2021, valid 4 Jan 26")).toEqual(["1990-03-14", "2021-03-12", "2026-01-04"]);
    expect(expiryDate("08/29")!.getDate()).toBe(31);
    expect(daysLeft("2026-12-13", new Date(2026, 11, 3))).toBe(10);
  });
});

describe("payment card OCR", () => {
  it("reads number, expiry, name, bank even with OCR slips", () => {
    const r = readPaymentCard("HDFC BANK\nRegalia\nPlatinum\n4111 1111 1111 111l\nVALID FROM 01/24 VALID THRU 08/29\nRAVI KUMAR S\nVISA");
    expect(r.fields).toMatchObject({ number: "4111111111111111", expiry: "08/29", holder: "RAVI KUMAR S", bank: "HDFC Bank", network: "VISA", variant: "Credit" });
  });
});

describe("ID OCR", () => {
  it("PAN", () => {
    const r = readIdText("INCOME TAX DEPARTMENT\nGOVT. OF INDIA\nPermanent Account Number Card\nABCDE1234F\nनाम / Name\nRAVI KUMAR PATEL\nपिता का नाम / Father's Name\nMAHESH PATEL\nजन्म की तारीख / Date of Birth\n14/03/1990");
    expect(r.cardType).toBe("pan");
    expect(r.fields).toMatchObject({ number: "ABCDE1234F", holder: "Ravi Kumar Patel", father: "Mahesh Patel", dob: "1990-03-14" });
  });
  it("Aadhaar front", () => {
    const r = readIdText("भारत सरकार\nGovernment of India\nRavi Kumar Patel\nजन्म तिथि/DOB: 14/03/1990\nपुरुष/ MALE\n2341 2341 2346\nमेरा आधार, मेरी पहचान");
    expect(r.cardType).toBe("aadhaar");
    expect(r.fields).toMatchObject({ number: "234123412346", holder: "Ravi Kumar Patel", dob: "1990-03-14", gender: "Male" });
  });
  it("Driving licence", () => {
    const r = readIdText("Indian Union Driving Licence\nIssued by Government of Gujarat\nGJ08 20200012345\nName: RAVI KUMAR\nDate of Birth: 14-03-1990\nIssue Date: 13-12-2020\nValidity (NT): 13-12-2040\nLMV MCWG");
    expect(r.cardType).toBe("dl");
    expect(r.fields).toMatchObject({ number: "GJ08 20200012345", holder: "Ravi Kumar", dob: "1990-03-14", issued: "2020-12-13", expiry: "2040-12-13", classes: "LMV, MCWG" });
  });
  it("Voter ID", () => {
    const r = readIdText("ELECTION COMMISSION OF INDIA\nELECTOR PHOTO IDENTITY CARD\nABC1234567\nElector's Name : Ravi Kumar\nFather's Name : Mahesh Kumar");
    expect(r.cardType).toBe("voter");
    expect(r.fields.number).toBe("ABC1234567");
  });
  it("Passport MRZ", () => {
    const r = readIdText("REPUBLIC OF INDIA\nP<INDPATEL<<RAVIKUMAR<<<<<<<<<<<<<<<<<<<<<\nZ1234567<4IND9003141M3412315<<<<<<<<<<<<<<04");
    expect(r.cardType).toBe("passport");
    expect(r.fields).toMatchObject({ number: "Z1234567", nationality: "Indian", dob: "1990-03-14", expiry: "2034-12-31", gender: "Male" });
  });
  it("Bank passbook / cheque", () => {
    const r = readIdText("STATE BANK OF INDIA\nIFSC: SBIN0001234\nA/c No: 30123456789\nName: RAVI KUMAR");
    expect(r.cardType).toBe("account");
    expect(r.fields).toMatchObject({ ifsc: "SBIN0001234", number: "30123456789" });
  });
});

describe("Aadhaar secure QR", () => {
  it("decodes a v2 big-number QR", () => {
    const fields = ["V2", "3", "234120261203120000000", "Ravi Kumar Patel", "14-03-1990", "M", "S/O Mahesh", "Anand", "Near Temple", "12", "Rampur", "388001", "Rampur", "Gujarat", "Main Road", "Vadgam", "Rampur"];
    const enc = new TextEncoder();
    const parts: number[] = [];
    for (const f of fields) parts.push(...enc.encode(f), 255);
    parts.push(1, 2, 3); // photo bytes would follow
    const z = gzip(new Uint8Array(parts));
    let n = 0n;
    for (const b of z) n = (n << 8n) | BigInt(b);
    const r = readAadhaarQr(n.toString())!;
    expect(r.fields).toMatchObject({ holder: "Ravi Kumar Patel", dob: "1990-03-14", gender: "Male", last4: "2341" });
    expect(r.fields.address).toContain("388001");
  });
  it("decodes the old XML QR", () => {
    const r = readAadhaarQr('<?xml version="1.0"?><PrintLetterBarcodeData uid="234123412346" name="Ravi Kumar" gender="M" yob="1990" vtc="Rampur" state="Gujarat" pc="388001"/>')!;
    expect(r.fields).toMatchObject({ number: "234123412346", holder: "Ravi Kumar", dob: "1990-01-01" });
  });
});

describe("bills and UPI screenshots", () => {
  it("GPay paid", () => {
    const r = readPaymentScreenshot("Paid to\nRAMESH KIRANA STORE\n₹450\nCompleted\n3 Dec 2026, 7:42 pm\nUPI transaction ID\n434512345678\nGoogle Pay")!;
    expect(r).toMatchObject({ amount: 450, direction: "out", party: "Ramesh Kirana Store", ref: "434512345678", app: "GPay", date: "2026-12-03", time: "19:42" });
  });
  it("PhonePe received", () => {
    const r = readPaymentScreenshot("PhonePe\nReceived from\nRahul Patel\n₹2,000\nUTR: 434598765432")!;
    expect(r).toMatchObject({ amount: 2000, direction: "in", party: "Rahul Patel" });
  });
  it("not a payment", () => expect(readPaymentScreenshot("Hello world 123")).toBeNull());
  it("shop bill total", () => {
    const r = readBill("D MART\nAvenue Supermarts Ltd\nDate: 03/12/2026 18:05\nRice 5kg 450.00\nOil 1L 160.00\nSub Total 610.00\nGrand Total ₹ 610.00\nGSTIN 24AAACA1234A1Z5");
    expect(r).toMatchObject({ amount: 610, date: "2026-12-03", time: "18:05", merchant: "D Mart" });
  });
});

describe("bank SMS", () => {
  const A: Account[] = [
    { id: "sbi", name: "SBI", kind: "bank", last4: "4521" },
    { id: "hdfc", name: "HDFC Credit Card", kind: "card", last4: "1111" },
    { id: "upi", name: "UPI", kind: "wallet" },
  ];
  it.each([
    [
      "Dear UPI user A/C X4521 debited by 450.0 on date 03Dec26 trf to RAMESH KIRANA Refno 434512345678. If not u? call 1800111109 -SBI",
      { amount: 450, direction: "out", last4: "4521", party: "RAMESH KIRANA", ref: "434512345678", method: "upi" },
    ],
    [
      "Rs.2499.00 spent on HDFC Bank Card x1111 at AMAZON on 2026-12-03:10:05:11. Avl Lmt: Rs.97501.00. Not you? Call 18002586161",
      { amount: 2499, direction: "out", last4: "1111", party: "AMAZON", method: "card", category: "Shopping" },
    ],
    [
      "Your A/c XX4521 is credited by Rs.52,000.00 on 01-12-26 by NEFT from ACME PVT LTD. Avl Bal Rs 60,120.50 -SBI",
      { amount: 52000, direction: "in", last4: "4521", balance: 60120.5 },
    ],
    ["Rs 2000 withdrawn at ATM from A/c XX4521. Avl bal Rs 1000", { amount: 2000, direction: "out", method: "atm" }],
  ])("%s", (body, want) => expect(readBankSms(body)).toMatchObject(want));
  it("skips OTP and offers and failures", () => {
    expect(readBankSms("123456 is your OTP for txn of Rs 500 at Amazon")).toBeNull();
    expect(readBankSms("One-time passcode for purchase of Rs 900: 123456")).toBeNull();
    expect(readBankSms("Available balance: Rs 8,000. A/c XX1234 debited by Rs 25")).toMatchObject({ amount: 25, direction: "out" });
    expect(readBankSms("Get a pre-approved loan of Rs 5,00,000 now!")).toBeNull();
    expect(readBankSms("Txn of Rs 500 on card x1111 declined")).toBeNull();
  });
  it("maps to the right page", () => {
    expect(matchAccount(readBankSms("A/c X4521 debited by Rs 10 trf to X")!, A)?.id).toBe("sbi");
    expect(matchAccount(readBankSms("Rs 10 spent on card x1111 at Y")!, A)?.id).toBe("hdfc");
  });
});
