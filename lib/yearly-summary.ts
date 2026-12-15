// Yearly totals for the dashboard. Donations count in the year of their transfer date (a DATE, read in UTC).

export type YearBasis = "fiscal" | "calendar";
export type DayTotal = { date: Date; count: number; amount: number };

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];

/** Buddhist-era year. The Thai government fiscal year starts on 1 October of the previous calendar year. */
export const yearOf = (date: Date, basis: YearBasis) => date.getUTCFullYear() + 543 + (basis === "fiscal" && date.getUTCMonth() >= 9 ? 1 : 0);

/** First day of the year (inclusive) and of the next one (exclusive). */
export function yearRange(yearBe: number, basis: YearBasis) {
  const start = (year: number) => new Date(Date.UTC(year - 543 - (basis === "fiscal" ? 1 : 0), basis === "fiscal" ? 9 : 0, 1));
  return { gte: start(yearBe), lt: start(yearBe + 1) };
}

const add = (total: { count: number; amount: number }, day: DayTotal) => ({ count: total.count + day.count, amount: total.amount + day.amount });
const ZERO = { count: 0, amount: 0 };

/** Every year from the first donation to `today`, newest first. */
export function totalsByYear(days: DayTotal[], basis: YearBasis, today: Date) {
  const years = [...days.map((day) => yearOf(day.date, basis)), yearOf(today, basis)];
  const first = Math.min(...years), last = Math.max(...years);
  return Array.from({ length: last - first + 1 }, (_, index) => {
    const year = last - index;
    return { year, ...days.filter((day) => yearOf(day.date, basis) === year).reduce(add, ZERO) };
  });
}

/** Twelve months in the order of the chosen year (a fiscal year runs October to September). */
export function totalsByMonth(days: DayTotal[], yearBe: number, basis: YearBasis) {
  const inYear = days.filter((day) => yearOf(day.date, basis) === yearBe);
  return Array.from({ length: 12 }, (_, index) => {
    const month = basis === "fiscal" ? (index + 9) % 12 : index;
    const calendarYear = basis === "fiscal" && month >= 9 ? yearBe - 1 : yearBe;
    return { label: MONTHS[month], year: calendarYear, ...inYear.filter((day) => day.date.getUTCMonth() === month).reduce(add, ZERO) };
  });
}

/**
 * The previous year's total to compare with. A year still running is compared with the same period
 * (up to the same day last year), not with the whole previous year.
 */
export function previousTotal(days: DayTotal[], yearBe: number, basis: YearBasis, today: Date) {
  const running = yearOf(today, basis) === yearBe;
  const cutoff = new Date(today);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const total = days.filter((day) => yearOf(day.date, basis) === yearBe - 1 && (!running || day.date <= cutoff)).reduce(add, ZERO);
  return { ...total, samePeriod: running };
}

/** A round axis maximum (1, 2, 2.5 or 5 times a power of ten) at or above `value`. */
export function niceMax(value: number) {
  if (value <= 0) return 1000;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((step) => step >= value)!;
}
