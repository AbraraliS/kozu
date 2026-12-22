import { expect, it } from "vitest";
import { suggestLinks } from "../src/lib/notelinks";
const n = (id: string, title: string, text: string, x = {}) => ({ id, title, blocks: [{ k: "t", text }] as any, ...x });
const all = [
  n("a", "Goa trip", "hotel beach scooter"), n("b", "Packing list", "beach towel sunscreen scooter licence"), n("c", "Tax", "form sixteen deductions"),
  n("d", "Secret", "beach hotel scooter", { locked: true }), n("e", "Old", "beach hotel scooter", { archived: true }), n("f", "दवाई", "सुबह शाम गोली"),
];
it("offers notes named in the text or sharing rare words, never locked, archived or already linked ones", () => {
  const me = n("z", "Holiday", "Book the Goa trip, rent a scooter near the beach. See [[Tax]]");
  expect(suggestLinks(me, all)).toEqual(["Goa trip", "Packing list"]);
  expect(suggestLinks(n("y", "", "दवाई लेनी है"), all)).toEqual(["दवाई"]);
  expect(suggestLinks(n("x", "", ""), all)).toEqual([]);
});
