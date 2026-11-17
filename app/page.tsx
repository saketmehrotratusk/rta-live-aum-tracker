import RtaAnalytics from "@/components/RtaAnalytics";
import { loadDataset, loadDefaultView } from "@/lib/load";
import SiteHeader from "@/components/SiteHeader";

// Re-read Supabase at most every 5 minutes.
export const revalidate = 300;

export default async function Page() {
  const [ds, view] = await Promise.all([loadDataset("CAMS"), loadDefaultView()]);
  return (
    <>
      <SiteHeader asOf={ds.asOf} />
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
            <RtaAnalytics ds={ds} defaultView={view} />
          </div>
        </div>
      </main>
    </>
  );
}
