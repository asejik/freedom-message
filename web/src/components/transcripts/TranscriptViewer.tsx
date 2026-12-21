"use client";

import { useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, FileText, Copy, Check, Download, Loader2, Calendar, User, Folder, Type } from "lucide-react";
import { formatSermonDate } from "@/lib/dates";
import type { SermonDetail } from "./types";

// ── Highlighted text helper for in-transcript search ──────────────────────────
function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query || !query.trim()) {
    return <>{text}</>;
  }

  const escaped = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(${escaped})`, "gi");
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, index) =>
        regex.test(part) ? (
          <mark
            key={index}
            className="bg-amber-400/35 text-amber-200 px-0.5 rounded font-semibold"
          >
            {part}
          </mark>
        ) : (
          part
        )
      )}
    </>
  );
}

export function TranscriptViewer({
  sermonId,
  onSessionExpired,
}: {
  sermonId: string | null;
  onSessionExpired: () => void;
}) {
  const [transcriptSearch, setTranscriptSearch] = useState("");
  const [fontSize, setFontSize] = useState<"sm" | "base" | "lg">("base");
  const [copied, setCopied] = useState(false);
  const transcriptContainerRef = useRef<HTMLDivElement>(null);

  const {
    data: detailData,
    isLoading: detailLoading,
    isError: detailError,
    refetch: refetchDetail,
  } = useQuery<{ data: SermonDetail }>({
    queryKey: ["transcript-detail", sermonId],
    enabled: Boolean(sermonId),
    queryFn: async () => {
      if (!sermonId) throw new Error("No sermon selected");
      const res = await fetch(`/api/transcripts/${sermonId}`);
      if (res.status === 401) {
        onSessionExpired();
        throw new Error("Session expired");
      }
      if (!res.ok) throw new Error("Could not load transcript");
      return res.json();
    },
  });

  const activeSermon = detailData?.data;
  const transcriptText = activeSermon?.transcript_text || "";

  const wordCount = useMemo(() => {
    if (!transcriptText) return 0;
    return transcriptText.trim().split(/\s+/).filter(Boolean).length;
  }, [transcriptText]);

  const readingTime = useMemo(() => {
    return Math.ceil(wordCount / 180);
  }, [wordCount]);

  const inTranscriptMatches = useMemo(() => {
    if (!transcriptSearch.trim() || !transcriptText) return 0;
    const escaped = transcriptSearch.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const matches = transcriptText.match(new RegExp(escaped, "gi"));
    return matches ? matches.length : 0;
  }, [transcriptSearch, transcriptText]);

  const handleCopyTranscript = async () => {
    if (!transcriptText) return;
    try {
      await navigator.clipboard.writeText(transcriptText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (err) {
      console.error("Clipboard copy failed:", err);
    }
  };

  const handleDownloadTxt = () => {
    if (!activeSermon || !transcriptText) return;

    const preacherName = activeSermon.preachers?.name || "Unknown Preacher";
    const seriesName = activeSermon.series?.name || "None";
    const formattedDate = formatSermonDate(activeSermon.date_preached);

    const safeTitle =
      activeSermon.title
        .replace(/[/\\?%*:|"<>]/g, "-")
        .replace(/\s+/g, " ")
        .trim() || "sermon-transcript";

    const content = [
      `TITLE: ${activeSermon.title}`,
      `PREACHER: ${preacherName}`,
      `DATE PREACHED: ${formattedDate}`,
      `SERIES: ${seriesName}`,
      "=".repeat(60),
      "",
      transcriptText,
    ].join("\n");

    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${safeTitle}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!sermonId) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-white/40">
        <FileText size={42} className="opacity-20 mb-3" />
        <h3 className="text-base font-semibold text-white/70">No Sermon Selected</h3>
        <p className="text-xs text-white/40 max-w-sm mt-1">
          Select a sermon from the list on the left to read, search, and copy its full transcript.
        </p>
      </div>
    );
  }

  if (detailLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-white/50 gap-3">
        <Loader2 size={30} className="animate-spin text-blue-500" />
        <p className="text-xs">Loading full transcript...</p>
      </div>
    );
  }

  if (detailError || !activeSermon) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-red-400 gap-3">
        <p className="text-xs">Could not load the transcript for this sermon.</p>
        <button
          onClick={() => refetchDetail()}
          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      {/* Reader Header */}
      <div className="p-4 md:p-6 border-b border-white/10 bg-[#0d0f17] space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <h2 className="text-lg md:text-xl font-bold text-white tracking-tight leading-snug">
              {activeSermon.title}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/60">
              {activeSermon.preachers?.name && (
                <span className="flex items-center gap-1.5">
                  <User size={13} className="text-blue-400" />
                  <span className="font-medium text-white/80">
                    {activeSermon.preachers.name}
                  </span>
                </span>
              )}
              {activeSermon.date_preached && (
                <span className="flex items-center gap-1.5">
                  <Calendar size={13} className="text-blue-400" />
                  <span>{formatSermonDate(activeSermon.date_preached)}</span>
                </span>
              )}
              {activeSermon.series?.name && (
                <span className="flex items-center gap-1.5">
                  <Folder size={13} className="text-blue-400" />
                  <span>{activeSermon.series.name}</span>
                </span>
              )}
            </div>
          </div>

          {/* Primary Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={handleCopyTranscript}
              disabled={!transcriptText}
              className={`h-9 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                copied
                  ? "bg-emerald-500 text-white shadow-lg shadow-emerald-500/20"
                  : "bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20"
              }`}
            >
              {copied ? (
                <>
                  <Check size={14} />
                  <span>Copied!</span>
                </>
              ) : (
                <>
                  <Copy size={14} />
                  <span>Copy Transcript</span>
                </>
              )}
            </button>

            <button
              onClick={handleDownloadTxt}
              disabled={!transcriptText}
              title="Download as .txt"
              className="h-9 px-3 rounded-xl text-xs font-medium text-white/80 bg-white/10 hover:bg-white/15 border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Download size={14} />
              <span className="hidden sm:inline">Download .txt</span>
            </button>
          </div>
        </div>

        {/* Sub-toolbar: Stats, In-Text Search, and Font Size */}
        <div className="pt-2 border-t border-white/5 flex flex-wrap items-center justify-between gap-3 text-xs text-white/60">
          <div className="flex items-center gap-3">
            <span>
              <strong className="text-white">{wordCount.toLocaleString()}</strong> words
            </span>
            <span>•</span>
            <span>~{readingTime} min read</span>
          </div>

          <div className="flex items-center gap-3">
            {/* In-transcript search */}
            <div className="relative">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40 pointer-events-none"
              />
              <input
                type="text"
                value={transcriptSearch}
                onChange={(e) => setTranscriptSearch(e.target.value)}
                placeholder="Find word in text..."
                className="h-7 w-40 sm:w-48 bg-white/5 border border-white/10 rounded-lg pl-7 pr-6 text-[11px] text-white placeholder-white/40 focus:outline-none focus:border-blue-500/50"
              />
              {transcriptSearch && (
                <button
                  type="button"
                  onClick={() => setTranscriptSearch("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white text-[10px]"
                >
                  ✕
                </button>
              )}
            </div>

            {transcriptSearch.trim() && (
              <span className="text-[11px] text-amber-300 font-medium">
                {inTranscriptMatches} match{inTranscriptMatches === 1 ? "" : "es"}
              </span>
            )}

            {/* Font size toggle */}
            <div className="flex items-center gap-1 bg-white/5 border border-white/10 rounded-lg p-0.5">
              <button
                onClick={() => setFontSize("sm")}
                title="Small font"
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold transition-all ${
                  fontSize === "sm" ? "bg-white/20 text-white" : "text-white/40 hover:text-white"
                }`}
              >
                A-
              </button>
              <button
                onClick={() => setFontSize("base")}
                title="Medium font"
                className={`px-1.5 py-0.5 rounded text-xs font-semibold transition-all ${
                  fontSize === "base" ? "bg-white/20 text-white" : "text-white/40 hover:text-white"
                }`}
              >
                <Type size={12} />
              </button>
              <button
                onClick={() => setFontSize("lg")}
                title="Large font"
                className={`px-1.5 py-0.5 rounded text-[12px] font-semibold transition-all ${
                  fontSize === "lg" ? "bg-white/20 text-white" : "text-white/40 hover:text-white"
                }`}
              >
                A+
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Transcript Body */}
      <div
        ref={transcriptContainerRef}
        className="flex-1 overflow-y-auto p-4 md:p-8 bg-[#0b0d14]"
      >
        {!transcriptText ? (
          <div className="p-8 text-center text-white/40 text-xs">
            No transcript text is currently available for this sermon.
          </div>
        ) : (
          <article
            className={`max-w-3xl mx-auto text-white/85 leading-relaxed selection:bg-blue-500/30 selection:text-white font-sans ${
              fontSize === "sm"
                ? "text-xs space-y-4"
                : fontSize === "lg"
                ? "text-base space-y-6"
                : "text-sm space-y-5"
            }`}
          >
            {transcriptText
              .split(/\n\s*\n/)
              .filter((p) => p.trim().length > 0)
              .map((paragraph, idx) => (
                <p key={idx} className="whitespace-pre-wrap">
                  <HighlightedText text={paragraph} query={transcriptSearch} />
                </p>
              ))}
          </article>
        )}
      </div>
    </div>
  );
}
