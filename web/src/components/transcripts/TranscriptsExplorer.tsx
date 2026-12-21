"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { supabase } from "@/lib/supabase";
import type { Preacher, Series } from "@/types/database";
import { PasscodeGate } from "./PasscodeGate";
import { TranscriptViewer } from "./TranscriptViewer";
import { TranscriptsFilterBar } from "./TranscriptsFilterBar";
import { TranscriptsHeader } from "./TranscriptsHeader";
import { TranscriptsList } from "./TranscriptsList";
import type { SermonListItem } from "./types";

export function TranscriptsExplorer() {
  const searchParams = useSearchParams();

  // Auth state
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  // Filter states initialized from URL params if present
  const [searchText, setSearchText] = useState(() => searchParams.get("q") || searchParams.get("title") || "");
  const [selectedPreachers, setSelectedPreachers] = useState<string[]>(() =>
    searchParams
      .getAll("preacher")
      .flatMap((p) => p.split(","))
      .map((p) => p.trim())
      .filter(Boolean)
  );
  const [selectedSeries, setSelectedSeries] = useState<string>(() => searchParams.get("series") || "");
  const [selectedYear, setSelectedYear] = useState<string>(() => searchParams.get("year") || "");
  const [sortOption, setSortOption] = useState<string>(() => searchParams.get("sort") || "newest");
  const [page, setPage] = useState<number>(() => {
    const p = parseInt(searchParams.get("page") || "1", 10);
    return isNaN(p) || p < 1 ? 1 : p;
  });
  const limit = 25;

  // Selected sermon for reader pane
  const [selectedSermonId, setSelectedSermonId] = useState<string | null>(
    () => searchParams.get("id") || null
  );

  // Debounced search query
  const debouncedSearch = useDebouncedValue(searchText.trim(), 300);

  // Check auth status on mount
  useEffect(() => {
    let isMounted = true;
    async function checkAuth() {
      try {
        const res = await fetch("/api/transcripts/auth");
        const data = await res.json().catch(() => ({}));
        if (isMounted) {
          setIsAuthenticated(Boolean(data.authenticated));
        }
      } catch {
        if (isMounted) setIsAuthenticated(false);
      } finally {
        if (isMounted) setIsCheckingAuth(false);
      }
    }
    checkAuth();
    return () => {
      isMounted = false;
    };
  }, []);

  // Preachers options
  const { data: preachers } = useQuery<Preacher[]>({
    queryKey: ["transcripts-preachers"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data } = await supabase.from("preachers").select("id, name").order("name");
      return (data ?? []) as Preacher[];
    },
    staleTime: 15 * 60 * 1000,
  });

  // Series options
  const { data: seriesList } = useQuery<Series[]>({
    queryKey: ["transcripts-series"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data } = await supabase.from("series").select("id, name").order("name");
      return (data ?? []) as Series[];
    },
    staleTime: 15 * 60 * 1000,
  });

  // Sermons metadata query (no transcript_text payload)
  const {
    data: listData,
    isLoading: listLoading,
    isError: listError,
    refetch: refetchList,
  } = useQuery<{ data: SermonListItem[]; count: number; page: number; limit: number }>({
    queryKey: [
      "transcripts-list",
      debouncedSearch,
      selectedPreachers,
      selectedSeries,
      selectedYear,
      sortOption,
      page,
    ],
    enabled: isAuthenticated,
    queryFn: async () => {
      const url = new URL("/api/transcripts", window.location.origin);
      url.searchParams.set("limit", limit.toString());
      url.searchParams.set("page", page.toString());
      if (debouncedSearch) url.searchParams.set("q", debouncedSearch);
      for (const p of selectedPreachers) {
        url.searchParams.append("preacher", p);
      }
      if (selectedSeries) url.searchParams.set("series", selectedSeries);
      if (selectedYear) url.searchParams.set("year", selectedYear);
      if (sortOption) url.searchParams.set("sort", sortOption);

      const res = await fetch(url.toString());
      if (res.status === 401) {
        setIsAuthenticated(false);
        throw new Error("Session expired. Please log in again.");
      }
      if (!res.ok) throw new Error("Failed to load sermons.");
      return res.json();
    },
  });

  const sermons = useMemo(() => listData?.data ?? [], [listData?.data]);
  const totalCount = listData?.count ?? 0;
  const totalPages = Math.ceil(totalCount / limit) || 1;

  // Derive active sermon id: explicit selection or first sermon in current results
  const effectiveSermonId = selectedSermonId ?? (sermons.length > 0 ? sermons[0].id : null);

  // Sync state to URL params for deep-linking & refreshing
  useEffect(() => {
    if (typeof window === "undefined" || !isAuthenticated) return;
    const params = new URLSearchParams();
    if (debouncedSearch) params.set("q", debouncedSearch);
    for (const p of selectedPreachers) {
      if (p.trim()) params.append("preacher", p.trim());
    }
    if (selectedSeries) params.set("series", selectedSeries);
    if (selectedYear) params.set("year", selectedYear);
    if (sortOption !== "newest") params.set("sort", sortOption);
    if (page > 1) params.set("page", page.toString());
    if (effectiveSermonId) params.set("id", effectiveSermonId);

    const qs = params.toString();
    const newUrl = qs ? `/transcripts?${qs}` : "/transcripts";
    const currentUrl = window.location.pathname + window.location.search;
    if (currentUrl !== newUrl) {
      window.history.replaceState(null, "", newUrl);
    }
  }, [
    debouncedSearch,
    selectedPreachers,
    selectedSeries,
    selectedYear,
    sortOption,
    page,
    effectiveSermonId,
    isAuthenticated,
  ]);

  // Sign out handler
  const handleSignOut = async () => {
    try {
      await fetch("/api/transcripts/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "logout" }),
      });
    } finally {
      setIsAuthenticated(false);
      setSelectedSermonId(null);
    }
  };

  // Changing any filter goes back to page 1
  const andFirstPage = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };

  // Toggle preacher filter
  const togglePreacher = (name: string) => {
    setSelectedPreachers((prev) =>
      prev.includes(name) ? prev.filter((p) => p !== name) : [...prev, name]
    );
    setPage(1);
  };

  // Clear all filters
  const clearFilters = () => {
    setSearchText("");
    setSelectedPreachers([]);
    setSelectedSeries("");
    setSelectedYear("");
    setSortOption("newest");
    setPage(1);
  };

  const hasActiveFilters = Boolean(
    searchText.trim() ||
      selectedPreachers.length > 0 ||
      selectedSeries ||
      selectedYear ||
      sortOption !== "newest"
  );

  // Loading state
  if (isCheckingAuth) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh] gap-3 text-white/50">
        <Loader2 size={32} className="animate-spin text-blue-500" />
        <span className="text-sm">Connecting to Transcripts Archive...</span>
      </div>
    );
  }

  // Passcode gate state
  if (!isAuthenticated) {
    return <PasscodeGate onAuthenticated={() => setIsAuthenticated(true)} />;
  }

  return (
    <div className="flex-1 flex flex-col min-h-screen">
      <TranscriptsHeader totalCount={totalCount} onSignOut={handleSignOut} />

      <TranscriptsFilterBar
        searchText={searchText}
        onSearchChange={andFirstPage(setSearchText)}
        preachers={preachers ?? []}
        selectedPreachers={selectedPreachers}
        onTogglePreacher={togglePreacher}
        onClearPreachers={() => {
          setSelectedPreachers([]);
          setPage(1);
        }}
        seriesList={seriesList ?? []}
        selectedSeries={selectedSeries}
        onSeriesChange={andFirstPage(setSelectedSeries)}
        selectedYear={selectedYear}
        onYearChange={andFirstPage(setSelectedYear)}
        sortOption={sortOption}
        onSortChange={andFirstPage(setSortOption)}
        hasActiveFilters={hasActiveFilters}
        onReset={clearFilters}
      />

      {/* ── Two-Pane Layout (List + Viewer) ─────────────────────────────────── */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 overflow-hidden">
        <TranscriptsList
          sermons={sermons}
          totalCount={totalCount}
          page={page}
          totalPages={totalPages}
          isLoading={listLoading}
          isError={listError}
          selectedSermonId={effectiveSermonId}
          hasActiveFilters={hasActiveFilters}
          onSelect={setSelectedSermonId}
          onPageChange={setPage}
          onReset={clearFilters}
          onRetry={() => refetchList()}
        />

        {/* Right Pane: Transcript Viewer & Tools */}
        <section
          aria-label="Transcript Reader"
          className="lg:col-span-8 xl:col-span-8 flex flex-col bg-[#0b0d14] overflow-hidden"
        >
          <TranscriptViewer
            key={effectiveSermonId ?? "empty"}
            sermonId={effectiveSermonId}
            onSessionExpired={() => setIsAuthenticated(false)}
          />
        </section>
      </div>
    </div>
  );
}
