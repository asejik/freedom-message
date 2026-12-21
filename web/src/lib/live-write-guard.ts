/**
 * Local development talks to the live database (shared with CES), so a slip while developing
 * would change the real site. Every Supabase client in the app sends its requests through
 * `guardedFetch`, which in development refuses anything that changes data: table writes,
 * storage uploads and deletes, and database functions other than search.
 *
 * Reads, search and signing in still work. To write on purpose for one session, start the
 * dev server with ALLOW_LIVE_WRITES=1. Production builds (the live site, CI) are never blocked.
 */

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Database functions that only read, so they stay usable in development
const READ_ONLY_RPCS = new Set(["/rest/v1/rpc/search_sermons_ranked"]);

function writesAllowed(): boolean {
  return process.env.NODE_ENV === "production" || process.env.ALLOW_LIVE_WRITES === "1";
}

function isDataWrite(method: string, url: string): boolean {
  if (READ_METHODS.has(method.toUpperCase())) return false;
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return false; // Not an absolute URL, so not a request to Supabase
  }
  if (READ_ONLY_RPCS.has(path)) return false;
  return path.startsWith("/rest/v1/") || path.startsWith("/storage/v1/");
}

export const guardedFetch: typeof fetch = (input, init) => {
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const url = input instanceof Request ? input.url : String(input);

  if (!writesAllowed() && isDataWrite(method, url)) {
    const message =
      "Live writes are off in local development. Restart the dev server with ALLOW_LIVE_WRITES=1 to write to the live database.";
    console.warn(`[live-write guard] refused ${method} ${new URL(url).pathname}. ${message}`);
    return Promise.resolve(
      new Response(JSON.stringify({ message, code: "LIVE_WRITES_OFF" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      })
    );
  }

  return fetch(input, init);
};
