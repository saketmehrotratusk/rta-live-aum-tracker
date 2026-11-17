import SiteHeader from "@/components/SiteHeader";
import AdminPanel from "@/components/admin/AdminPanel";
import { latestDate } from "@/lib/load";

export const metadata = { title: "Admin · RTA Live AUM Tracker" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const asOf = await latestDate();
  return (
    <>
      <SiteHeader asOf={asOf} admin />
      <main className="adm-main">
        <AdminPanel />
      </main>
    </>
  );
}
