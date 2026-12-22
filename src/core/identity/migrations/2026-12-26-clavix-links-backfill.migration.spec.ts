import { afterEach, describe, expect, test } from "bun:test";
import { defineMongo, openMongo } from "@softistx/mongo";
import { migrate } from "@softistx/mongo/migrations";
import { connection } from "../../../config/db";
import { clavixLinks } from "../clavix-links.model";
import { clavixLinksBackfill } from "./2026-12-26-clavix-links-backfill.migration";

const issuer = "https://tenant.example.test";
const before = {
  issuer: Bun.env["CLAVIX_ISSUER"],
  env: Bun.env["NODE_ENV"],
};

function setEnv(name: string, value: string | undefined) {
  if (value === undefined) delete Bun.env[name];
  else Bun.env[name] = value;
}

afterEach(() => {
  setEnv("CLAVIX_ISSUER", before.issuer);
  setEnv("NODE_ENV", before.env);
});

async function database(users: { _id: string; type: string }[]) {
  const name = `identity_spec_${crypto.randomUUID()}`;
  const core = await openMongo(
    defineMongo({
      client: connection.client,
      database: name,
      collections: { clavixLinks },
    }),
  );
  await core.sync();
  const db = connection.client.db(name);
  await db.collection<{ _id: string }>("users").insertMany(users);
  return db;
}

const linksOf = (db: Awaited<ReturnType<typeof database>>) =>
  db
    .collection("clavixLinks")
    .find({}, { projection: { _id: 0 } })
    .sort({ subject: 1 })
    .toArray();

describe("the account links backfill", () => {
  test("links every account under the issuer, once, and touches nothing else", async () => {
    Bun.env["CLAVIX_ISSUER"] = issuer;
    // More than one batch.
    const users = Array.from({ length: 501 }, (_, i) => ({
      _id: `a${String(i).padStart(3, "0")}`,
      type: "user",
    }));
    const db = await database([...users, { _id: "z", type: "service" }]);
    await db.collection("clavixLinks").insertOne({
      issuer,
      subject: "a000",
      accountId: "kept",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const accountsBefore = await db.collection("users").find().toArray();

    await migrate(db, [clavixLinksBackfill]);
    const first = await linksOf(db);
    expect(first).toHaveLength(501);
    expect(first[0]).toMatchObject({ subject: "a000", accountId: "kept" });
    expect(first[500]).toMatchObject({
      issuer,
      subject: "a500",
      accountId: "a500",
    });

    await clavixLinksBackfill.up({ db } as never);
    expect(await linksOf(db)).toEqual(first);
    expect(await db.collection("users").find().toArray()).toEqual(
      accountsBefore,
    );
  });

  test("without an issuer it fails in production and writes nothing elsewhere", async () => {
    delete Bun.env["CLAVIX_ISSUER"];
    const db = await database([{ _id: "a", type: "user" }]);

    await clavixLinksBackfill.up({ db } as never);
    Bun.env["NODE_ENV"] = "production";
    await expect(
      Promise.resolve(clavixLinksBackfill.up({ db } as never)),
    ).rejects.toThrow("CLAVIX_ISSUER is required");
    expect(await linksOf(db)).toEqual([]);
  });
});
