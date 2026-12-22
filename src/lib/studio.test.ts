import { describe, expect, it } from "vitest";
import { cardNote, parseCard } from "./studio";

describe("studio cards", () => {
  it("accepts a well-formed date card and drops nulls", () => {
    const c = parseCard("t1", "add_date", { kind: "shoot", title: "Shoot", date: "2027-03-15", end_date: "2027-03-17", start_time: null });
    expect(c?.name).toBe("add_date");
    expect(c && "start_time" in c.input ? c.input.start_time : undefined).toBeUndefined();
    expect(cardNote(c!, "done")).toBe('[Producer confirmed: date "Shoot" on 2027-03-15 to 2027-03-17]');
  });

  it("rejects unknown tools and bad input", () => {
    expect(parseCard("t2", "delete_job", {})).toBeNull();
    expect(parseCard("t3", "add_date", { kind: "party", title: "x", date: "2027-03-15" })).toBeNull();
    expect(parseCard("t4", "add_cost_line", { label: "Fee", kind: "fee", quantity: 1, unit: "percent", rate: 10 })).toBeNull();
  });

  it("keeps suggested replies out of the conversation record", () => {
    const c = parseCard("t5", "suggest_replies", { options: ["Plan the shoot"] });
    expect(cardNote(c!, "proposed")).toBe("");
  });
});
