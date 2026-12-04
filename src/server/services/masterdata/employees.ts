import "server-only";
import type { z } from "zod";
import { QUALIFICATION_LABELS, skillsText, workDaysText, type Qualification } from "@/lib/constants";
import type { employeeCreateSchema, employeeLoginSchema, employeeUpdateSchema } from "@/lib/masterdata-schemas";
import type { Role } from "@/lib/roles";
import { audit } from "../../audit";
import { hashPassword } from "../../auth/password";
import { destroyUserSessions } from "../../auth/session";
import { publishChange } from "../../events";
import { db, type Tx } from "../../db";
import { badRequest, conflict, forbidden, notFound } from "../../errors";
import { deactivation, describeChanges, summaryWith } from "./changes";

export const employeeSelect = {
  id: true,
  deactivatedAt: true,
  firstName: true,
  lastName: true,
  shortName: true,
  qualification: true,
  departmentId: true,
  phone: true,
  availableFrom: true,
  availableUntil: true,
  workDays: true,
  skills: true,
  assignable: true,
  color: true,
  showMyPlanning: true,
  active: true,
  version: true,
  department: { select: { id: true, name: true, color: true } },
  user: { select: { id: true, username: true, active: true, role: true } },
} as const;

export function listEmployees() {
  return db.employee.findMany({
    select: employeeSelect,
    orderBy: [{ active: "desc" }, { lastName: "asc" }, { firstName: "asc" }],
  });
}

async function assertDepartment(tx: Tx, departmentId: string) {
  const d = await tx.department.findUnique({ where: { id: departmentId } });
  if (!d || !d.active) throw badRequest("Bitte eine aktive Abteilung wählen.");
}

export async function createEmployee(actorId: string, input: z.infer<typeof employeeCreateSchema>) {
  const { login, ...data } = input;
  const passwordHash = login ? await hashPassword(login.password) : null;
  const result = await db.$transaction(async (tx) => {
    await assertDepartment(tx, data.departmentId);
    const emp = await tx.employee.create({ data });
    await audit(tx, {
      userId: actorId,
      action: "employee.create",
      entityType: "Employee",
      entityId: emp.id,
      summary: `Mitarbeiter ${emp.firstName} ${emp.lastName} (${emp.shortName}) angelegt`,
    });
    if (login && passwordHash) {
      const user = await tx.user.create({
        data: { username: login.username, passwordHash, role: "EMPLOYEE", employeeId: emp.id, mustChangePassword: false },
      });
      await audit(tx, {
        userId: actorId,
        action: "user.create",
        entityType: "User",
        entityId: user.id,
        summary: `Login "${user.username}" für ${emp.firstName} ${emp.lastName} angelegt`,
      });
    }
    return tx.employee.findUniqueOrThrow({ where: { id: emp.id }, select: employeeSelect });
  });
  publishChange({ scope: "masterdata", userId: actorId });
  return result;
}

export async function updateEmployee(actorId: string, id: string, input: z.infer<typeof employeeUpdateSchema>) {
  const { version, ...data } = input;
  const result = await db.$transaction(async (tx) => {
    const cur = await tx.employee.findUnique({ where: { id }, include: { user: true, department: true } });
    if (!cur) throw notFound("Mitarbeiter nicht gefunden.");
    if (data.departmentId && data.departmentId !== cur.departmentId) await assertDepartment(tx, data.departmentId);
    // Zeitraum gegen den zusammengeführten Stand prüfen
    const from = data.availableFrom === undefined ? cur.availableFrom : data.availableFrom;
    const until = data.availableUntil === undefined ? cur.availableUntil : data.availableUntil;
    if (from && until && from > until) throw badRequest("„im Betrieb bis“ darf nicht vor „von“ liegen.");
    if ((data.qualification ?? cur.qualification) === "PRAKTIKANT" && !until) throw badRequest("Bei Praktikanten bitte angeben, bis wann das Praktikum dauert.");

    const res = await tx.employee.updateMany({ where: { id, version }, data: { ...data, ...deactivation(cur.active, data.active), version: { increment: 1 } } });
    if (res.count !== 1) throw conflict();

    // neue Meister-Farbe auf seine Baustellen übertragen
    let recolored = 0;
    if (data.color && data.color !== cur.color) {
      recolored = (await tx.site.updateMany({ where: { managerId: id }, data: { color: data.color, version: { increment: 1 } } })).count;
    }

    let deactivatedUser: string | null = null;
    if (data.active === false && cur.active && cur.user?.active) {
      // Login eines ausgeschiedenen Mitarbeiters ebenfalls sperren
      await tx.user.update({ where: { id: cur.user.id }, data: { active: false, version: { increment: 1 } } });
      deactivatedUser = cur.user.id;
    }

    const deps = data.departmentId ? await tx.department.findMany({ where: { id: { in: [cur.departmentId, data.departmentId] } } }) : [];
    const depName = (v: unknown) => deps.find((d) => d.id === v)?.name ?? "–";
    const changes = describeChanges(
      cur,
      data,
      {
        firstName: "Vorname",
        lastName: "Nachname",
        shortName: "Kürzel",
        qualification: "Ausbildung",
        departmentId: "Abteilung",
        phone: "Telefon",
        availableFrom: "im Betrieb ab",
        availableUntil: "im Betrieb bis",
        workDays: "Arbeitstage",
        skills: "Führerscheine/Qualifikationen",
        assignable: "Einteilbar",
        color: "Meister-Farbe",
        showMyPlanning: "Meine Einteilung sichtbar",
        active: "Status",
      },
      (key, v) =>
        typeof v === "boolean"
          ? v
            ? "ja"
            : "nein"
          : key === "qualification"
          ? (QUALIFICATION_LABELS[v as Qualification] ?? String(v))
          : key === "departmentId"
            ? depName(v)
            : key === "workDays"
              ? workDaysText(v as string | null)
              : key === "skills"
                ? skillsText(v as string) || "–"
              : v === null || v === undefined || v === ""
              ? "–"
              : String(v),
    );
    if (recolored) changes.push(`Farbe auf ${recolored} Baustelle(n) übernommen`);
    if (deactivatedUser) changes.push(`Login "${cur.user!.username}" gesperrt`);
    await audit(tx, {
      userId: actorId,
      action: "employee.update",
      entityType: "Employee",
      entityId: id,
      summary: summaryWith(`Mitarbeiter ${cur.firstName} ${cur.lastName} geändert`, changes),
    });
    return { deactivatedUser };
  });
  if (result.deactivatedUser) await destroyUserSessions(result.deactivatedUser);
  publishChange({ scope: "masterdata", userId: actorId });
  return db.employee.findUniqueOrThrow({ where: { id }, select: employeeSelect });
}

/** Login für einen bestehenden Mitarbeiter anlegen oder einen gesperrten Login wieder freischalten */
export async function manageEmployeeLogin(actor: { id: string; role: Role }, employeeId: string, input: z.infer<typeof employeeLoginSchema>) {
  const emp = await db.employee.findUnique({ where: { id: employeeId }, include: { user: true } });
  if (!emp) throw notFound("Mitarbeiter nicht gefunden.");
  if (!emp.active) throw badRequest("Der Mitarbeiter ist deaktiviert. Bitte zuerst den Mitarbeiter aktivieren.");
  const name = `${emp.firstName} ${emp.lastName}`;

  if (input.action === "create") {
    if (emp.user) throw badRequest(`${name} hat bereits den Login "${emp.user.username}".`);
    const passwordHash = await hashPassword(input.password);
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { username: input.username, passwordHash, role: "EMPLOYEE", employeeId: emp.id, mustChangePassword: false },
      });
      await audit(tx, { userId: actor.id, action: "user.create", entityType: "User", entityId: user.id, summary: `Login "${user.username}" für ${name} angelegt` });
    });
    return { message: `Login "${input.username}" für ${name} angelegt.` };
  }

  // freischalten
  const user = emp.user;
  if (!user) throw badRequest(`${name} hat noch keinen Login.`);
  if (user.role !== "EMPLOYEE" && actor.role !== "ADMIN") throw forbidden("Logins mit Rolle Admin oder Einteiler kann nur ein Admin freischalten.");
  const passwordHash = input.password ? await hashPassword(input.password) : null;
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        active: true,
        failedLogins: 0,
        lockedUntil: null,
        ...(passwordHash ? { passwordHash, mustChangePassword: false } : {}),
        version: { increment: 1 },
      },
    });
    await audit(tx, {
      userId: actor.id,
      action: "user.activate",
      entityType: "User",
      entityId: user.id,
      summary: `Login "${user.username}" von ${name} freigeschaltet${passwordHash ? " (neues Start-Passwort)" : ""}`,
    });
  });
  if (passwordHash) await destroyUserSessions(user.id);
  return { message: `Login "${user.username}" von ${name} ist wieder freigeschaltet${passwordHash ? " – neues Start-Passwort gilt ab sofort" : ""}.` };
}

/**
 * Mitarbeiter endgültig löschen (nur wenn deaktiviert). Entfernt Einteilungen,
 * Abwesenheiten, Standard-Zuordnungen und einen reinen Mitarbeiter-Login.
 * Logins mit Rolle Admin/Einteiler bleiben bestehen und werden nur entkoppelt.
 */
export async function deleteEmployee(actorId: string | null, id: string, version: number | null, reason?: string) {
  const result = await db.$transaction(async (tx) => {
    const emp = await tx.employee.findUnique({ where: { id }, include: { user: true } });
    if (!emp) throw notFound("Mitarbeiter nicht gefunden.");
    if (version !== null && emp.version !== version) throw conflict();
    const name = `${emp.firstName} ${emp.lastName}`;
    if (emp.active) throw badRequest(`${name} ist noch aktiv. Bitte zuerst deaktivieren, dann löschen.`);
    if (emp.user && actorId && emp.user.id === actorId) throw badRequest("Der eigene Benutzer kann nicht gelöscht werden.");

    const crew = await tx.crewMember.findMany({ where: { employeeId: id }, select: { date: true } });
    const dates = [...new Set(crew.map((c) => c.date))];
    const crewCount = (await tx.crewMember.deleteMany({ where: { employeeId: id } })).count;
    const absenceCount = (await tx.absence.deleteMany({ where: { employeeId: id } })).count;
    await tx.vehicleDefaultMember.deleteMany({ where: { employeeId: id } });
    const owned = await tx.vehicle.updateMany({ where: { defaultDriverId: id }, data: { defaultDriverId: null, version: { increment: 1 } } });

    let removedUser: string | null = null;
    let keptUser: string | null = null;
    if (emp.user) {
      if (emp.user.role === "EMPLOYEE") {
        await tx.user.delete({ where: { id: emp.user.id } });
        removedUser = emp.user.username;
      } else {
        await tx.user.update({ where: { id: emp.user.id }, data: { employeeId: null, version: { increment: 1 } } });
        keptUser = emp.user.username;
      }
    }
    await tx.employee.delete({ where: { id } });

    const details = [
      `${crewCount} Einteilung(en)`,
      `${absenceCount} Abwesenheit(en)`,
      ...(owned.count ? [`Halter bei ${owned.count} Fahrzeug(en) entfernt`] : []),
      ...(removedUser ? [`Login "${removedUser}" gelöscht`] : []),
      ...(keptUser ? [`Login "${keptUser}" bleibt ohne Mitarbeiter-Verknüpfung`] : []),
    ];
    await audit(tx, {
      userId: actorId,
      action: "employee.delete",
      entityType: "Employee",
      entityId: id,
      summary: `Mitarbeiter ${name} (${emp.shortName}) endgültig gelöscht${reason ? ` (${reason})` : ""} – ${details.join(", ")}`,
    });
    return { name, dates, details };
  });
  const by = actorId ?? "system";
  publishChange({ scope: "masterdata", userId: by });
  publishChange({ scope: "planning", dates: result.dates, userId: by });
  publishChange({ scope: "absences", userId: by });
  return { message: `${result.name} wurde endgültig gelöscht (${result.details.join(", ")}).` };
}
