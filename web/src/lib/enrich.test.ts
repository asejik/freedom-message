import { describe, expect, it } from "vitest";
import { MAX_TRANSCRIPT_CHARS, parseEnrichment, transcriptForEnrichment } from "@/lib/enrich";

describe("transcriptForEnrichment", () => {
  it("sends a short transcript whole", () => {
    const sermon = `opening ${"word ".repeat(2000)} the closing point`;
    expect(transcriptForEnrichment(sermon)).toBe(sermon.trim());
  });

  it("samples a long sermon from beginning to end, within the size cap (P10-05)", () => {
    const sermon = `START ${"x".repeat(30000)} MIDDLE ${"y".repeat(30000)} END`;
    const sent = transcriptForEnrichment(sermon)!;
    expect(sent.length).toBeLessThanOrEqual(MAX_TRANSCRIPT_CHARS + 200);
    expect(sent.startsWith("START")).toBe(true);
    expect(sent.endsWith("END")).toBe(true);
    expect(sent).toContain("y"); // the second half is represented, not only the opening
    expect(sent).toContain("[…]");
  });

  it("gives nothing for a missing or blank transcript, so nothing is made up from a title", () => {
    expect(transcriptForEnrichment(undefined)).toBeNull();
    expect(transcriptForEnrichment("   ")).toBeNull();
    expect(transcriptForEnrichment(42)).toBeNull();
  });
});

describe("parseEnrichment", () => {
  it("keeps well-formed fields", () => {
    expect(parseEnrichment({
      title: " Walking in Faith ",
      preacher: "Apostle Muyiwa Areo",
      date_preached: "2019-12-25",
      summary: "A message on trusting God.",
      tags: ["Faith", "Trust"],
      key_verses: ["Hebrews 11:1"],
      prayer_focus: "• For faith",
    })).toEqual({
      title: "Walking in Faith",
      preacher: "Apostle Muyiwa Areo",
      date_preached: "2019-12-25",
      summary: "A message on trusting God.",
      tags: ["Faith", "Trust"],
      key_verses: ["Hebrews 11:1"],
      prayer_focus: "• For faith",
    });
  });

  it("drops fields of the wrong shape instead of showing [object Object]", () => {
    expect(parseEnrichment({
      title: { text: "x" },
      summary: ["not", "a", "string"],
      tags: ["Faith", { name: "Grace" }, 3, "  "],
      key_verses: "Hebrews 11:1",
      date_preached: "Christmas 2019",
      prayer_focus: 7,
    })).toEqual({
      title: null, preacher: null, date_preached: null, summary: null,
      tags: ["Faith"], key_verses: [], prayer_focus: null,
    });
  });

  it("turns a list of prayer points into bullets and caps list lengths", () => {
    const parsed = parseEnrichment({
      prayer_focus: ["For faith", "For grace", 5],
      tags: Array.from({ length: 20 }, (_, i) => `Tag ${i}`),
    });
    expect(parsed.prayer_focus).toBe("• For faith\n• For grace");
    expect(parsed.tags).toHaveLength(8);
  });

  it("handles a reply that isn't an object at all", () => {
    expect(parseEnrichment(null).summary).toBeNull();
    expect(parseEnrichment("text").tags).toEqual([]);
  });
});
