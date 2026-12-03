import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The Item Master cache, with the database replaced by a counter of how often it was read.
const query = vi.fn();
vi.mock("../src/db/pool.js", () => ({ pool: { query } }));

const { itemMatcher, invalidateItemCatalog } = await import("../src/modules/items/catalog.js");

const rows = (name: string) => ({
  rows: [{ id: "00000000-0000-0000-0000-000000000001", name, marathiName: null, aliases: [], unit: "PCS", packType: "PCS", price: 5 }],
});

describe("item matcher cache", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    query.mockReset();
    invalidateItemCatalog();
  });
  afterEach(() => vi.useRealTimers());

  it("reads the Item Master once and reuses it", async () => {
    query.mockResolvedValue(rows("PARLE G"));
    const a = await itemMatcher();
    const b = await itemMatcher();
    expect(a).toBe(b);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("after the TTL answers from the old index while rebuilding in the background", async () => {
    query.mockResolvedValue(rows("PARLE G"));
    const first = await itemMatcher();
    vi.advanceTimersByTime(6 * 60 * 1000);
    let release!: () => void;
    query.mockImplementationOnce(() => new Promise((r) => (release = () => r(rows("PARLE G NEW")))));
    // Does not wait for the slow reload.
    expect(await itemMatcher()).toBe(first);
    release();
    await vi.waitFor(async () => expect(await itemMatcher()).not.toBe(first));
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("never keeps an index that was loading when an item changed", async () => {
    let release!: () => void;
    query.mockImplementationOnce(() => new Promise((r) => (release = () => r(rows("OLD")))));
    const stale = itemMatcher();
    invalidateItemCatalog();
    query.mockResolvedValue(rows("NEW"));
    const fresh = await itemMatcher();
    release();
    await stale;
    expect(await itemMatcher()).toBe(fresh);
  });
});
