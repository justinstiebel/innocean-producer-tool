import { describe, expect, it } from "vitest";
import { productionBriefTemplate } from "./brief-template";
import { briefBlocks } from "./briefs";

describe("production brief template", () => {
  it("fills the job's header and keeps INNOCEAN's two parts and numbered notes", () => {
    const t = productionBriefTemplate({ job_number: "KSKBPE26-501", client: "Client", brand: null, campaign: "Launch", title: "Launch film" }, [{ name: "Pia", role: "Producer" }]);
    expect(t).toContain("- Job number: KSKBPE26-501");
    expect(t).toContain("- Producer: Pia");
    expect(t).toContain("# Part 1: the idea (written by the creatives)");
    expect(t).toContain("# 11. Usage rights");
    expect(t).toContain("# 25. General rules");
    expect(t.length).toBeLessThan(60000);
    expect(briefBlocks(t).filter((b) => b.type === "heading").length).toBeGreaterThan(30);
  });
});
