import { FileText, Calendar, User, Folder, ChevronLeft, ChevronRight } from "lucide-react";
import { formatSermonDate } from "@/lib/dates";
import type { SermonListItem } from "./types";

interface TranscriptsListProps {
  sermons: SermonListItem[];
  totalCount: number;
  page: number;
  totalPages: number;
  isLoading: boolean;
  isError: boolean;
  selectedSermonId: string | null;
  hasActiveFilters: boolean;
  onSelect: (id: string) => void;
  onPageChange: (page: number) => void;
  onReset: () => void;
  onRetry: () => void;
}

export function TranscriptsList({
  sermons,
  totalCount,
  page,
  totalPages,
  isLoading,
  isError,
  selectedSermonId,
  hasActiveFilters,
  onSelect,
  onPageChange,
  onReset,
  onRetry,
}: TranscriptsListProps) {
  return (
    <section
      aria-label="Sermon List"
      className="lg:col-span-4 xl:col-span-4 border-r border-white/10 flex flex-col bg-[#08090b] overflow-hidden"
    >
      {/* List Header */}
      <div className="px-4 py-2.5 border-b border-white/5 flex items-center justify-between text-xs text-white/60">
        <span>
          {isLoading ? (
            "Loading sermons..."
          ) : (
            <>
              Found <strong className="text-white">{totalCount}</strong> sermon
              {totalCount === 1 ? "" : "s"}
            </>
          )}
        </span>
        <span>
          Page {page} of {totalPages}
        </span>
      </div>

      {/* List Items Scrollable Area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {isLoading ? (
          <div className="space-y-2 p-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="p-3.5 rounded-xl bg-white/5 animate-pulse space-y-2"
              >
                <div className="h-4 bg-white/10 rounded w-3/4" />
                <div className="h-3 bg-white/5 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="p-6 text-center text-xs text-red-400 space-y-2">
            <p>Failed to load sermon list.</p>
            <button
              onClick={() => onRetry()}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs"
            >
              Retry
            </button>
          </div>
        ) : sermons.length === 0 ? (
          <div className="p-8 text-center text-white/40 space-y-2">
            <FileText size={28} className="mx-auto opacity-30" />
            <p className="text-xs">No sermons match the selected filters.</p>
            {hasActiveFilters && (
              <button
                onClick={onReset}
                className="text-xs text-blue-400 hover:underline cursor-pointer"
              >
                Clear all filters
              </button>
            )}
          </div>
        ) : (
          sermons.map((sermon) => {
            const isSelected = sermon.id === selectedSermonId;
            return (
              <button
                key={sermon.id}
                onClick={() => onSelect(sermon.id)}
                className={`w-full text-left p-3.5 rounded-xl transition-all border block cursor-pointer ${
                  isSelected
                    ? "bg-blue-600/15 border-blue-500/40 shadow-lg shadow-blue-500/5 ring-1 ring-blue-500/30"
                    : "bg-white/[0.02] hover:bg-white/[0.06] border-white/5 hover:border-white/10"
                }`}
              >
                <div className="font-semibold text-xs sm:text-sm text-white line-clamp-2 leading-snug">
                  {sermon.title}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/50">
                  {sermon.preachers?.name && (
                    <span className="flex items-center gap-1">
                      <User size={11} className="text-white/40 shrink-0" />
                      <span className="truncate max-w-[140px]">
                        {sermon.preachers.name}
                      </span>
                    </span>
                  )}

                  {sermon.date_preached && (
                    <span className="flex items-center gap-1">
                      <Calendar size={11} className="text-white/40 shrink-0" />
                      <span>{formatSermonDate(sermon.date_preached, "short")}</span>
                    </span>
                  )}
                </div>

                {sermon.series?.name && (
                  <div className="mt-1.5">
                    <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded bg-white/5 text-white/60 border border-white/5 truncate max-w-full">
                      <Folder size={10} className="text-white/40 shrink-0" />
                      <span className="truncate">{sermon.series.name}</span>
                    </span>
                  </div>
                )}
              </button>
            );
          })
        )}
      </div>

      {/* List Pagination Controls */}
      {totalPages > 1 && (
        <div className="p-3 border-t border-white/5 bg-[#0a0c12] flex items-center justify-between text-xs text-white/70">
          <button
            disabled={page <= 1}
            onClick={() => onPageChange(Math.max(1, page - 1))}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 transition-all cursor-pointer disabled:cursor-not-allowed"
          >
            <ChevronLeft size={14} />
            <span>Previous</span>
          </button>

          <span className="text-[11px] text-white/50">
            {page} / {totalPages}
          </span>

          <button
            disabled={page >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, page + 1))}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 transition-all cursor-pointer disabled:cursor-not-allowed"
          >
            <span>Next</span>
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </section>
  );
}
