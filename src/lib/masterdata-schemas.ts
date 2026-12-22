import { z } from "zod";
import { LICENSES, OUTAGE_REASONS, QUALIFICATIONS, SITE_STATUSES, SKILLS } from "./constants";
import { passwordSchema, usernameSchema } from "./validation";

/**
 * Wie `.partial()`, aber ohne Standardwerte: bei Teil-Änderungen (z. B. nur „aktiv“)
 * dürfen fehlende Felder nicht mit Standardwerten überschrieben werden.
 */
function patchable<S extends z.ZodRawShape>(o: z.ZodObject<S>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(o.shape)) shape[k] = ((v instanceof z.ZodDefault ? v.removeDefault() : v) as z.ZodType).optional();
  return z.object(shape) as unknown as ReturnType<z.ZodObject<S>["partial"]>;
}

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Bitte eine gültige Farbe wählen.").transform((c) => c.toLowerCase());
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Höchstens ${max} Zeichen.`)
    .nullish()
    .transform((v) => (v ? v : null));
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Ungültiges Datum.")
  .refine((v) => !Number.isNaN(Date.parse(v + "T00:00:00Z")), "Ungültiges Datum.");
const optionalDate = isoDate.nullish().or(z.literal("")).transform((v) => (v ? v : null));
const version = z.number().int().positive();
const id = z.string().min(1).max(64);

// --- Abteilungen ---------------------------------------------------------
export const departmentSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(60),
  color,
  sortOrder: z.number().int().min(0).max(9999).default(0),
});
export const departmentUpdateSchema = patchable(departmentSchema).extend({ version, active: z.boolean().optional() });

// --- Abwesenheitsarten ---------------------------------------------------
export const absenceTypeSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(60),
  code: z.string().trim().toUpperCase().min(1, "Bitte ein Kürzel angeben.").max(4, "Das Kürzel darf höchstens 4 Zeichen haben."),
  color,
  sortOrder: z.number().int().min(0).max(9999).default(0),
});
export const absenceTypeUpdateSchema = patchable(absenceTypeSchema).extend({ version, active: z.boolean().optional() });

// --- Mitarbeiter ---------------------------------------------------------
const employeeBase = z.object({
  firstName: z.string().trim().min(1, "Bitte den Vornamen angeben.").max(60),
  lastName: z.string().trim().min(1, "Bitte den Nachnamen angeben.").max(60),
  shortName: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Das Kürzel muss mindestens 2 Zeichen haben.")
    .max(6, "Das Kürzel darf höchstens 6 Zeichen haben.")
    .regex(/^[A-ZÄÖÜ0-9]+$/, "Das Kürzel darf nur Buchstaben und Ziffern enthalten."),
  qualification: z.enum(QUALIFICATIONS, { message: "Bitte den Ausbildungsstand wählen." }),
  departmentId: id,
  phone: optionalText(40),
  /** Zeitraum im Betrieb (z. B. Praktikum) */
  availableFrom: optionalDate,
  availableUntil: optionalDate,
  /** Führerscheine und Zusatzqualifikationen (Codes) */
  skills: z
    .array(z.enum([...LICENSES, ...SKILLS.map((s) => s.code)] as [string, ...string[]]))
    .max(20)
    .optional()
    .transform((v) => (v ? [...new Set(v)].join(",") : undefined)),
  /** Arbeitstage (ISO-Wochentage, z. B. "1234"); leer = alle Tage */
  workDays: z
    .string()
    .regex(/^[1-7]{1,7}$/, "Bitte mindestens einen Arbeitstag wählen.")
    .nullish()
    .transform((v) => (v ? [...new Set(v.split(""))].sort().join("") : null))
    .transform((v) => (v === "1234567" ? null : v)),
  /** false = wird in der Planung nicht eingeteilt (Meister) */
  assignable: z.boolean().optional(),
  /** Farbe des Meisters für seine Baustellen; leer = keine */
  color: color.nullish().or(z.literal("")).transform((v) => (v ? v : null)).optional(),
  /** "Meine Einteilung" anzeigen */
  showMyPlanning: z.boolean().optional(),
});
const employeePeriodRefine = <T extends { availableFrom?: string | null; availableUntil?: string | null; qualification?: string }>(s: z.ZodType<T>) =>
  s
    .refine((v) => !v.availableFrom || !v.availableUntil || v.availableFrom <= v.availableUntil, {
      message: "„im Betrieb bis“ darf nicht vor „von“ liegen.",
      path: ["availableUntil"],
    })
    .refine((v) => v.qualification !== "PRAKTIKANT" || !!v.availableUntil, {
      message: "Bei Praktikanten bitte angeben, bis wann das Praktikum dauert.",
      path: ["availableUntil"],
    });
export const employeeCreateSchema = employeeBase.extend({
  /** optional direkt einen Login (Rolle Mitarbeiter) anlegen */
  login: z
    .object({ username: usernameSchema, password: passwordSchema })
    .nullish(),
});
export const employeeCreateSchemaChecked = employeePeriodRefine(employeeCreateSchema);
export const employeeUpdateSchema = employeePeriodRefine(patchable(employeeBase).extend({ version, active: z.boolean().optional() }));

// --- Fahrzeuge -----------------------------------------------------------
export const VEHICLE_KINDS = ["VEHICLE", "ROOM"] as const;
const vehicleBase = z.object({
  kind: z.enum(VEHICLE_KINDS).default("VEHICLE"),
  licensePlate: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Bitte das Kennzeichen bzw. Kürzel angeben (mind. 2 Zeichen).")
    .max(15)
    .regex(/^[A-ZÄÖÜ0-9 -]+$/, "Erlaubt sind Buchstaben, Ziffern, Leerzeichen und -."),
  name: z.string().trim().min(1, "Bitte eine Bezeichnung angeben.").max(60),
  type: optionalText(40),
  seats: z.number({ message: "Bitte die Plätze angeben." }).int().min(1, "Mindestens 1 Platz.").max(99, "Höchstens 99 Plätze."),
  defaultDriverId: id.nullish().transform((v) => v ?? null),
  defaultMemberIds: z.array(id).max(8).default([]),
  /** leer = Abteilung des Besitzers */
  departmentId: id.nullish().transform((v) => v ?? null),
  note: optionalText(500),
  /** Fälligkeiten (optional) */
  /** benötigter Führerschein (leer = keiner) */
  requiredLicense: z.enum(LICENSES).nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  tuevDue: optionalDate,
  serviceDue: optionalDate,
  /** Raum zeigt die Verteilungen des Verteilerbaus */
  showDistributions: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(9999).default(0),
});
const vehicleRefine = <T extends { defaultDriverId?: string | null; defaultMemberIds?: string[] }>(s: z.ZodType<T>) =>
  s
    .refine((v) => !v.defaultDriverId || !(v.defaultMemberIds ?? []).includes(v.defaultDriverId), {
      message: "Der Fahrer kann nicht zusätzlich Mitfahrer sein.",
      path: ["defaultMemberIds"],
    })
    .refine((v) => new Set(v.defaultMemberIds ?? []).size === (v.defaultMemberIds ?? []).length, {
      message: "Ein Mitfahrer ist doppelt ausgewählt.",
      path: ["defaultMemberIds"],
    });
export const vehicleCreateSchema = vehicleRefine(vehicleBase);
export const vehicleUpdateSchema = vehicleRefine(patchable(vehicleBase).extend({ version, active: z.boolean().optional() }));

// --- Baustellen ----------------------------------------------------------
const siteBase = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(100),
  address: optionalText(200),
  customer: optionalText(100),
  orderNumber: optionalText(50),
  startDate: optionalDate,
  endDate: optionalDate,
  status: z.enum(SITE_STATUSES).default("PLANNED"),
  note: optionalText(1000),
  /** Infos für Monteure */
  contactName: optionalText(100),
  contactPhone: optionalText(40),
  accessNote: optionalText(500),
  color,
  /** zuständiger Meister (leer = keiner); dessen Farbe wird übernommen */
  managerId: id.nullish().transform((v) => v ?? null).optional(),
  /** false = als feste Baustelle in die Stammdaten übernehmen */
  adHoc: z.boolean().optional(),
});
const siteRefine = <T extends { startDate?: string | null; endDate?: string | null }>(s: z.ZodType<T>) =>
  s.refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, {
    message: "Das Ende darf nicht vor dem Beginn liegen.",
    path: ["endDate"],
  });
export const siteCreateSchema = siteRefine(siteBase);
export const siteUpdateSchema = siteRefine(patchable(siteBase).extend({ version, active: z.boolean().optional() }));

export const COLOR_PRESETS = [
  "#c8102e", "#ea580c", "#d97706", "#ca8a04", "#65a30d", "#16a34a", "#0d9488",
  "#0891b2", "#2563eb", "#4f46e5", "#7c3aed", "#c026d3", "#db2777", "#64748b",
];

// --- Abwesenheiten -------------------------------------------------------
const absenceBase = z.object({
  employeeId: id,
  typeId: id,
  startDate: isoDate,
  endDate: isoDate,
  note: optionalText(300),
  /** nur für Fahrzeug-Besitzer: Fahrzeug ist mit abwesend (nicht verfügbar) */
  withVehicle: z.boolean().optional(),
});
const absenceRefine = <T extends { startDate?: string; endDate?: string }>(s: z.ZodType<T>) =>
  s.refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, {
    message: "Das Ende darf nicht vor dem Beginn liegen.",
    path: ["endDate"],
  });
export const absenceCreateSchema = absenceRefine(absenceBase);
/** Mehrere Mitarbeiter auf einmal (z. B. Berufsschul-Block); Fahrzeuge bleiben dabei immer da */
export const absenceBulkSchema = absenceRefine(
  absenceBase.omit({ employeeId: true, withVehicle: true }).extend({
    employeeIds: z.array(id).min(1, "Bitte mindestens einen Mitarbeiter wählen.").max(200),
  }),
);
export const absenceUpdateSchema = absenceRefine(absenceBase.omit({ employeeId: true }).partial().extend({ version }));
export const absenceDeleteSchema = z.object({ version });
/** Einzelne Tage aus einer Abwesenheit herausnehmen (z. B. ein Tag mitten im Urlaub) */
export const absenceRemoveDaysSchema = z
  .object({ version, from: isoDate, to: isoDate })
  .refine((v) => v.from <= v.to, { message: "Das Ende darf nicht vor dem Beginn liegen.", path: ["to"] });
export const versionSchema = z.object({ version });
export const absenceQuerySchema = z.object({ from: isoDate, to: isoDate });

// --- Login eines Mitarbeiters nachträglich anlegen / freischalten ---------
export const employeeLoginSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), username: usernameSchema, password: passwordSchema }),
  z.object({
    action: z.literal("activate"),
    /** optional neues Start-Passwort (muss beim nächsten Login geändert werden) */
    password: passwordSchema.optional(),
  }),
]);

// --- Fahrzeug-Ausfälle (Werkstatt, TÜV …) ---------------------------------
const outageFields = {
  startDate: isoDate,
  endDate: isoDate,
  reason: z.enum(OUTAGE_REASONS),
  note: optionalText(200),
  /** bestehende Einteilung an diesen Tagen entfernen (Besatzung zurück in den Pool) */
  clearPlanning: z.boolean().optional(),
};
const outageRefine = <T extends { startDate: string; endDate: string }>(s: z.ZodType<T>) =>
  s.refine((d) => d.startDate <= d.endDate, { message: "Das Ende darf nicht vor dem Beginn liegen.", path: ["endDate"] });
export const outageCreateSchema = outageRefine(z.object({ vehicleId: id, ...outageFields }));
export const outageUpdateSchema = outageRefine(z.object({ version, ...outageFields }));
export const outageQuerySchema = z.object({ from: isoDate, to: isoDate });

// --- Verteilerbau --------------------------------------------------------
const distributionBase = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen angeben.").max(100),
  orderNumber: optionalText(50),
  startDate: optionalDate,
  endDate: optionalDate,
  dueDate: optionalDate,
  status: z.enum(["PLANNED", "ACTIVE", "DONE"]).default("PLANNED"),
  siteId: id.nullish().or(z.literal("")).transform((v) => (v ? v : null)),
  note: optionalText(1000),
});
const distributionRefine = <T extends { startDate?: string | null; endDate?: string | null }>(s: z.ZodType<T>) =>
  s.refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, { message: "Das Ende darf nicht vor dem Beginn liegen.", path: ["endDate"] });
export const distributionCreateSchema = distributionRefine(distributionBase);
export const distributionUpdateSchema = distributionRefine(patchable(distributionBase).extend({ version }));

// --- Zeichner-Aufträge -----------------------------------------------------
const drawingBase = z.object({
  projectNumber: z.string().trim().min(1, "Bitte die Projekt-Nummer angeben.").max(50),
  title: z.string().trim().min(1, "Bitte angeben, was zu tun ist.").max(300),
  dueDate: optionalDate,
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).default("NORMAL"),
  status: z.enum(["OPEN", "IN_PROGRESS", "DONE"]).default("OPEN"),
  filePath: optionalText(500),
  note: optionalText(1000),
});
export const drawingCreateSchema = drawingBase;
export const drawingUpdateSchema = patchable(drawingBase).extend({ version, active: z.boolean().optional() });
