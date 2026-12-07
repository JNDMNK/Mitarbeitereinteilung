import { afterEach, describe, expect, it } from "vitest";
import { berlinHour } from "@/lib/dates";
import { isAllowedEndpoint, parsePushTypes } from "@/lib/push-types";

describe("Push", () => {
  afterEach(() => {
    delete process.env.PUSH_ALLOW_ANY_ENDPOINT;
  });

  it("Stunde in Deutschland (Sommer-/Winterzeit)", () => {
    expect(berlinHour(new Date("2026-12-07T06:46:00Z"))).toBe(7);
    expect(berlinHour(new Date("2026-07-01T16:05:00Z"))).toBe(18);
    expect(berlinHour(new Date("2026-12-07T23:30:00Z"))).toBe(0);
  });

  it("nur bekannte Push-Dienste über https", () => {
    expect(isAllowedEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isAllowedEndpoint("https://web.push.apple.com/QABC")).toBe(true);
    expect(isAllowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(isAllowedEndpoint("https://db5p.notify.windows.com/w/?token=x")).toBe(true);
    expect(isAllowedEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isAllowedEndpoint("https://fcm.googleapis.com:8443/x")).toBe(false);
    expect(isAllowedEndpoint("https://evilgoogleapis.com/x")).toBe(false);
    expect(isAllowedEndpoint("https://192.168.1.10/x")).toBe(false);
    expect(isAllowedEndpoint("https://localhost/x")).toBe(false);
    expect(isAllowedEndpoint("kein link")).toBe(false);
  });

  it("Testschalter erlaubt beliebige Empfänger", () => {
    process.env.PUSH_ALLOW_ANY_ENDPOINT = "1";
    expect(isAllowedEndpoint("https://localhost:9911/x")).toBe(true);
  });

  it("Arten aus Text lesen", () => {
    expect(parsePushTypes("message, daily,unbekannt,,system")).toEqual(["message", "daily", "system"]);
    expect(parsePushTypes(null)).toEqual([]);
  });
});
