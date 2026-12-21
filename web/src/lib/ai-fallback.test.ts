import { describe, expect, it } from "vitest";
import { askFirstAvailableModel } from "@/lib/ai-fallback";

const rateLimited = Object.assign(new Error("429 Rate limit reached"), { status: 429 });

describe("askFirstAvailableModel", () => {
  it("uses the first model when it answers", async () => {
    const asked: string[] = [];
    const answer = await askFirstAvailableModel(["big", "small"], async (model) => { asked.push(model); return `from ${model}`; });
    expect(answer).toBe("from big");
    expect(asked).toEqual(["big"]);
  });

  it("moves to the next model when one has used up its per-minute allowance (P12-02)", async () => {
    const asked: string[] = [];
    const answer = await askFirstAvailableModel(["big", "small"], async (model) => {
      asked.push(model);
      if (model === "big") throw rateLimited;
      return `from ${model}`;
    });
    expect(answer).toBe("from small");
    expect(asked).toEqual(["big", "small"]);
  });

  it("doesn't retry on other errors, so a broken request isn't sent twice", async () => {
    const asked: string[] = [];
    await expect(askFirstAvailableModel(["big", "small"], async (model) => {
      asked.push(model);
      throw Object.assign(new Error("400 bad request"), { status: 400 });
    })).rejects.toThrow("400 bad request");
    expect(asked).toEqual(["big"]);
  });

  it("fails with the last rate-limit error when every model is busy", async () => {
    await expect(askFirstAvailableModel(["big", "small"], async () => { throw rateLimited; })).rejects.toBe(rateLimited);
  });
});
