import { describe, expect, spyOn, test } from "bun:test";
import type { MediaBucket } from "@softistx/alxia-media";
import { assertLogoStored, dropLogo, logoPrefix } from "./logos.utils";

const KEY = "0b0f4f0e-9c57-4d0e-8a57-1d9d9d6b2f10";
const bucket = (parts: object) => parts as unknown as MediaBucket;
const refusal = (code: string) =>
  expect.objectContaining({ extensions: expect.objectContaining({ code }) });

describe("logo objects", () => {
  test("lie under the workspace's logos folder", async () => {
    const asked: string[] = [];
    const found = bucket({
      open: async ({ key }: { key: string }) => {
        asked.push(key);
        return { stream: new ReadableStream() };
      },
    });
    await assertLogoStored(found, "w1", KEY);
    expect(asked).toEqual([`${logoPrefix("w1")}${KEY}`]);
    expect(logoPrefix("w1")).toBe("workspaces/w1/logos/");
  });

  test("a missing object, no bucket and a failing one are refused", async () => {
    const missing = bucket({ open: async () => undefined });
    await expect(assertLogoStored(missing, "w1", KEY)).rejects.toEqual(
      refusal("workspaces.errors.logo-not-found"),
    );
    const failing = bucket({
      open: async () => {
        throw new Error("down");
      },
    });
    for (const none of [undefined, failing]) {
      await expect(assertLogoStored(none, "w1", KEY)).rejects.toEqual(
        refusal("storage.errors.unavailable"),
      );
    }
  });

  test("a failed deletion is logged, never thrown", async () => {
    const log = spyOn(console, "error").mockImplementation(() => {});
    const failing = bucket({
      delete: async () => {
        throw new Error("down");
      },
    });
    await dropLogo(failing, "w1", KEY);
    await dropLogo(undefined, "w1", KEY);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
