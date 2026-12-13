import { describe, expect, it } from "vitest";
import {
  absenceTypeUpdateSchema,
  absenceUpdateSchema,
  departmentUpdateSchema,
  distributionUpdateSchema,
  employeeUpdateSchema,
  siteUpdateSchema,
  vehicleUpdateSchema,
} from "@/lib/masterdata-schemas";

// Teil-Änderungen (z. B. nur aktiv/inaktiv) dürfen keine Standardwerte einschleusen –
// sonst würden z. B. Standard-Besatzung, Reihenfolge oder Art (Raum) still zurückgesetzt.
describe("Update-Schemas ohne Standardwerte", () => {
  const cases = {
    departmentUpdateSchema: [departmentUpdateSchema, { version: 1, active: false }],
    absenceTypeUpdateSchema: [absenceTypeUpdateSchema, { version: 1, active: false }],
    employeeUpdateSchema: [employeeUpdateSchema, { version: 1, active: false }],
    vehicleUpdateSchema: [vehicleUpdateSchema, { version: 1, active: false }],
    siteUpdateSchema: [siteUpdateSchema, { version: 1, active: false }],
    absenceUpdateSchema: [absenceUpdateSchema, { version: 1 }],
    distributionUpdateSchema: [distributionUpdateSchema, { version: 1 }],
  } as const;
  for (const [name, [schema, input]] of Object.entries(cases)) {
    it(name, () => {
      const out = (schema as { parse: (v: unknown) => Record<string, unknown> }).parse(input);
      expect(Object.keys(out).sort()).toEqual(Object.keys(input).sort());
    });
  }
  it("Fahrzeug: nur TÜV ändern", () => {
    expect(vehicleUpdateSchema.parse({ version: 3, tuevDue: "2028-12-13" })).toEqual({ version: 3, tuevDue: "2028-12-13" });
  });
});
