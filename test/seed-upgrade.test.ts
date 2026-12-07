import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, ensureSeed, getConfig, saveConfig } from "../src/lib/db";
import { seedFloor } from "../src/lib/seed";
import type { LocalConfig } from "../src/lib/db";

const oldSeed = { tables: [{ id: "1", name: "1", seats: 2, shape: "square" as const, x: 78, y: 52 }] };

describe("ensureSeed", () => {
  beforeEach(async () => {
    await db.config.clear();
  });

  it("replaces an untouched older seed with the current one", async () => {
    await db.config.put({ key: "floor", value: oldSeed, updatedAt: 0, dirty: 0 } as LocalConfig);
    await ensureSeed();
    expect(await getConfig("floor")).toEqual(seedFloor);
  });

  it("keeps a floor plan that was edited on this device", async () => {
    await saveConfig("floor", oldSeed);
    await ensureSeed();
    expect(await getConfig("floor")).toEqual(oldSeed);
  });

  it("keeps a floor plan that came from the server", async () => {
    await db.config.put({ key: "floor", value: oldSeed, updatedAt: 1_700_000_000_000, dirty: 0 } as LocalConfig);
    await ensureSeed();
    expect(await getConfig("floor")).toEqual(oldSeed);
  });
});
