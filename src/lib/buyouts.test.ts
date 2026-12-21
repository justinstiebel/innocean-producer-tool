import { describe, expect, it } from "vitest";
import { addMonths, buyoutStatus, daysLeft, leftText, mediaText, periodText, sortByUrgency, todayIso } from "./buyouts";

describe("buyouts", () => {
  const today = "2027-03-01";

  it("counts days left in calendar days", () => {
    expect(daysLeft("2027-03-31", today)).toBe(30);
    expect(daysLeft("2027-02-28", today)).toBe(-1);
    expect(daysLeft(null, today)).toBeNull();
  });

  it("works out the status from the dates", () => {
    expect(buyoutStatus({ starts_on: "2027-04-01", ends_on: "2028-03-31" }, today)).toBe("upcoming");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: "2027-03-01" }, today)).toBe("due");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: "2027-03-31" }, today)).toBe("due");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: "2027-04-01" }, today)).toBe("soon");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: "2027-05-30" }, today)).toBe("soon");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: "2027-12-31" }, today)).toBe("active");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: "2027-02-28" }, today)).toBe("expired");
    expect(buyoutStatus({ starts_on: "2026-03-01", ends_on: null }, today)).toBe("perpetual");
  });

  it("puts the most urgent first", () => {
    const rows = [
      { id: "expired", starts_on: "2026-01-01", ends_on: "2027-01-01" },
      { id: "active-late", starts_on: "2026-01-01", ends_on: "2028-01-01" },
      { id: "due", starts_on: "2026-01-01", ends_on: "2027-03-10" },
      { id: "active-early", starts_on: "2026-01-01", ends_on: "2027-10-01" },
      { id: "soon", starts_on: "2026-01-01", ends_on: "2027-05-01" },
      { id: "forever", starts_on: "2026-01-01", ends_on: null },
    ];
    expect(sortByUrgency(rows, today).map((r) => r.id)).toEqual(["due", "soon", "active-early", "active-late", "forever", "expired"]);
  });

  it("ends a period of months the day before the same date", () => {
    expect(addMonths("2027-03-01", 12)).toBe("2028-02-29");
    expect(addMonths("2027-03-15", 6)).toBe("2027-09-14");
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonths("2027-12-01", 1)).toBe("2027-12-31");
  });

  it("describes the time left and the period", () => {
    expect(leftText("2027-03-01", today)).toBe("Ends today");
    expect(leftText("2027-03-02", today)).toBe("Ends tomorrow");
    expect(leftText("2027-03-11", today)).toBe("10 days left");
    expect(leftText("2027-02-28", today)).toBe("Ended yesterday");
    expect(leftText("2027-02-01", today)).toBe("Ended 28 days ago");
    expect(periodText("2027-03-01", "2028-02-29")).toBe("1 Mar 2027 – 29 Feb 2028");
    expect(periodText("2027-03-01", null)).toBe("from 1 Mar 2027");
  });

  it("names the media", () => {
    expect(mediaText(["tv", "online"])).toBe("TV, Online video");
    expect(mediaText(["tv", "all"])).toBe("All media");
    expect(mediaText([])).toBe("Not set");
  });

  it("uses the Berlin date for today", () => {
    expect(todayIso(new Date("2027-03-01T23:30:00Z"))).toBe("2027-03-02");
  });
});
