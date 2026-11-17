import Link from "next/link";
import LiveBadge from "./LiveBadge";

export default function SiteHeader({ asOf, admin = false }: { asOf: string; admin?: boolean }) {
  return (
    <header className="rta-header">
      <Link href="/" className="rta-brand">
        RTA Live AUM Tracker
      </Link>
      <div className="rta-header-right">
        <Link href="/admin" className={`rta-navlink${admin ? " is-active" : ""}`}>
          Admin
        </Link>
        <LiveBadge asOf={asOf} />
      </div>
    </header>
  );
}
