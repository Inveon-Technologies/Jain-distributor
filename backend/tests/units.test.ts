import { describe, expect, it } from "vitest";
import { looksLikeMobile, mobileKey } from "../src/modules/auth/mobile.js";
import { businessDayRange } from "../src/lib/time.js";
import { pageMeta } from "../src/lib/schemas.js";

describe("mobile numbers", () => {
  it("reduces every common spelling to the last 10 digits", () => {
    for (const v of ["+91 98220 12345", "098220-12345", "9822012345", "(+91) 98220-12345", "91 9822012345"]) {
      expect(mobileKey(v)).toBe("9822012345");
    }
  });

  it("handles empty values", () => {
    expect(mobileKey(null)).toBe("");
    expect(mobileKey(undefined)).toBe("");
    expect(mobileKey("")).toBe("");
  });

  it("tells a mobile number from an email", () => {
    expect(looksLikeMobile("+91 98220 12345")).toBe(true);
    expect(looksLikeMobile("9822012345")).toBe(true);
    expect(looksLikeMobile("admin@jain.com")).toBe(false);
    expect(looksLikeMobile("12")).toBe(false);
    expect(looksLikeMobile("98220abc45")).toBe(false);
  });
});

describe("business day (IST)", () => {
  it("starts at local midnight, i.e. 18:30 UTC the day before", () => {
    const { start, end, date } = businessDayRange("2026-12-01");
    expect(date).toBe("2026-12-01");
    expect(start.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(end.toISOString()).toBe("2026-12-01T18:30:00.000Z");
  });

  it("uses the business date, not the UTC date, for 'today'", () => {
    // 20:00 UTC on 1 Dec is already 01:30 on 2 Dec in India.
    expect(businessDayRange(undefined, new Date("2026-12-01T20:00:00Z")).date).toBe("2026-12-02");
    expect(businessDayRange(undefined, new Date("2026-12-01T10:00:00Z")).date).toBe("2026-12-01");
  });
});

describe("pagination", () => {
  it("computes total pages and never reports zero pages", () => {
    expect(pageMeta(1, 25, 0)).toEqual({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
    expect(pageMeta(2, 25, 51)).toMatchObject({ totalPages: 3 });
  });
});
