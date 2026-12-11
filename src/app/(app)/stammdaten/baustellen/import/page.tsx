import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requirePagePermission } from "@/server/page-auth";
import { listManagers } from "@/server/services/masterdata/sites";
import { ImportWizard } from "./import-wizard";

export const metadata: Metadata = { title: "Baustellen aus ERP importieren" };

export default async function SiteImportPage() {
  await requirePagePermission("masterdata.edit");
  const managers = await listManagers();
  return (
    <>
      <Link href="/stammdaten/baustellen" className="mb-2 inline-flex min-h-11 items-center font-semibold text-brand-700 hover:underline">
        ← Baustellen
      </Link>
      <PageHeader
        title="📥 Baustellen aus dem ERP importieren"
        description="Projektliste hochladen – bereits angelegte Projekte werden erkannt und ausgeblendet. Vor dem Import prüfen und auswählen."
      />
      <ImportWizard managers={managers.map((m) => ({ id: m.id, name: `${m.firstName} ${m.lastName}` }))} />
    </>
  );
}
