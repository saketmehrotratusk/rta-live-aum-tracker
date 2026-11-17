import RtaAnalytics from "@/components/RtaAnalytics";
import { loadDataset } from "@/lib/load";
import { fmtLong } from "@/lib/stats";

// Re-read Supabase at most every 5 minutes.
export const revalidate = 300;

export default async function Page() {
  const ds = await loadDataset("CAMS");
  return (
    <>
      <header className="rta-header">
        <span className="rta-brand">RTA Live AUM Tracker</span>
        <span className="rta-asof" title={ds.source === "supabase" ? "Data from Supabase" : "Data from the bundled JSON file"}>
          <span className="rta-dot" aria-hidden="true" />
          LAST CLOSE <b>{fmtLong(ds.asOf)}</b>
        </span>
      </header>
      <main className="rta-main">
        <div className="rta-tabs-card">
          <div className="rta-tabs" role="tablist" aria-label="Views">
            <button type="button" role="tab" aria-selected="true" className="rta-tab is-active">
              RTA Analytics
            </button>
          </div>
        </div>
        <div className="rta-panel">
          <div className="flex-1 text-sm outline-none">
            <RtaAnalytics ds={ds} />
          </div>
        </div>
      </main>
    </>
  );
}
