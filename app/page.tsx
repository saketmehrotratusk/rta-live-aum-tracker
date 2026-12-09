import RtaAnalytics from "@/components/RtaAnalytics";
import SiteHeader from "@/components/SiteHeader";
import { loadAmcAaum, loadAmcAum, loadDataset, loadDefaultView, loadForecast, loadKfinSotp, loadMarketShare, loadSdDefault, loadValuation, loadWeightsDefault, loadIndustryFlows, loadAmcHistory } from "@/lib/load";
import { COMPANIES } from "@/lib/view";

// Re-read Supabase at most every 5 minutes.
export const revalidate = 300;

export default async function Page() {
  const [datasets, valuations, view, marketShare, forecast, amc, aaum, sotp, sdDefault, weightsDefault, flows, amcHist] = await Promise.all([
    Promise.all(COMPANIES.map((c) => loadDataset(c))),
    Promise.all(COMPANIES.map((c) => loadValuation(c))),
    loadDefaultView(),
    loadMarketShare(),
    loadForecast(),
    loadAmcAum(),
    loadAmcAaum(),
    loadKfinSotp(),
    loadSdDefault(),
    loadWeightsDefault(),
    loadIndustryFlows(),
    loadAmcHistory(),
  ]);
  const asOf = datasets.map((d) => d.asOf).sort().pop()!;
  return (
    <>
      <SiteHeader asOf={asOf} />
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
            <RtaAnalytics
              datasets={datasets}
              defaultView={view}
              marketShare={marketShare}
              forecast={forecast}
              amc={amc}
              aaum={aaum}
              sotp={sotp}
              sdDefault={sdDefault}
              weightsDefault={weightsDefault}
              flows={flows}
              amcHist={amcHist}
              valuations={Object.fromEntries(COMPANIES.map((c, i) => [c, valuations[i]]))}
            />
          </div>
        </div>
      </main>
    </>
  );
}
