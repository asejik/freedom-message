import { LogOut, FileText, ShieldCheck } from "lucide-react";

export function TranscriptsHeader({ totalCount, onSignOut }: { totalCount: number; onSignOut: () => void }) {
  return (
    <header className="border-b border-white/10 bg-[#0c0e14]/90 backdrop-blur-xl px-4 md:px-6 py-3.5 flex items-center justify-between sticky top-0 z-30">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
          <FileText size={18} />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-white text-base tracking-tight">
              Transcripts Explorer
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[10px] font-semibold">
              <ShieldCheck size={11} />
              Research Unit
            </span>
          </div>
          <p className="text-[11px] text-white/50 hidden sm:block">
            Dedicated full-text archive for sermon transcripts · Read-Only
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div className="hidden sm:flex items-center gap-1.5 text-xs text-white/60 bg-white/5 border border-white/10 px-2.5 py-1 rounded-lg">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <span>{totalCount.toLocaleString()} Sermons</span>
        </div>

        <button
          onClick={onSignOut}
          aria-label="Sign out"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 transition-all cursor-pointer"
        >
          <LogOut size={13} />
          <span className="hidden sm:inline">Sign Out</span>
        </button>
      </div>
    </header>
  );
}
