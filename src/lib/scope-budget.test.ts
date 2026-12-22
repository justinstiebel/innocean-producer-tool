import { describe, expect, it } from "vitest";
import { germanNumber, readScopeBudget, type PdfWord } from "./scope-budget";

// An invented two-page budget. x and right edges follow the real layout.
const at = (x: number, y: number, t: string): PdfWord => ({ t, x, y, w: t.length * 3 });
const end = (right: number, y: number, t: string): PdfWord => ({ t, x: right - t.length * 3, y, w: t.length * 3 });

const summary = (over: { director?: string; total?: string } = {}) => [
  at(266, 830, "© SCoPE KVA"),
  at(69, 726, "Test Films GmbH"), at(213, 726, "Invented job"), at(492, 726, "01.12.26"),
  at(213, 700, "This offer is valid until 2.1.2027"),
  at(74, 680, "1. PRE-PRODUCTION"), at(201, 680, "a) Recce"), end(395, 680, "1.000"), end(478, 680, "1.000"),
  at(74, 660, "3. SALARIES"), at(201, 660, "a) Director"), end(395, 660, over.director ?? "40.000"),
  at(201, 650, "b) Production"), end(395, 650, "18.850"), end(478, 650, "58.850"),
  at(74, 640, "10. INSURANCE"), end(395, 640, "2.001"), end(478, 640, "2.001"),
  at(74, 630, "14. BTS-CREW"), at(201, 630, "a) Crew"), end(395, 630, "300"), end(478, 630, "300"),
  at(74, 610, "SUBTOTAL"), end(395, 610, "62.151"),
  at(74, 600, "DISCOUNT"), end(395, 600, "151"),
  at(74, 590, "PRODUCTIONCOSTS EXCLUSIVE OF VAT"), end(395, 590, over.total ?? "62.000"),
];
const head = (y: number, crew = false) => [
  at(75, y, "BLOCK"), at(198, y, "M/Q"), ...(crew ? [at(216, y, "P")] : []), at(227, y, "T/D"), ...(crew ? [at(243, y, "W")] : []),
  at(267, y, "€"), at(292, y, "OT €"), at(317, y, "TOTAL €"), at(500, y, "∑ €"),
];
const lines = [
  ...head(800),
  at(86, 790, "1.102 Location Scout"), end(204, 790, "1"), end(233, 790, "2"), end(282, 790, "500"), end(342, 790, "1.000"), end(518, 790, "1.000"),
  at(86, 780, "1.103 Not used"),
  at(75, 770, "SUBTOTAL RECCE"), end(518, 770, "1.000,00"),
  ...head(700, true),
  at(86, 690, "3.101 Director"), end(204, 690, "1"), end(235, 690, "4,0"), end(282, 690, "10.000"), end(342, 690, "40.000"), end(518, 690, "40.000"),
  at(86, 680, "3.202 Producer"), end(204, 680, "1"), end(222, 680, "20,0"), end(233, 680, "4"), end(249, 680, "1,0"), end(282, 680, "754"), end(342, 680, "18.850"), end(518, 680, "18.850"),
  // A percentage line whose only other figure is its base, not a cost.
  at(86, 670, "3.226 Agency commission"), end(223, 670, "20,00"), at(225, 670, "%"), end(312, 670, "9.999"),
  ...head(600),
  at(86, 590, "10.101 Insurance"), end(342, 590, "2.001"), end(518, 590, "2.001"),
  ...head(500),
  at(86, 490, "14.101 Stills crew"), end(204, 490, "1"), end(233, 490, "1"), end(282, 490, "300"), end(342, 490, "300"), end(518, 490, "300"),
];
const section = (b: ReturnType<typeof readScopeBudget>, c: string) => b!.sections.find((s) => s.category === c)!;

describe("reading a SCoPE budget", () => {
  it("reads German figures", () => {
    expect(["2.436", "4,0", "2.436,50", "812", "x", "%", "1.2.3"].map(germanNumber)).toEqual([2436, 4, 2436.5, 812, null, null, null]);
  });

  it("puts every line on its row, with how many and at what rate", () => {
    const b = readScopeBudget([summary(), lines])!;
    expect(b).toMatchObject({ total: 62000, discount: 151, validUntil: "2027-01-02", company: "Test Films GmbH", unread: [], lineCount: 5 });
    expect(section(b, "pre_production").detail).toEqual([{ label: "Location Scout", qty: 2, rate: 500, code: "1.102", sub: "a" }]);
    expect(section(b, "crew").detail).toEqual([
      { label: "Director", qty: 4, rate: 10000, code: "3.101", sub: "a" },
      { label: "Producer", qty: 25, rate: 754, code: "3.202", sub: "b" },
    ]);
    // Making of has no row of its own on the sheet.
    expect(section(b, "other").detail[0].label).toBe("BTS: Stills crew");
    expect(b.sections.reduce((a, s) => a + s.amount, 0) - b.discount).toBe(b.total);
  });

  it("keeps the vendor's sum when a row's lines don't add up to it", () => {
    const b = readScopeBudget([summary({ director: "45.000", total: "67.000" }), lines])!;
    expect(b.unread).toEqual(["3a"]);
    expect(section(b, "crew").detail[0]).toEqual({ label: "Not itemised", qty: 1, rate: 45000, sub: "a" });
    expect(section(b, "crew").amount).toBe(63850);
  });

  it("says so when a PDF is not a SCoPE budget", () => {
    expect(readScopeBudget([[at(50, 800, "Dear producer,"), at(50, 780, "please find our offer")]])).toBeNull();
  });
});
