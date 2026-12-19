import { describe, it, expect, vi, beforeEach } from "vitest";

const inserts = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/lib/server/service-client", () => ({
  getServiceClient: () => ({
    from: () => ({
      insert: async () => {
        inserts.count += 1;
        return { error: null };
      },
      delete: () => ({ lt: async () => ({ error: null }) }),
    }),
  }),
}));

describe("recordError", () => {
  beforeEach(() => {
    vi.resetModules();
    inserts.count = 0;
  });

  it("a flood of errors writes at most 30 reports a minute, then resumes the next minute", async () => {
    vi.useFakeTimers();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { recordError } = await import("./logs");
      for (let i = 0; i < 500; i++) await recordError({ source: "server", error: new Error("boom") });
      expect(inserts.count).toBe(30);

      vi.advanceTimersByTime(61_000);
      await recordError({ source: "server", error: new Error("later") });
      expect(inserts.count).toBe(31);
    } finally {
      quiet.mockRestore();
      vi.useRealTimers();
    }
  });
});
