import { beforeAll, describe, expect, test } from "bun:test";
import type { ClavixTenantUser } from "@softistx/alxia-clavix/machine";
import { clavixAccountsHarness } from "./clavix.accounts.harness";
import { clavixPictures, noPictures } from "./clavix.pictures";

const issuer = "https://tenant.example.test";

describe("clavixPictures", () => {
  let store: Awaited<ReturnType<typeof clavixAccountsHarness>>;

  beforeAll(async () => {
    store = await clavixAccountsHarness();
  }, 120_000);

  const port = (pictures: Record<string, string | null>) =>
    clavixPictures({
      issuer,
      accounts: {
        byIds: async (ids) =>
          ids
            .filter((id) => !id.startsWith("gone"))
            .map((accountId) => ({ accountId }) as never),
      },
      links: store.links,
      profiles: {
        user: async (subject) =>
          subject in pictures
            ? ({ picture: pictures[subject] } as ClavixTenantUser)
            : null,
      },
    });

  test("takes the newest linked person who has a picture", async () => {
    for (const subject of ["old", "new", "bare"]) {
      await store.links.add({ issuer, subject }, "acc-1");
      await Bun.sleep(5);
    }
    const [user] = await port({
      old: "old.png",
      new: "new.png",
      bare: null,
    }).users(["acc-1"]);
    expect(user).toEqual({ picture: "new.png" } as ClavixTenantUser);
  });

  test("gives nobody for a gone account, an unlinked one or another issuer's", async () => {
    await store.links.add({ issuer, subject: "g" }, "gone-1");
    await store.links.add(
      { issuer: "https://other.example.test", subject: "o" },
      "acc-2",
    );
    expect(
      await port({ g: "g.png", o: "o.png" }).users([
        "gone-1",
        "acc-2",
        "acc-3",
      ]),
    ).toEqual([null, null, null]);
  });

  test("maps the provider's people to accounts and back", async () => {
    await store.links.add({ issuer, subject: "s-4" }, "acc-4");
    const pictures = port({});
    expect(
      await pictures.accountIdsOf([
        { issuer, subject: "s-4" },
        { issuer: "https://other.example.test", subject: "s-4" },
        { issuer, subject: "nobody" },
      ]),
    ).toEqual(["acc-4", null, null]);
    expect(await pictures.keysOf("acc-4")).toEqual([
      { issuer, subject: "s-4" },
    ]);
  });

  test("without the provider's settings nobody has a picture", async () => {
    expect(await noPictures.users(["a", "b"])).toEqual([null, null]);
    expect(await noPictures.keysOf("a")).toEqual([]);
  });
});
