// Datenstruktur der Planungsansicht (Antwort von GET /api/planning)

export type PEmployee = {
  id: string;
  firstName: string;
  lastName: string;
  shortName: string;
  qualification: string;
  departmentId: string;
  phone: string | null;
  active: boolean;
  /** Zeitraum im Betrieb (z. B. Praktikum) */
  availableFrom: string | null;
  availableUntil: string | null;
  /** Arbeitstage (ISO-Wochentage), leer = alle */
  workDays?: string | null;
  /** Führerscheine/Zusatzqualifikationen, kommagetrennt */
  skills?: string;
};
export type PVehicle = {
  id: string;
  /** "VEHICLE" | "ROOM" */
  kind: string;
  licensePlate: string;
  name: string;
  type: string | null;
  seats: number;
  active: boolean;
  sortOrder: number;
  /** Besitzer / Standard-Fahrer laut Stammdaten */
  ownerId: string | null;
  /** Abteilung laut Stammdaten (leer = Abteilung des Besitzers) */
  departmentId: string | null;
  defaultIds: string[];
  /** Fälligkeiten "YYYY-MM-DD" */
  tuevDue?: string | null;
  serviceDue?: string | null;
  /** benötigter Führerschein */
  requiredLicense?: string | null;
  /** Raum zeigt die Verteilungen des Verteilerbaus */
  showDistributions?: boolean;
};
export type PSite = {
  id: string;
  name: string;
  address: string | null;
  customer: string | null;
  orderNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  note: string | null;
  color: string;
  /** zuständiger Meister */
  managerId?: string | null;
  active: boolean;
  /** freier Eintrag aus der Planung */
  adHoc: boolean;
  version?: number;
};
export type PDepartment = { id: string; name: string; color: string; sortOrder: number };
export type PAbsenceType = { id: string; name: string; code: string; color: string };
export type PAbsence = {
  id: string;
  employeeId: string;
  typeId: string;
  startDate: string;
  endDate: string;
  note: string | null;
  /** Besitzer ist mit seinem Fahrzeug abwesend */
  withVehicle: boolean;
};
/** Fahrzeug-Ausfall (Werkstatt, TÜV …) */
export type POutage = { id: string; vehicleId: string; startDate: string; endDate: string; reason: string; note: string | null; version: number };
export type PCrew = { id: string; employeeId: string; sortOrder: number; assignedById: string | null; createdAt: string };
export type PAssignment = {
  id: string;
  siteId: string;
  startMin: number;
  endMin: number;
  note: string | null;
  /** fester Kundentermin */
  fixed?: boolean;
  fixedTimeMin?: number | null;
  fixedNote?: string | null;
  version: number;
  /** wer den Einsatz zuletzt geplant/geändert hat */
  updatedById: string | null;
  updatedAt: string;
  /** vom Mitarbeiter selbst eingetragen, noch nicht bestätigt */
  selfPlanned?: boolean;
};
/** Benutzer, die eingeteilt haben (für Kürzel-Anzeige) */
export type PPlanner = { id: string; initials: string; name: string };
export type PVehicleDay = {
  id: string;
  date: string;
  vehicleId: string;
  note: string | null;
  version: number;
  crew: PCrew[];
  assignments: PAssignment[];
};

/** Meister, dem Baustellen zugeordnet werden können */
export type PManager = { id: string; name: string; shortName: string; color: string | null };
/** Verteilung aus dem Verteilerbau (nur Lesen, für den Verteilerbau-Raum) */
export type PDistribution = {
  id: string;
  name: string;
  orderNumber: string | null;
  startDate: string | null;
  endDate: string | null;
  dueDate: string | null;
  status: string;
};
export type PlanningData = {
  from: string;
  to: string;
  employees: PEmployee[];
  vehicles: PVehicle[];
  sites: PSite[];
  departments: PDepartment[];
  absenceTypes: PAbsenceType[];
  absences: PAbsence[];
  outages: POutage[];
  vehicleDays: PVehicleDay[];
  planners: PPlanner[];
  /** Verteilungen im Bereich – nur geladen, wenn ein Raum sie anzeigt */
  distributions?: PDistribution[];
  /** Meister für die Zuordnung an Baustellen */
  managers?: PManager[];
  settings: { defaultStartMin: number; defaultEndMin: number };
};

/** Antwort aller Planungs-Änderungen */
export type PlanningResult = { ok: true; messages: string[]; warnings: string[] };
