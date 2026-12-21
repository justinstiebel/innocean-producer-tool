import { describe, expect, it } from "vitest";
import { compareTimings, similarity } from "./timing-compare";

const d = (id: string, kind: string, title: string, date: string, source: string | null = null) => ({ id, kind, title, starts_at: `${date}T09:00:00Z`, ends_at: null, source });

describe("timing compare", () => {
  it("scores names by shared words", () => {
    expect(similarity("Pre-production meeting", "PPM / pre production meeting")).toBeGreaterThanOrEqual(0.5);
    expect(similarity("Shoot", "Offline edit")).toBe(0);
  });

  it("matches a vendor's milestone to the original and counts the shift", () => {
    const { vendors, rows } = compareTimings([
      d("a1", "meeting", "Pre-production meeting", "2027-03-01"),
      d("a2", "shoot", "Shoot days", "2027-03-10"),
      d("v1", "meeting", "PPM pre-production meeting", "2027-03-03", "North Films"),
      d("v2", "shoot", "Principal photography", "2027-03-12", "North Films"),
      d("v3", "review", "Offline presentation", "2027-03-20", "North Films"),
    ]);
    expect(vendors).toEqual(["North Films"]);
    expect(rows[0].vendors["North Films"]?.shift).toBe(2);
    expect(rows[1].vendors["North Films"]?.date.id).toBe("v2");
    expect(rows[2].agency).toBeNull();
    expect(rows[2].label).toBe("Offline presentation");
  });

  it("leaves a gap where the vendor has no matching date", () => {
    const { rows } = compareTimings([d("a1", "delivery", "Final delivery", "2027-04-01"), d("v1", "meeting", "Kick-off", "2027-02-01", "South")]);
    expect(rows.find((r) => r.agency?.id === "a1")?.vendors.South).toBeNull();
  });
});
