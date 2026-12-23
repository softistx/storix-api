import { describe, expect, spyOn, test } from "bun:test";
import { failClosed } from "./store.utils";

describe("failClosed", () => {
  test("answers what the store answers", async () => {
    expect(await failClosed(async () => 1)).toBe(1);
  });

  test("refuses when the store errs, logging the kind only", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const failing = failClosed(async () => {
      throw new TypeError("key storix.token:secret");
    });
    await expect(failing).rejects.toMatchObject({
      extensions: { code: "tokens.errors.unavailable" },
    });
    expect(log.mock.calls[0]?.[0]).toBe(
      "storix-api: the token store failed (TypeError)",
    );
    log.mockRestore();
  });

  test("refuses when the store is late", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const late = failClosed(() => new Promise<void>(() => {}), 5);
    await expect(late).rejects.toMatchObject({
      extensions: { code: "tokens.errors.unavailable" },
    });
    log.mockRestore();
  });
});
