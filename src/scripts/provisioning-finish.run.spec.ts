import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { toObjectId } from "@softistx/mongo";
import { store, tenancy } from "@/config/tenancy";
import { members } from "@/config/wiring";
import { addMember, membersMongo } from "@/core/members";
import { STUCK_AFTER_MS, workspacesMongo } from "@/core/workspaces";
import { world } from "../../test/workspaces.harness";
import { runProvisioningFinish } from "./provisioning-finish.run";

let spies: { mockRestore: () => void }[] = [];
afterEach(() => {
  for (const spy of spies) spy.mockRestore();
  spies = [];
});

const mongo = () => workspacesMongo(tenancy.core);

// A creation that stopped after its transaction, `age` ago.
async function stuckWorkspace(slug: string, accountId: string, age: number) {
  const doc = await mongo()
    .db.workspaces.as(accountId)
    .create({ slug, name: "Stuck", status: "provisioning" });
  await addMember(membersMongo(tenancy.core), {
    workspaceId: doc.id,
    accountId,
    role: "OWNER",
    actorId: accountId,
  });
  await mongo().db.workspaces.raw.updateOne(
    { _id: toObjectId(doc.id) },
    { $set: { createdAt: new Date(Date.now() - age) } },
  );
  return doc.id;
}

const run = () => runProvisioningFinish(mongo(), store, members);
const statusOf = async (id: string) =>
  (await mongo().db.workspaces.getById(id)).status;

describe("the provisioning-finish script", () => {
  test("opens a stuck workspace, leaves a recent one, then does nothing", async () => {
    const w = await world();
    const user = await w.h.account();
    const { accountId } = user.principal;
    const stuck = await stuckWorkspace(
      w.slug(),
      accountId,
      STUCK_AFTER_MS + 60_000,
    );
    const recent = await stuckWorkspace(w.slug(), accountId, 60_000);

    // The test database is shared: other specs' rows may be counted too, so
    // the run is judged on the two workspaces made here.
    spies.push(spyOn(console, "error").mockImplementation(() => {}));
    await run();
    expect(await statusOf(stuck)).toBe("active");
    expect(await statusOf(recent)).toBe("provisioning");
    const read = await w.send(user, "{ workspace { id myRole } }", {
      workspace: stuck,
    });
    expect(read.data?.["workspace"]).toEqual({ id: stuck, myRole: "OWNER" });
    const before = await mongo().db.workspaces.getById(stuck);

    expect((await run()).summary).toStartWith("finished 0 stuck workspaces, ");
    expect((await mongo().db.workspaces.getById(stuck)).version).toBe(
      before.version,
    );
    await mongo().db.workspaces.hardDelete(recent);
  });

  test("leaves what it cannot finish and exits 1", async () => {
    const w = await world();
    const user = await w.h.account();
    const id = await stuckWorkspace(
      w.slug(),
      user.principal.accountId,
      STUCK_AFTER_MS + 60_000,
    );
    const logged = spyOn(console, "error").mockImplementation(() => {});
    spies.push(logged);
    const down = {
      prepare: () => Promise.reject(new Error("down")),
      activate: () => Promise.reject(new Error("down")),
    };
    const { exitCode, summary } = await runProvisioningFinish(
      mongo(),
      down,
      members,
    );
    expect(exitCode).toBe(1);
    expect(summary).toStartWith("finished 0 stuck workspaces, ");
    expect(logged.mock.calls.flat().join(" ")).toContain(id);
    expect(await statusOf(id)).toBe("provisioning");
    await mongo().db.workspaces.hardDelete(id);
  });
});
