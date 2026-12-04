import { apiRoute } from "@/server/api";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { backupLabel, createBackup } from "@/server/services/backup";

export const runtime = "nodejs";

/** Sicherung sofort anlegen (bleibt im Backup-Ordner) */
export const POST = apiRoute({ permission: "admin.backup" }, async ({ session }) => {
  const name = await createBackup("manuell");
  await audit(db, { userId: session.user.id, action: "backup.create", entityType: "Backup", entityId: name, summary: `Datensicherung angelegt (${name})` });
  return { ok: true, name, label: backupLabel(name) };
});
