import { describe, expect, test } from "bun:test";
import { tenancy } from "@/config/tenancy";
import { publicWorld } from "../../../../test/public.harness";
import { ORIGIN_TTL_MS, originLookup } from "./origins.service";

const world = publicWorld();

describe("originLookup", () => {
  test("allows an origin an enabled app lists, for a short while", async () => {
    const app = await world.app();
    const origin = `https://${crypto.randomUUID()}.example`;
    await world.change(app, { allowedOrigins: [origin] });
    let time = 0;
    const allowed = originLookup(() => time);
    expect(await allowed(tenancy.core, "https://evil.example")).toBe(false);
    expect(await allowed(tenancy.core, origin)).toBe(true);
    await world.revokeApp(app);
    expect(await allowed(tenancy.core, origin)).toBe(true);
    time = ORIGIN_TTL_MS + 1;
    expect(await allowed(tenancy.core, origin)).toBe(false);
  });
});
