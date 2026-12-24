import { describe, it, expect } from "vitest";
import { TableStatus, type Table } from "../../types";
import {
  groupByArea,
  matchesFilter,
  minutesSince,
  tableTone,
} from "./tableBoard";

const none = { orders: 0, waiter: 0, bill: 0 };
const table = (number: string, extra: Partial<Table> = {}) =>
  ({
    id: number,
    number,
    capacity: 4,
    status: TableStatus.AVAILABLE,
    ...extra,
  }) as Table;

describe("tableTone", () => {
  it("puts a guest order that waits for approval first, whatever the status", () => {
    expect(tableTone(table("1"), { ...none, orders: 1 })).toBe("approval");
    expect(
      tableTone(table("1", { status: TableStatus.OCCUPIED }), {
        ...none,
        orders: 1,
        bill: 1,
      }),
    ).toBe("approval");
  });
  it("shows a bill request only while the table is occupied", () => {
    expect(
      tableTone(table("1", { status: TableStatus.OCCUPIED }), {
        ...none,
        bill: 1,
      }),
    ).toBe("bill");
    expect(tableTone(table("1"), { ...none, bill: 1 })).toBe("empty");
  });
  it("falls back to the status", () => {
    expect(tableTone(table("1", { status: TableStatus.OCCUPIED }), none)).toBe(
      "open",
    );
    expect(tableTone(table("1", { status: TableStatus.RESERVED }), none)).toBe(
      "reserved",
    );
  });
});

describe("matchesFilter", () => {
  it("counts a table asking for the bill as open too", () => {
    const t = table("1", { status: TableStatus.OCCUPIED });
    expect(matchesFilter("open", t, "bill")).toBe(true);
    expect(matchesFilter("bill", t, "bill")).toBe(true);
    expect(matchesFilter("empty", t, "bill")).toBe(false);
  });
});

describe("groupByArea", () => {
  it("follows the order of the areas and keeps the order of the tables", () => {
    const garden = { id: "z2", name: "Bahçe", sortOrder: 2 };
    const hall = { id: "z1", name: "Salon", sortOrder: 1 };
    const areas = groupByArea([
      table("1"),
      table("2", { zone: garden }),
      table("3", { zone: hall }),
      table("4", { section: "Teras" }),
      table("10", { zone: hall }),
    ]);
    expect(areas.map((a) => [a.name, a.tables.map((t) => t.number)])).toEqual([
      ["Salon", ["3", "10"]],
      ["Bahçe", ["2"]],
      ["Teras", ["4"]],
      [null, ["1"]],
    ]);
  });
});

it("minutesSince never goes below zero", () => {
  const now = Date.parse("2026-12-24T10:00:30Z");
  expect(minutesSince("2026-12-24T09:18:00Z", now)).toBe(42);
  expect(minutesSince("2026-12-24T10:05:00Z", now)).toBe(0);
});
