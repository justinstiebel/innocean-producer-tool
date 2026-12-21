import { describe, expect, it } from "vitest";
import { briefBlocks } from "./briefs";

describe("brief text", () => {
  it("reads headings, lists and paragraphs", () => {
    expect(briefBlocks("# Idea\nHero film at dawn.\nOn a coastal road.\n\n- 60s hero\n* 15s cut\n2) 6s bumper\n## Timing\nShoot in May")).toEqual([
      { type: "heading", text: "Idea" },
      { type: "para", text: "Hero film at dawn. On a coastal road." },
      { type: "item", text: "60s hero" },
      { type: "item", text: "15s cut" },
      { type: "item", text: "6s bumper" },
      { type: "heading", text: "Timing" },
      { type: "para", text: "Shoot in May" },
    ]);
  });

  it("keeps plain text as paragraphs", () => {
    expect(briefBlocks("One.\n\nTwo.")).toEqual([
      { type: "para", text: "One." },
      { type: "para", text: "Two." },
    ]);
  });
});
