import { afterEach, describe, expect, it } from "vitest";
import { createVerify, generateKeyPairSync } from "node:crypto";
import { CALENDAR_SCOPE, calendarAllowed, delegationJwt, serviceAccount, toEvents } from "./calendar";

afterEach(() => {
  delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  delete process.env.GOOGLE_ALLOWED_DOMAIN;
});

describe("Google Calendar (service account)", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  it("reads the key as plain JSON or base64, and is off without it", () => {
    expect(serviceAccount()).toBeNull();
    const json = JSON.stringify({ client_email: "sa@p.iam.gserviceaccount.com", private_key: pem.replace(/\n/g, "\\n") });
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = json;
    expect(serviceAccount()?.private_key).toBe(pem);
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = Buffer.from(json).toString("base64");
    expect(serviceAccount()?.client_email).toBe("sa@p.iam.gserviceaccount.com");
    process.env.GOOGLE_SERVICE_ACCOUNT_JSON = "{not json";
    expect(serviceAccount()).toBeNull();
  });

  it("signs a JWT that acts as the person, read-only", () => {
    const jwt = delegationJwt({ client_email: "sa@x", private_key: pem }, "prasun@atlasuniversity.edu.in", 1000);
    const [h, c, sig] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(claims).toMatchObject({ iss: "sa@x", sub: "prasun@atlasuniversity.edu.in", scope: CALENDAR_SCOPE, iat: 1000, exp: 4600 });
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
  });

  it("only looks up the university's own accounts when a domain is set", () => {
    process.env.GOOGLE_ALLOWED_DOMAIN = "atlasuniversity.edu.in";
    expect(calendarAllowed("A@AtlasUniversity.edu.in")).toBe(true);
    expect(calendarAllowed("a@gmail.com")).toBe(false);
  });

  it("leaves out cancelled and declined events, and marks all-day ones", () => {
    const out = toEvents([
      { id: "1", summary: "Standup", start: { dateTime: "2026-12-17T10:00:00+05:30" }, end: { dateTime: "2026-12-17T10:15:00+05:30" }, hangoutLink: "https://meet.google.com/x" },
      { id: "2", status: "cancelled", start: { dateTime: "2026-12-17T11:00:00+05:30" }, end: { dateTime: "2026-12-17T12:00:00+05:30" } },
      { id: "3", summary: "Skip", start: { dateTime: "2026-12-17T13:00:00+05:30" }, end: { dateTime: "2026-12-17T14:00:00+05:30" }, attendees: [{ self: true, responseStatus: "declined" }] },
      { id: "4", start: { date: "2026-12-18" }, end: { date: "2026-12-19" } },
    ]);
    expect(out.map((e) => e.id)).toEqual(["1", "4"]);
    expect(out[0]).toMatchObject({ title: "Standup", allDay: false, meet: "https://meet.google.com/x" });
    expect(out[1]).toMatchObject({ title: "(No title)", allDay: true, start: "2026-12-18" });
  });
});
