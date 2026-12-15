import assert from "node:assert/strict";
import test from "node:test";
import { contrast, DEFAULT_CERTIFICATE_DESIGN, parseDesign } from "../lib/certificate-design";
import { niceMax, previousTotal, totalsByMonth, totalsByYear, yearOf, yearRange } from "../lib/yearly-summary";

const day = (date: string, amount: number, count = 1) => ({ date: new Date(`${date}T00:00:00Z`), amount, count });
const DAYS = [day("2025-09-30", 100), day("2025-10-01", 200), day("2025-12-20", 400), day("2026-09-30", 800), day("2026-10-01", 1600, 2), day("2027-01-05", 3200)];
const TODAY = new Date("2027-01-10T00:00:00Z");

test("a fiscal year starts on 1 October, a calendar year on 1 January", () => {
  assert.equal(yearOf(new Date("2026-09-30T00:00:00Z"), "fiscal"), 2569);
  assert.equal(yearOf(new Date("2026-10-01T00:00:00Z"), "fiscal"), 2570);
  assert.equal(yearOf(new Date("2026-10-01T00:00:00Z"), "calendar"), 2569);
  assert.deepEqual(yearRange(2570, "fiscal"), { gte: new Date("2026-10-01T00:00:00Z"), lt: new Date("2027-10-01T00:00:00Z") });
  assert.deepEqual(yearRange(2569, "calendar"), { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2027-01-01T00:00:00Z") });
});

test("totals per year and month", () => {
  assert.deepEqual(totalsByYear(DAYS, "fiscal", TODAY), [{ year: 2570, count: 3, amount: 4800 }, { year: 2569, count: 3, amount: 1400 }, { year: 2568, count: 1, amount: 100 }]);
  assert.deepEqual(totalsByYear([], "fiscal", TODAY), [{ year: 2570, count: 0, amount: 0 }]);
  const months = totalsByMonth(DAYS, 2570, "fiscal");
  assert.deepEqual(months[0], { label: "ต.ค.", year: 2569, count: 2, amount: 1600 });
  assert.deepEqual(months[3], { label: "ม.ค.", year: 2570, count: 1, amount: 3200 });
  assert.equal(totalsByMonth(DAYS, 2569, "calendar")[9].amount, 1600);
});

test("a running year is compared with the same period last year", () => {
  assert.deepEqual(previousTotal(DAYS, 2570, "fiscal", TODAY), { count: 2, amount: 600, samePeriod: true }); // not the 800 of 30 Sep
  assert.deepEqual(previousTotal(DAYS, 2569, "fiscal", TODAY), { count: 1, amount: 100, samePeriod: false });
});

test("axis maximum is round", () => {
  assert.deepEqual([0, 900, 1000, 1001, 22000, 32650].map(niceMax), [1000, 1000, 1000, 2000, 25000, 50000]);
});

test("certificate design form accepts only valid values", () => {
  const form = (changes: Record<string, string> = {}) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ ...DEFAULT_CERTIFICATE_DESIGN, showLogo: "on", backgroundOpacity: "100", ...changes })) data.set(key, String(value));
    return data;
  };
  assert.deepEqual(parseDesign(form()), DEFAULT_CERTIFICATE_DESIGN);
  assert.equal(parseDesign(form({ primaryColor: "red" })), null);
  assert.equal(parseDesign(form({ frameStyle: "toString" })), null);
  assert.equal(parseDesign(form({ backgroundOpacity: "0" })), null);
  assert.ok(Math.abs(contrast("#000000", "#ffffff") - 21) < 0.01);
});
