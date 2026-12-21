import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import { TranscriptsExplorer } from "@/components/transcripts/TranscriptsExplorer";

export default function TranscriptsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex flex-col items-center justify-center min-h-[50vh] gap-3 text-white/50">
          <Loader2 size={32} className="animate-spin text-blue-500" />
          <span className="text-sm">Loading Transcripts Explorer...</span>
        </div>
      }
    >
      <TranscriptsExplorer />
    </Suspense>
  );
}
