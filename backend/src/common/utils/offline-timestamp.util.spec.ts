import {
  OFFLINE_CLOCK_SKEW_MS,
  OFFLINE_REPLAY_WINDOW_MS,
  resolveOfflineTimestamp,
} from "./offline-timestamp.util";

describe("resolveOfflineTimestamp", () => {
  const now = new Date("2026-12-15T12:00:00.000Z");

  it("returns now when no value is given", () => {
    expect(resolveOfflineTimestamp(undefined, now)).toBe(now);
    expect(resolveOfflineTimestamp(null, now)).toBe(now);
    expect(resolveOfflineTimestamp("", now)).toBe(now);
  });

  it("keeps a recent past timestamp", () => {
    const at = "2026-12-15T09:30:00.000Z";
    expect(resolveOfflineTimestamp(at, now).toISOString()).toBe(at);
  });

  it("ignores garbage", () => {
    expect(resolveOfflineTimestamp("not-a-date", now)).toBe(now);
  });

  it("ignores a timestamp older than the replay window", () => {
    const at = new Date(now.getTime() - OFFLINE_REPLAY_WINDOW_MS - 1000);
    expect(resolveOfflineTimestamp(at, now)).toBe(now);
  });

  it("ignores a timestamp too far in the future", () => {
    const at = new Date(now.getTime() + OFFLINE_CLOCK_SKEW_MS + 1000);
    expect(resolveOfflineTimestamp(at, now)).toBe(now);
  });

  it("clamps a small future skew to now", () => {
    const at = new Date(now.getTime() + 30_000);
    expect(resolveOfflineTimestamp(at, now)).toBe(now);
  });
});
