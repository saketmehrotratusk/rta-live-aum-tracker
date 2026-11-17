"use client";
import { useEffect, useState } from "react";
import { useLive } from "@/lib/useLive";
import { fmtLong } from "@/lib/stats";

/** Header pill: LIVE + IST clock in market hours, otherwise the last stored close date. */
export default function LiveBadge({ asOf }: { asOf: string }) {
  const live = useLive();
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  const isLive = live.status === "ok" && live.marketOpen;
  const clock = now?.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour12: false });
  return (
    <span className={`rta-asof${isLive ? " is-live" : ""}`} title={live.status === "error" ? live.error : undefined}>
      <span className="rta-dot" aria-hidden="true" />
      {isLive ? (
        <>
          LIVE <b>{fmtLong(live.d)}</b> <span className="rta-clock">{clock}</span>
        </>
      ) : (
        <>
          LAST CLOSE <b>{fmtLong(live.status === "ok" && live.d > asOf && !live.marketOpen ? live.d : asOf)}</b>
        </>
      )}
    </span>
  );
}
