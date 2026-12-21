import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { guardedFetch } from "./live-write-guard";

const DB = "https://example-project.supabase.co";

describe("live-write guard (local development must not change the live database)", () => {
  let sent: { method: string; url: string }[];

  beforeEach(() => {
    sent = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({ method: init?.method ?? "GET", url: String(input) });
        return new Response("[]", { status: 200 });
      })
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("ALLOW_LIVE_WRITES", "");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const writes: [string, string][] = [
    ["POST", `${DB}/rest/v1/sermons`],
    ["PATCH", `${DB}/rest/v1/sermons?id=eq.1`],
    ["DELETE", `${DB}/rest/v1/preachers?id=eq.1`],
    ["PUT", `${DB}/rest/v1/series?id=eq.1`],
    ["POST", `${DB}/rest/v1/rpc/increment_sermon_counter`],
    ["POST", `${DB}/storage/v1/object/artwork/a.webp`],
    ["DELETE", `${DB}/storage/v1/object/artwork`],
  ];

  it.each(writes)("in development, %s %s is refused and never sent", async (method, url) => {
    const response = await guardedFetch(url, { method });
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("ALLOW_LIVE_WRITES");
    expect(sent).toEqual([]);
  });

  const allowed: [string, string][] = [
    ["GET", `${DB}/rest/v1/sermons?select=id`],
    ["HEAD", `${DB}/rest/v1/sermons?select=id`],
    ["POST", `${DB}/rest/v1/rpc/search_sermons_ranked`],
    ["POST", `${DB}/auth/v1/token?grant_type=password`],
    ["POST", `${DB}/auth/v1/logout`],
    ["GET", `${DB}/storage/v1/object/public/artwork/a.webp`],
  ];

  it.each(allowed)("in development, %s %s still goes through", async (method, url) => {
    const response = await guardedFetch(url, { method });
    expect(response.status).toBe(200);
    expect(sent).toEqual([{ method, url }]);
  });

  it("a request with no method is a read and goes through", async () => {
    await guardedFetch(`${DB}/rest/v1/sermons?select=id`);
    expect(sent).toHaveLength(1);
  });

  it("a Request object's own method is respected", async () => {
    const response = await guardedFetch(new Request(`${DB}/rest/v1/sermons`, { method: "POST" }));
    expect(response.status).toBe(403);
    expect(sent).toEqual([]);
  });

  it("ALLOW_LIVE_WRITES=1 lets writes through in development", async () => {
    vi.stubEnv("ALLOW_LIVE_WRITES", "1");
    const response = await guardedFetch(`${DB}/rest/v1/sermons`, { method: "POST" });
    expect(response.status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("a production build (the live site, CI) is never blocked", async () => {
    vi.stubEnv("NODE_ENV", "production");
    for (const [method, url] of writes) await guardedFetch(url, { method });
    expect(sent).toHaveLength(writes.length);
  });
});
