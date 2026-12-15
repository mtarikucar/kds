import {
  MIN_LINE_CENTS,
  MONTHLY_ROLL_FORWARD_THRESHOLD_DAYS,
  nextAnniversary,
  nextBoundary,
  nextMonthlyAnniversary,
  normalizeInterval,
  previousBoundary,
  previousMonthlyAnniversary,
  prorate,
} from "./anniversary";

const utc = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("anniversary — monthly boundaries", () => {
  it("steps one calendar month from the anchor", () => {
    expect(iso(nextMonthlyAnniversary(utc("2026-03-10"), utc("2026-03-10")))).toBe(
      "2026-04-10",
    );
    expect(iso(nextMonthlyAnniversary(utc("2026-03-10"), utc("2026-04-09")))).toBe(
      "2026-04-10",
    );
    expect(iso(previousMonthlyAnniversary(utc("2026-03-10"), utc("2026-04-09")))).toBe(
      "2026-03-10",
    );
    expect(iso(previousMonthlyAnniversary(utc("2026-03-10"), utc("2026-04-10")))).toBe(
      "2026-04-10",
    );
  });

  it("crosses the year end", () => {
    expect(iso(nextMonthlyAnniversary(utc("2026-01-15"), utc("2026-12-20")))).toBe(
      "2027-01-15",
    );
    expect(iso(previousMonthlyAnniversary(utc("2026-01-15"), utc("2027-01-03")))).toBe(
      "2026-12-15",
    );
  });

  it("clamps a 31st anchor to the month end and returns to the 31st", () => {
    const anchor = utc("2026-01-31");
    expect(iso(nextMonthlyAnniversary(anchor, utc("2026-01-31")))).toBe("2026-02-28");
    expect(iso(nextMonthlyAnniversary(anchor, utc("2026-02-28")))).toBe("2026-03-31");
    expect(iso(nextMonthlyAnniversary(anchor, utc("2026-03-31")))).toBe("2026-04-30");
    expect(iso(nextMonthlyAnniversary(anchor, utc("2026-04-30")))).toBe("2026-05-31");
    // Inside a short month the boundary is that month's last day.
    expect(iso(previousMonthlyAnniversary(anchor, utc("2026-03-15")))).toBe(
      "2026-02-28",
    );
  });

  it("handles 29 and 30 anchors through February, leap and common years", () => {
    expect(iso(nextMonthlyAnniversary(utc("2027-01-29"), utc("2027-02-01")))).toBe(
      "2027-02-28",
    );
    expect(iso(nextMonthlyAnniversary(utc("2028-01-29"), utc("2028-02-01")))).toBe(
      "2028-02-29",
    );
    expect(iso(nextMonthlyAnniversary(utc("2026-01-30"), utc("2026-02-28")))).toBe(
      "2026-03-30",
    );
    expect(iso(nextMonthlyAnniversary(utc("2028-02-29"), utc("2028-03-01")))).toBe(
      "2028-03-29",
    );
  });

  it("every yearly anniversary is also a monthly one", () => {
    for (const a of ["2026-01-31", "2028-02-29", "2026-07-15"]) {
      const anchor = utc(a);
      let from = utc("2027-01-01");
      for (let i = 0; i < 3; i++) {
        const yearly = nextAnniversary(anchor, from);
        let m = nextMonthlyAnniversary(anchor, from);
        while (m < yearly) m = nextMonthlyAnniversary(anchor, m);
        expect(iso(m)).toBe(iso(yearly));
        from = yearly;
      }
    }
  });

  it("nextBoundary/previousBoundary dispatch on the interval", () => {
    const anchor = utc("2026-03-10");
    const from = utc("2026-05-01");
    expect(iso(nextBoundary(anchor, from))).toBe("2027-03-10");
    expect(iso(nextBoundary(anchor, from, "annual"))).toBe("2027-03-10");
    expect(iso(nextBoundary(anchor, from, "monthly"))).toBe("2026-05-10");
    expect(iso(previousBoundary(anchor, from, "monthly"))).toBe("2026-04-10");
    expect(iso(previousBoundary(anchor, from, "annual"))).toBe("2026-03-10");
  });

  it("normalizeInterval treats everything but 'monthly' as annual", () => {
    expect(normalizeInterval("monthly")).toBe("monthly");
    expect(normalizeInterval("annual")).toBe("annual");
    expect(normalizeInterval(undefined)).toBe("annual");
    expect(normalizeInterval("weekly")).toBe("annual");
  });
});

describe("prorate — monthly", () => {
  const monthly = 49_000; // 490 TL

  it("a first purchase is a whole month at the monthly price", () => {
    const r = prorate({
      annualPriceCents: monthly,
      anchorAt: null,
      now: utc("2026-03-10"),
      tz: "UTC",
      interval: "monthly",
    });
    expect(r.interval).toBe("monthly");
    expect(r.mode).toBe("full");
    expect(r.unitCents).toBe(monthly);
    expect(r.cycleDays).toBe(31); // 10 Mar → 10 Apr
    expect(iso(r.periodEnd)).toBe("2026-04-10");
  });

  it("a renewal priced on the boundary is a whole month", () => {
    const r = prorate({
      annualPriceCents: monthly,
      anchorAt: utc("2026-01-31"),
      now: utc("2026-02-28"),
      tz: "UTC",
      interval: "monthly",
    });
    expect(r.mode).toBe("full");
    expect(r.unitCents).toBe(monthly);
    expect(r.cycleDays).toBe(31); // 28 Feb → 31 Mar
    expect(iso(r.periodEnd)).toBe("2026-03-31");
  });

  it("a mid-month addition is prorated to the next MONTHLY anniversary", () => {
    // Anchor 10 Mar; buying on 20 Apr leaves 20 of the 30 days to 10 May.
    const r = prorate({
      annualPriceCents: 30_000,
      anchorAt: utc("2026-03-10"),
      now: utc("2026-04-20"),
      tz: "UTC",
      interval: "monthly",
    });
    expect(r.mode).toBe("prorated");
    expect(r.remainingDays).toBe(20);
    expect(r.cycleDays).toBe(30);
    expect(r.unitCents).toBe(20_000);
    expect(iso(r.periodEnd)).toBe("2026-05-10");
  });

  it("rolls into the following month inside the monthly threshold", () => {
    // 3 days before 10 May: remainder of this month + all of next.
    const r = prorate({
      annualPriceCents: 30_000,
      anchorAt: utc("2026-03-10"),
      now: utc("2026-05-07"),
      tz: "UTC",
      interval: "monthly",
    });
    expect(r.remainingDays).toBe(MONTHLY_ROLL_FORWARD_THRESHOLD_DAYS);
    expect(r.mode).toBe("rollForward");
    expect(r.unitCents).toBe(Math.round((30_000 * 3) / 30) + 30_000);
    expect(iso(r.periodEnd)).toBe("2026-06-10");
    expect(r.billedDays).toBe(3 + 31);
  });

  it("does not use the 14-day yearly threshold for monthly", () => {
    const r = prorate({
      annualPriceCents: 30_000,
      anchorAt: utc("2026-03-10"),
      now: utc("2026-04-30"), // 10 days left
      tz: "UTC",
      interval: "monthly",
    });
    expect(r.mode).toBe("prorated");
  });

  it("keeps the ₺1 floor and quantity multiplication", () => {
    const r = prorate({
      annualPriceCents: 1_000,
      anchorAt: utc("2026-03-10"),
      now: utc("2026-04-05"), // 5 of 31 days → 161 kuruş
      tz: "UTC",
      interval: "monthly",
      quantity: 3,
    });
    expect(r.unitCents).toBeGreaterThanOrEqual(MIN_LINE_CENTS);
    expect(r.subtotalCents).toBe(r.unitCents * 3);
  });

  it("annual stays the default", () => {
    const r = prorate({
      annualPriceCents: 490_000,
      anchorAt: null,
      now: utc("2026-03-10"),
      tz: "UTC",
    });
    expect(r.interval).toBe("annual");
    expect(iso(r.periodEnd)).toBe("2027-03-10");
  });
});
