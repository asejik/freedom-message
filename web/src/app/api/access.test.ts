import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRANSCRIPTS_COOKIE_NAME, createTranscriptsSessionToken } from "@/lib/server/transcripts-auth";

// Access tests for every admin and transcripts API route (P15-15).
//
// Each handler is called the way Next.js calls it, with the outside services replaced:
// Supabase sign-in returns whichever user a test picks, and any database, storage, Groq
// or network call is recorded and fails. So a route that reads or writes anything before
// checking access fails here even if it refuses the request afterwards.
//
// The last group lists the route files on disk: a new admin or transcripts route fails
// CI until it is added to the tables below, so it can't ship without these checks.

const harness = vi.hoisted(() => {
  const touched: string[] = [];
  const refuse = (what: string) => () => {
    touched.push(what);
    throw new Error(`${what} was used before the access check`);
  };
  const dataClient = (name: string) => ({
    from: refuse(`${name}: database`),
    rpc: refuse(`${name}: database function`),
    storage: { from: refuse(`${name}: storage`) },
  });
  return { touched, refuse, dataClient, user: null as User | null };
});

// The cookie-aware client: sign-in returns harness.user; data access is refused
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    ...harness.dataClient("signed-in client"),
    auth: {
      getUser: async () =>
        harness.user
          ? { data: { user: harness.user }, error: null }
          : { data: { user: null }, error: new Error("Auth session missing!") },
    },
  }),
}));
vi.mock("@/lib/server/service-client", () => ({
  getServiceClient: () => {
    harness.touched.push("service-role client");
    return harness.dataClient("service-role client");
  },
}));
// Covers the anon client in lib/supabase.ts and the service-role clients some routes build
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => harness.dataClient("supabase-js client"),
}));
vi.mock("groq-sdk", () => ({
  default: class {
    chat = { completions: { create: harness.refuse("Groq") } };
  },
}));

import * as adminBackup from "./admin/backup/route";
import * as adminEnrich from "./admin/enrich/route";
import * as adminLogs from "./admin/logs/route";
import * as adminOverview from "./admin/overview/route";
import * as adminPreachers from "./admin/preachers/route";
import * as adminSeries from "./admin/series/route";
import * as adminSeriesMerge from "./admin/series/merge/route";
import * as adminSermons from "./admin/sermons/route";
import * as adminUploadArtwork from "./admin/upload-artwork/route";
import * as transcriptsList from "./transcripts/route";
import * as transcriptById from "./transcripts/[id]/route";
import * as transcriptsAuth from "./transcripts/auth/route";

type Handler = (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>;
type RouteModule = Record<string, unknown>;

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

// Keyed by the route's path under src/app/api/
const ADMIN_ROUTES: Record<string, RouteModule> = {
  "admin/backup": adminBackup,
  "admin/enrich": adminEnrich,
  "admin/logs": adminLogs,
  "admin/overview": adminOverview,
  "admin/preachers": adminPreachers,
  "admin/series": adminSeries,
  "admin/series/merge": adminSeriesMerge,
  "admin/sermons": adminSermons,
  "admin/upload-artwork": adminUploadArtwork,
};
const TRANSCRIPT_DATA_ROUTES: Record<string, RouteModule> = {
  transcripts: transcriptsList,
  "transcripts/[id]": transcriptById,
};
const TRANSCRIPT_LOGIN_ROUTE = "transcripts/auth";

// Admin handlers that are open on purpose: they list preachers and series, which the
// public site already shows to everyone. Any other admin handler must refuse outsiders.
const OPEN_ADMIN_HANDLERS = ["GET admin/preachers", "GET admin/series"];

const TEST_PASSCODE = "unit-test-passcode-123";
const SOME_ID = "00000000-0000-4000-8000-000000000000";

function handlersOf(routes: Record<string, RouteModule>) {
  return Object.entries(routes).flatMap(([route, mod]) =>
    HTTP_METHODS.filter((method) => typeof mod[method] === "function").map((method) => ({
      label: `${method} /api/${route}`,
      key: `${method} ${route}`,
      route,
      method,
      handler: mod[method] as Handler,
    }))
  );
}

function call(
  { route, method, handler }: { route: string; method: string; handler: Handler },
  options: { cookie?: string; body?: unknown } = {}
): Promise<Response> {
  const headers = new Headers({ "x-forwarded-for": "203.0.113.7" });
  if (options.cookie) headers.set("cookie", options.cookie);
  let body: string | undefined;
  if (method !== "GET") {
    headers.set("content-type", "application/json");
    body = JSON.stringify(options.body ?? {});
  }
  const request = new Request(`http://localhost/api/${route}?id=${SOME_ID}`, { method, headers, body });
  return handler(request, { params: Promise.resolve({ id: SOME_ID }) });
}

// Someone signed in to the CES app, which shares this Supabase project and allows sign-up
const CES_MEMBER: User = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  email: "member@example.test",
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
// user_metadata is editable by the user themself, so it must never grant admin
const SELF_PROMOTED_MEMBER: User = {
  ...CES_MEMBER,
  id: "22222222-2222-4222-8222-222222222222",
  user_metadata: { messages_admin: true },
};
const NON_ADMINS = [
  { who: "a CES app member", user: CES_MEMBER },
  { who: "a member who set messages_admin in their own user_metadata", user: SELF_PROMOTED_MEMBER },
];

const protectedAdminHandlers = handlersOf(ADMIN_ROUTES).filter((h) => !OPEN_ADMIN_HANDLERS.includes(h.key));
const transcriptDataHandlers = handlersOf(TRANSCRIPT_DATA_ROUTES);
const transcriptLogin = Object.fromEntries(
  handlersOf({ [TRANSCRIPT_LOGIN_ROUTE]: transcriptsAuth }).map((h) => [h.method, h])
);

beforeEach(() => {
  harness.touched.length = 0;
  harness.user = null;
  vi.stubEnv("TRANSCRIPTS_ACCESS_PASSCODE", TEST_PASSCODE);
  vi.stubGlobal("fetch", async () => harness.refuse("network request")());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("admin API routes refuse anyone who isn't a Messages admin", () => {
  it.each(protectedAdminHandlers)("$label: signed-out visitor gets 401 and nothing is touched", async (h) => {
    const response = await call(h);
    expect(response.status).toBe(401);
    expect(harness.touched).toEqual([]);
  });

  for (const { who, user } of NON_ADMINS) {
    it.each(protectedAdminHandlers)(`$label: ${who} gets 403 and nothing is touched`, async (h) => {
      harness.user = user;
      const response = await call(h);
      expect(response.status).toBe(403);
      expect(harness.touched).toEqual([]);
    });
  }
});

describe("transcripts API refuses anyone without a valid passcode cookie", () => {
  it.each(transcriptDataHandlers)("$label: no cookie gets 401 and nothing is touched", async (h) => {
    const response = await call(h);
    expect(response.status).toBe(401);
    expect(harness.touched).toEqual([]);
  });

  it.each(transcriptDataHandlers)("$label: a forged cookie gets 401 and nothing is touched", async (h) => {
    const response = await call(h, { cookie: `${TRANSCRIPTS_COOKIE_NAME}=forged-token` });
    expect(response.status).toBe(401);
    expect(harness.touched).toEqual([]);
  });

  it.each(transcriptDataHandlers)("$label: a malformed cookie gets 401, not a crash", async (h) => {
    const response = await call(h, { cookie: `${TRANSCRIPTS_COOKIE_NAME}=%E0` });
    expect(response.status).toBe(401);
    expect(harness.touched).toEqual([]);
  });

  for (const { who, user } of NON_ADMINS) {
    it.each(transcriptDataHandlers)(`$label: ${who} without the cookie gets 401`, async (h) => {
      harness.user = user;
      const response = await call(h);
      expect(response.status).toBe(401);
      expect(harness.touched).toEqual([]);
    });
  }

  // Control: proves the cookie is really read here, so the 401s above aren't an accident
  it.each(transcriptDataHandlers)("$label: a valid cookie gets past the check", async (h) => {
    const response = await call(h, {
      cookie: `${TRANSCRIPTS_COOKIE_NAME}=${createTranscriptsSessionToken(TEST_PASSCODE)}`,
    });
    expect(response.status).not.toBe(401);
    expect(harness.touched.length).toBeGreaterThan(0);
  });

  it("GET /api/transcripts/auth reports signed out without the cookie, even for a signed-in member", async () => {
    for (const user of [null, CES_MEMBER, SELF_PROMOTED_MEMBER]) {
      harness.user = user;
      const response = await call(transcriptLogin.GET);
      expect(await response.json()).toEqual({ authenticated: false });
    }
  });

  it("GET /api/transcripts/auth treats a malformed cookie as signed out, not a crash", async () => {
    const response = await call(transcriptLogin.GET, { cookie: `${TRANSCRIPTS_COOKIE_NAME}=%E0` });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ authenticated: false });
  });

  it("POST /api/transcripts/auth with a wrong passcode gets 401 and no cookie", async () => {
    const response = await call(transcriptLogin.POST, { body: { passcode: "not-the-passcode" } });
    expect(response.status).toBe(401);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("every admin and transcripts route is covered by these tests", () => {
  const apiDir = fileURLToPath(new URL(".", import.meta.url));
  const routesOnDisk = (folder: string) =>
    readdirSync(`${apiDir}/${folder}`, { recursive: true })
      .map((file) => `${folder}/${String(file).replaceAll("\\", "/")}`)
      .filter((file) => file.endsWith("/route.ts"))
      .map((file) => file.slice(0, -"/route.ts".length))
      .sort();

  it("lists every route file under api/admin", () => {
    expect(Object.keys(ADMIN_ROUTES).sort()).toEqual(routesOnDisk("admin"));
  });

  it("lists every route file under api/transcripts", () => {
    expect([...Object.keys(TRANSCRIPT_DATA_ROUTES), TRANSCRIPT_LOGIN_ROUTE].sort()).toEqual(
      routesOnDisk("transcripts")
    );
  });

  it("the open admin handlers still exist and are only GETs", () => {
    const keys = handlersOf(ADMIN_ROUTES).map((h) => h.key);
    for (const open of OPEN_ADMIN_HANDLERS) {
      expect(keys).toContain(open);
      expect(open.startsWith("GET ")).toBe(true);
    }
  });

  it("the transcripts login route has only GET and POST", () => {
    expect(Object.keys(transcriptLogin).sort()).toEqual(["GET", "POST"]);
  });
});
