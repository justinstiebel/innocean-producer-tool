import { describe, expect, it } from "vitest";
import { mergeLeads } from "./vendors";

describe("creative leads", () => {
  it("updates a lead named again instead of adding them twice", () => {
    const now = mergeLeads([{ name: "Ida Nord", role: "Director", status: "proposed" }], [{ name: "ida nord", role: "Director", status: "accepted" }, { name: "Ines Licht", role: "Photographer", status: "proposed" }]);
    expect(now).toHaveLength(2);
    expect(now[0].status).toBe("accepted");
    expect(now[1].name).toBe("Ines Licht");
  });
});
