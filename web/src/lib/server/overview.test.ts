import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import {
  calculateChannelMetrics,
  calculateHealthStats,
  extractTopSermons,
  fetchOverviewStats,
  type SermonLeaderboardRow,
  type HealthCheckRow,
} from "./overview";

describe("calculateChannelMetrics", () => {
  it("calculates weekly and lifetime counts correctly", () => {
    const lifetime = { plays: 150, downloads: 80, views: 300 };
    const weeklyCounts = [
      { event_type: "play", count: 12 },
      { event_type: "download", count: 5 },
      { event_type: "view", count: 40 },
    ];

    const result = calculateChannelMetrics(lifetime, weeklyCounts);

    expect(result.plays.weekly).toBe(12);
    expect(result.plays.lifetime).toBe(150);
    expect(result.downloads.weekly).toBe(5);
    expect(result.downloads.lifetime).toBe(80);
    expect(result.views.weekly).toBe(40);
    expect(result.views.lifetime).toBe(300);
    expect(result.totalEngagement.weekly).toBe(57);
    expect(result.totalEngagement.lifetime).toBe(530);
  });

  it("ensures lifetime counts are never lower than weekly counts", () => {
    const lifetime = { plays: 5, downloads: 0, views: 10 };
    const weeklyCounts = [
      { event_type: "play", count: 20 },
      { event_type: "download", count: 15 },
      { event_type: "view", count: 50 },
    ];

    const result = calculateChannelMetrics(lifetime, weeklyCounts);

    expect(result.plays.weekly).toBe(20);
    expect(result.plays.lifetime).toBe(20);
    expect(result.downloads.weekly).toBe(15);
    expect(result.downloads.lifetime).toBe(15);
    expect(result.views.weekly).toBe(50);
    expect(result.views.lifetime).toBe(50);
  });
});

describe("calculateHealthStats", () => {
  it("computes coverage percentages properly", () => {
    const mockSermons: HealthCheckRow[] = [
      {
        ai_summary: "Great message",
        key_verses: ["John 3:16"],
        ai_tags: ["Faith"],
        artwork_url: "https://example.com/art1.jpg",
      },
      {
        ai_summary: "Another sermon",
        key_verses: null,
        ai_tags: ["Grace"],
        artwork_url: "ERROR", // should not count as valid artwork
      },
      {
        ai_summary: "",
        key_verses: [],
        ai_tags: [],
        artwork_url: null,
      },
      {
        ai_summary: "Third message",
        key_verses: ["Psalm 23"],
        ai_tags: null,
        artwork_url: "https://example.com/art2.jpg",
      },
    ];

    const health = calculateHealthStats(mockSermons);

    expect(health.totalSermons).toBe(4);
    expect(health.withAiSummary).toBe(3);
    expect(health.aiSummaryPercent).toBe(75);
    expect(health.withKeyVerses).toBe(2);
    expect(health.keyVersesPercent).toBe(50);
    expect(health.withAiTags).toBe(2);
    expect(health.aiTagsPercent).toBe(50);
    expect(health.withArtwork).toBe(2);
    expect(health.artworkPercent).toBe(50);
  });

  it("handles empty catalog without division by zero", () => {
    const health = calculateHealthStats([]);
    expect(health.totalSermons).toBe(0);
    expect(health.aiSummaryPercent).toBe(0);
  });
});

describe("extractTopSermons", () => {
  it("sorts by requested metric and limits to 3", () => {
    const rows: SermonLeaderboardRow[] = [
      { id: "1", title: "Sermon A", date_preached: "2026-01-01", play_count: 10, download_count: 2 },
      { id: "2", title: "Sermon B", date_preached: "2026-01-02", play_count: 50, download_count: 1 },
      { id: "3", title: "Sermon C", date_preached: "2026-01-03", play_count: 30, download_count: 15 },
      { id: "4", title: "Sermon D", date_preached: "2026-01-04", play_count: 5, download_count: 8 },
    ];

    const topPlays = extractTopSermons(rows, "play_count", 3);
    expect(topPlays.map((s) => s.id)).toEqual(["2", "3", "1"]);
    expect(topPlays[0].count).toBe(50);

    const topDownloads = extractTopSermons(rows, "download_count", 3);
    expect(topDownloads.map((s) => s.id)).toEqual(["3", "4", "1"]);
    expect(topDownloads[0].count).toBe(15);
  });
});

// ── fetchOverviewStats against a fake database ───────────────────────────────

type Row = Record<string, unknown>;

/**
 * A stand-in for the Supabase client that behaves like the real API on the points the
 * overview depends on: one request returns at most 1,000 rows (`range` picks the page),
 * and `count: "exact"` reports the full number of matching rows.
 */
function fakeDatabase(tables: Record<string, Row[]>, failingTables: string[] = [], selected: Record<string, string[]> = {}) {
  const MAX_ROWS = 1000;
  return {
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let head = false;
      let wantCount = false;
      let start = 0;
      let end = Infinity;
      const query = {
        select(columns: string, options?: { count?: string; head?: boolean }) {
          (selected[table] ??= []).push(columns);
          head = options?.head === true;
          wantCount = options?.count === "exact";
          return query;
        },
        order() {
          return query;
        },
        range(from: number, to: number) {
          start = from;
          end = to;
          return query;
        },
        eq(column: string, value: unknown) {
          rows = rows.filter((row) => row[column] === value);
          return query;
        },
        not(column: string, operator: string, value: unknown) {
          if (operator === "is" && value === null) rows = rows.filter((row) => row[column] !== null && row[column] !== undefined);
          return query;
        },
        neq(column: string, value: unknown) {
          rows = rows.filter((row) => row[column] !== value);
          return query;
        },
        gte(column: string, value: string) {
          rows = rows.filter((row) => String(row[column]) >= value);
          return query;
        },
        then<T>(resolve: (result: { data: Row[] | null; error: { message: string } | null; count: number | null }) => T) {
          if (failingTables.includes(table)) {
            return Promise.resolve({ data: null, error: { message: `relation "${table}" does not exist` }, count: null }).then(resolve);
          }
          const page = rows.slice(start, Math.min(end + 1, start + MAX_ROWS));
          return Promise.resolve({ data: head ? null : page, error: null, count: wantCount ? rows.length : null }).then(resolve);
        },
      };
      return query;
    },
  } as unknown as SupabaseClient<Database>;
}

function sermonRow(i: number, overrides: Row = {}): Row {
  return {
    id: `sermon-${String(i).padStart(4, "0")}`,
    title: `Sermon ${i}`,
    date_preached: "2020-01-01",
    play_count: 1,
    download_count: 0,
    view_count: 2,
    ai_summary: i % 2 === 0 ? "A summary" : null,
    key_verses: null,
    ai_tags: null,
    artwork_url: null,
    preachers: { name: i < 1000 ? "Preacher A" : "Preacher B" },
    series: null,
    ...overrides,
  };
}

describe("fetchOverviewStats", () => {
  it("counts every sermon in a catalogue larger than one database page (1,000 rows)", async () => {
    // 1,499 sermons, as in the live catalogue; the most played one is past the first 1,000
    const sermons = Array.from({ length: 1499 }, (_, i) => sermonRow(i, i === 1400 ? { play_count: 50 } : {}));
    const stats = await fetchOverviewStats(fakeDatabase({ sermons }));

    expect(stats.health.totalSermons).toBe(1499);
    expect(stats.health.withAiSummary).toBe(750); // every even-numbered sermon
    expect(stats.metrics.plays.lifetime).toBe(1498 + 50);
    expect(stats.metrics.views.lifetime).toBe(2998);
    expect(stats.topPlayed[0]).toMatchObject({ id: "sermon-1400", count: 50 });
    expect(stats.topPreachers).toEqual([
      { name: "Preacher A", sermonCount: 1000 },
      { name: "Preacher B", sermonCount: 499 },
    ]);
  });

  it("adds up the daily totals of today and the 6 days before, across more than 1,000 rows", async () => {
    const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const daily = [
      // 1,200 sermons viewed twice today: more rows than one database page
      ...Array.from({ length: 1200 }, (_, i) => ({ day: day(0), event_type: "view", sermon_id: `s${i}`, total: 2 })),
      { day: day(6), event_type: "play", sermon_id: "s1", total: 23 },
      { day: day(3), event_type: "download", sermon_id: "s1", total: 26 },
      // Outside the 7 days: not counted
      { day: day(7), event_type: "view", sermon_id: "s1", total: 500 },
      { day: day(30), event_type: "play", sermon_id: "s1", total: 500 },
    ];
    const stats = await fetchOverviewStats(fakeDatabase({ sermons: [sermonRow(1)], messages_stats_daily: daily }));

    expect(stats.metrics.views.weekly).toBe(2400);
    expect(stats.metrics.plays.weekly).toBe(23);
    expect(stats.metrics.downloads.weekly).toBe(26);
    expect(stats.metrics.totalEngagement.weekly).toBe(2449);
  });

  it("shows 0 for the week when the stats table can't be read, instead of failing the page", async () => {
    const stats = await fetchOverviewStats(fakeDatabase({ sermons: [sermonRow(1)] }, ["messages_stats_daily"]));

    expect(stats.metrics.totalEngagement.weekly).toBe(0);
    expect(stats.health.totalSermons).toBe(1);
  });

  it("counts written summaries without downloading their text (P12-01: it was 2.1 MB a load)", async () => {
    const selected: Record<string, string[]> = {};
    const sermons = [sermonRow(1), sermonRow(2), sermonRow(3, { ai_summary: "" }), sermonRow(4)];
    const stats = await fetchOverviewStats(fakeDatabase({ sermons }, [], selected));

    expect(stats.health.withAiSummary).toBe(2);
    expect(stats.health.aiSummaryPercent).toBe(50);
    expect(selected.sermons.some((columns) => columns.includes("ai_summary"))).toBe(false);
  });

  it("fails rather than showing partial numbers when the sermons can't be read", async () => {
    await expect(fetchOverviewStats(fakeDatabase({}, ["sermons"]))).rejects.toThrow("Failed to load sermons for overview");
  });
});
