import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { bangkokNow } from "@/lib/donation-form";
import { prisma } from "@/lib/prisma";
import { niceMax, previousTotal, totalsByMonth, totalsByYear, yearRange, type YearBasis } from "@/lib/yearly-summary";
import { formatBaht } from "./admin-shell";
import PagedTable from "./paged-table";

const BASIS_LABELS: Record<YearBasis, string> = { fiscal: "ปีงบประมาณ", calendar: "ปีปฏิทิน" };
const CONFIRMED: Prisma.DonationWhereInput = { verificationStatus: { in: ["WAITING_TREASURY_RD", "COMPLETED_RD"] } }; // payment confirmed
const number = (value: number) => value.toLocaleString("th-TH");
const compact = (value: number) => (value >= 1_000_000 ? `${number(value / 1_000_000)} ล้าน` : number(value));

/** Donations of one year (by transfer date): headline numbers, months, purposes, and every year side by side. */
export default async function YearlySection({ requestedYear, basis }: { requestedYear: number; basis: YearBasis }) {
  const today = new Date(`${bangkokNow().date}T00:00:00Z`); // a UTC date, like transfer_date
  const groups = await prisma.donation.groupBy({ by: ["transferDate"], where: CONFIRMED, _sum: { amount: true }, _count: { _all: true } });
  const days = groups.map((group) => ({ date: group.transferDate, count: group._count._all, amount: Number(group._sum.amount ?? 0) }));
  const years = totalsByYear(days, basis, today);
  const current = years.find((row) => row.year === requestedYear) ?? years[0];
  const where = { ...CONFIRMED, transferDate: yearRange(current.year, basis) };
  const [donors, byFund, funds] = await Promise.all([
    prisma.donation.groupBy({ by: ["taxIdHash"], where }),
    prisma.donation.groupBy({ by: ["fundId"], where, _sum: { amount: true }, _count: { _all: true }, orderBy: { _sum: { amount: "desc" } } }),
    prisma.scholarshipFund.findMany({ select: { fundId: true, fundNameTh: true } }),
  ]);
  const months = totalsByMonth(days, current.year, basis);
  const previous = previousTotal(days, current.year, basis, today);
  const change = previous.amount > 0 ? Math.round(((current.amount - previous.amount) / previous.amount) * 100) : null;
  const max = niceMax(Math.max(...months.map((month) => month.amount)));
  const best = months.reduce((top, month) => (month.amount > top.amount ? month : top));
  const fundName = new Map(funds.map((fund) => [fund.fundId, fund.fundNameTh]));
  const href = (year: number | null, by: YearBasis) => `/admin?${new URLSearchParams({ ...(year && { year: String(year) }), ...(by === "calendar" && { by }) })}`;

  return (
    <section className="admin-panel yr" aria-labelledby="yr-title">
      <div className="yr-head">
        <div><h2 id="yr-title">สรุป{BASIS_LABELS[basis]} {current.year}</h2><p className="admin-hint">{basis === "fiscal" ? `1 ต.ค. ${current.year - 1} – 30 ก.ย. ${current.year}` : `1 ม.ค. – 31 ธ.ค. ${current.year}`} · นับตามวันที่โอน เฉพาะรายการที่ยืนยันรับเงินแล้ว</p></div>
        <nav className="yr-basis" aria-label="นับปีแบบ">
          {(Object.keys(BASIS_LABELS) as YearBasis[]).map((key) => <Link key={key} href={href(null, key)} scroll={false} className="ex-chip" aria-current={basis === key ? "page" : undefined}>{BASIS_LABELS[key]}</Link>)}
        </nav>
      </div>

      <dl className="yr-tiles">
        <div>
          <dt>ยอดบริจาค</dt><dd>{formatBaht(current.amount)} <small>บาท</small></dd>
          <p>{change === null ? "ไม่มียอดปีก่อนให้เทียบ" : `${change > 0 ? "▲ เพิ่มขึ้น" : change < 0 ? "▼ ลดลง" : "เท่ากับ"} ${change === 0 ? "" : `${number(Math.abs(change))}% `}${previous.samePeriod ? `${change === 0 ? "" : "จาก"}ช่วงเดียวกันของปีก่อน` : `${change === 0 ? "" : "จาก"}ปีก่อน`}`}</p>
        </div>
        <div><dt>จำนวนรายการ</dt><dd>{number(current.count)} <small>รายการ</small></dd></div>
        <div><dt>ผู้บริจาค</dt><dd>{number(donors.length)} <small>ราย</small></dd></div>
        <div><dt>เฉลี่ยต่อรายการ</dt><dd>{formatBaht(current.count ? current.amount / current.count : 0)} <small>บาท</small></dd></div>
      </dl>

      <div className="yr-grid">
        <figure className="yr-chart" aria-labelledby="yr-chart-title">
          <figcaption id="yr-chart-title">ยอดบริจาครายเดือน (บาท)</figcaption>
          <div className="yr-plot">
            <div className="yr-axis" aria-hidden="true">{[max, max / 2, 0].map((tick) => <span key={tick}>{compact(tick)}</span>)}</div>
            <ul className="yr-bars">
              {months.map((month) => (
                <li key={month.label} tabIndex={0} aria-label={`${month.label} ${month.year}: ${formatBaht(month.amount)} บาท ${number(month.count)} รายการ`}>
                  <span className="yr-bar-area">
                    {month.amount > 0 && <span className="yr-bar" style={{ height: `${(month.amount / max) * 100}%` }}>{month === best && <span className="yr-bar-label">{number(Math.round(month.amount))}</span>}</span>}
                  </span>
                  <span className="yr-month" aria-hidden="true">{month.label}</span>
                  <span className="yr-tip" aria-hidden="true"><strong>{formatBaht(month.amount)} บาท</strong>{month.label} {month.year} · {number(month.count)} รายการ</span>
                </li>
              ))}
            </ul>
          </div>
          {current.count === 0 && <p className="admin-hint">ยังไม่มียอดบริจาคในปีนี้</p>}
        </figure>
        <div>
          <h3 className="yr-sub">แยกตามวัตถุประสงค์</h3>
          {byFund.length === 0 ? <p className="admin-hint">ยังไม่มีรายการ</p> : (
            <PagedTable size={4} className="yr-table" head={<tr><th scope="col">วัตถุประสงค์</th><th scope="col" className="admin-num">รายการ</th><th scope="col" className="admin-num">บาท</th></tr>}
              rows={byFund.map((row) => <tr key={row.fundId}><td>{fundName.get(row.fundId)}</td><td className="admin-num">{number(row._count._all)}</td><td className="admin-num"><strong>{formatBaht(row._sum.amount ?? 0)}</strong></td></tr>)} />
          )}
        </div>
      </div>

      <h3 className="yr-sub">เปรียบเทียบทุกปี</h3>
      <PagedTable size={5} className="yr-table" head={<tr><th scope="col">{BASIS_LABELS[basis]}</th><th scope="col" className="admin-num">จำนวนรายการ</th><th scope="col" className="admin-num">ยอดบริจาค (บาท)</th><th scope="col" className="admin-num">เฉลี่ยต่อรายการ (บาท)</th><th scope="col"><span className="admin-sr-only">เลือกปี</span></th></tr>}
        rows={years.map((row) => (
          <tr key={row.year} className={row.year === current.year ? "yr-current" : undefined}>
            <td><strong>{row.year}</strong></td><td className="admin-num">{number(row.count)}</td><td className="admin-num">{formatBaht(row.amount)}</td><td className="admin-num">{formatBaht(row.count ? row.amount / row.count : 0)}</td>
            <td className="admin-num">{row.year === current.year ? <span className="admin-muted">กำลังแสดง</span> : <Link className="admin-inline-link" href={href(row.year, basis)} scroll={false} aria-label={`ดูสรุปปี ${row.year}`}>ดูสรุป</Link>}</td>
          </tr>
        ))} />
    </section>
  );
}
