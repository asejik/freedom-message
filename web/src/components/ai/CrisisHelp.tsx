import { useId } from "react";
import { Phone } from "lucide-react";

// The church's pastoral care line, as published on citizensoflightchurch.org (owner's choice, 2026-12-21).
const PASTORAL_CARE_DISPLAY = "+234 806 297 9327";
const PASTORAL_CARE_TEL = "+2348062979327";

/** Shown on Ask AI, above any answer or sermons, when a question suggests the person may be in danger. */
export function CrisisHelp() {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="max-w-2xl bg-[#12141a] border border-white/15 rounded-2xl p-4 sm:p-6"
    >
      <h2 id={headingId} className="text-base sm:text-lg font-bold text-white mb-2">
        You don&apos;t have to face this alone.
      </h2>
      <div className="space-y-1.5 text-sm sm:text-[15px] text-white/85 leading-relaxed">
        <p>
          If you&apos;re in danger right now, call <strong className="text-white">112</strong> (emergency).
        </p>
        <p>
          To talk to someone from the church&apos;s pastoral care team, call{" "}
          <strong className="text-white whitespace-nowrap">{PASTORAL_CARE_DISPLAY}</strong>.
        </p>
        <p className="text-white/70">Outside Nigeria? Call your local emergency number.</p>
      </div>
      <div className="flex flex-wrap gap-2.5 mt-4">
        <a
          href="tel:112"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <Phone aria-hidden="true" className="w-4 h-4" />
          Call 112
        </a>
        <a
          href={`tel:${PASTORAL_CARE_TEL}`}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-primary text-white text-sm font-semibold hover:opacity-90 transition-opacity"
        >
          <Phone aria-hidden="true" className="w-4 h-4" />
          Call pastoral care
        </a>
      </div>
    </section>
  );
}
