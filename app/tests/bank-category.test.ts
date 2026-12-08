import { expect, it } from "vitest";
import { typeOf } from "../src/lib/cards";

it("keeps the selected bank category separate from the vault record type", () => {
  const bank = typeOf("account");
  const field = bank.fields.find((f) => f.options?.includes("Savings"))!;
  for (const category of ["Savings", "Current"]) {
    const saved = { [field.key]: category, type: "card" };
    expect(bank.face(saved).tag).toBe(category);
  }
  expect(bank.face({ type: "card" }).tag).toBeUndefined();
});
