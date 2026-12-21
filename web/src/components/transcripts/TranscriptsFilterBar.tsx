import { Search, ArrowUpDown, RotateCcw } from "lucide-react";
import { FilterDropdown } from "@/components/filters/FilterDropdown";
import { getYearOptions } from "@/lib/years";
import type { Preacher, Series } from "@/types/database";

interface TranscriptsFilterBarProps {
  searchText: string;
  onSearchChange: (value: string) => void;
  preachers: Preacher[];
  selectedPreachers: string[];
  onTogglePreacher: (name: string) => void;
  onClearPreachers: () => void;
  seriesList: Series[];
  selectedSeries: string;
  onSeriesChange: (value: string) => void;
  selectedYear: string;
  onYearChange: (value: string) => void;
  sortOption: string;
  onSortChange: (value: string) => void;
  hasActiveFilters: boolean;
  onReset: () => void;
}

export function TranscriptsFilterBar({
  searchText,
  onSearchChange,
  preachers,
  selectedPreachers,
  onTogglePreacher,
  onClearPreachers,
  seriesList,
  selectedSeries,
  onSeriesChange,
  selectedYear,
  onYearChange,
  sortOption,
  onSortChange,
  hasActiveFilters,
  onReset,
}: TranscriptsFilterBarProps) {
  return (
    <div className="border-b border-white/5 bg-[#0a0c12]/60 px-4 md:px-6 py-3 space-y-3">
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        {/* Search bar */}
        <div className="relative flex-1 max-w-lg">
          <Search
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/40 pointer-events-none"
          />
          <input
            type="text"
            value={searchText}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search sermon title..."
            className="w-full h-10 bg-white/5 border border-white/10 rounded-full pl-9 pr-8 text-xs text-white placeholder-white/40 focus:outline-none focus:border-blue-500/50 focus:ring-1 focus:ring-blue-500/50 transition-all"
          />
          {searchText && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-white/40 hover:text-white text-xs"
            >
              ✕
            </button>
          )}
        </div>

        {/* Filters & Sorting */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Preachers filter */}
          <FilterDropdown
            label="Preacher"
            values={selectedPreachers}
            options={preachers.map((p) => ({ id: p.name, label: p.name }))}
            onToggle={onTogglePreacher}
            onClear={onClearPreachers}
            menuWidth={280}
          />

          {/* Series filter */}
          <FilterDropdown
            label="Series"
            value={selectedSeries}
            options={seriesList.map((s) => ({ id: s.name, label: s.name }))}
            onSelect={onSeriesChange}
            onClear={() => onSeriesChange("")}
            menuWidth={280}
          />

          {/* Year filter */}
          <FilterDropdown
            label="Year"
            value={selectedYear}
            options={getYearOptions()}
            onSelect={onYearChange}
            onClear={() => onYearChange("")}
            menuWidth={160}
          />

          {/* Sort selector */}
          <div className="flex items-center bg-white/5 border border-white/10 rounded-full px-2.5 h-10 text-xs text-white/80">
            <ArrowUpDown size={13} className="text-white/40 mr-1.5 shrink-0" />
            <select
              aria-label="Sort sermons"
              value={sortOption}
              onChange={(e) => onSortChange(e.target.value)}
              className="bg-transparent text-xs text-white outline-none cursor-pointer pr-1"
            >
              <option value="newest" className="bg-[#12141a] text-white">
                Newest First
              </option>
              <option value="oldest" className="bg-[#12141a] text-white">
                Oldest First
              </option>
              <option value="title-asc" className="bg-[#12141a] text-white">
                Title (A–Z)
              </option>
              <option value="title-desc" className="bg-[#12141a] text-white">
                Title (Z–A)
              </option>
            </select>
          </div>

          {/* Clear filters */}
          {hasActiveFilters && (
            <button
              onClick={onReset}
              className="h-10 px-3 rounded-full text-xs text-white/60 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={12} />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
