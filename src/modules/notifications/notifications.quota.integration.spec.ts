import { describe, expect, test } from "bun:test";
import { tenancy } from "@/config/tenancy";
import { setQuota, workspacesMongo } from "@/core/workspaces";
import { COPY, filesWorld } from "../../../test/files.harness";
import { setup } from "../../../test/nodes.harness";
import { storedNotices } from "../../../test/notices.harness";
import { ADD_VERSION } from "../../../test/shares.harness";
import { PURGE, TRASH } from "../../../test/trash.harness";

const files = filesWorld();

async function area() {
  const s = await setup(files.ctx.w);
  const root = await s.owner.root();
  const admin = await s.w.join(s.workspace, "ADMIN");
  const member = await s.w.join(s.workspace, "MEMBER");
  return { ...s, root, admin, member };
}

const percents = async (user: { principal: { accountId: string } }) =>
  (await storedNotices(user.principal.accountId))
    .filter((n) => n.type === "quota")
    .map((n) => Number(n.data["percent"]))
    .sort((x, y) => x - y);

describe("the quota alerts on upload", () => {
  test("85 % and 95 % each tell the owner and the admins once, and a member never", async () => {
    const a = await area();
    const quota = 100;
    expect(
      await setQuota(workspacesMongo(tenancy.core), a.workspace.slug, quota),
    ).toBe(true);
    const up = (name: string, size: number) =>
      files.addFile(
        a.workspace.owner,
        a.workspace.id,
        a.root.id,
        name,
        "x".repeat(size),
      );

    await up("small.txt", 50);
    expect(await percents(a.workspace.owner)).toEqual([]);

    await up("big.txt", 35);
    expect(await percents(a.workspace.owner)).toEqual([85]);
    expect(await percents(a.admin.user)).toEqual([85]);
    await up("same.txt", 1);
    expect(await percents(a.workspace.owner)).toEqual([85]);

    await up("full.txt", 9);
    expect(await percents(a.workspace.owner)).toEqual([85, 95]);
    expect(await percents(a.admin.user)).toEqual([85, 95]);
    expect(await percents(a.member.user)).toEqual([]);

    const mails = a.w.h
      .mailsTo(a.admin.user.email)
      .filter((m) => m.subject.startsWith("notifications.mail.quota"));
    expect(mails).toHaveLength(2);
  });

  test("a new version that crosses the threshold tells too", async () => {
    const a = await area();
    await setQuota(workspacesMongo(tenancy.core), a.workspace.slug, 100);
    const file = await files.addFile(
      a.workspace.owner,
      a.workspace.id,
      a.root.id,
      "doc.txt",
      "x".repeat(10),
    );
    expect(await percents(a.workspace.owner)).toEqual([]);
    const up = await files.upload(
      a.workspace.owner,
      a.workspace.id,
      "y".repeat(75),
    );
    const added = await a.w.send(a.workspace.owner, ADD_VERSION, {
      workspace: a.workspace.id,
      variables: { fileId: file.id, key: up.key },
    });
    expect(added.errors).toBeUndefined();
    expect(await percents(a.workspace.owner)).toEqual([85]);
  });

  test("usage that falls under the threshold and rises again tells again", async () => {
    const a = await area();
    await setQuota(workspacesMongo(tenancy.core), a.workspace.slug, 100);
    const up = (name: string, size: number) =>
      files.addFile(
        a.workspace.owner,
        a.workspace.id,
        a.root.id,
        name,
        "x".repeat(size),
      );
    await up("base.txt", 70);
    const lift = await up("lift.txt", 15);
    expect(await percents(a.workspace.owner)).toEqual([85]);

    const trashed = await a.w.send(a.workspace.owner, TRASH, {
      workspace: a.workspace.id,
      variables: { ids: [lift.id] },
    });
    expect(trashed.errors).toBeUndefined();
    // The trash still holds the bytes: only a purge frees them.
    const purged = await a.w.send(a.workspace.owner, PURGE, {
      workspace: a.workspace.id,
      variables: { ids: [lift.id] },
    });
    expect(purged.errors).toBeUndefined();
    await up("again.txt", 15);
    expect(await percents(a.workspace.owner)).toEqual([85, 85]);
  });

  test("a copy shares the blobs, moves no bytes and so tells nothing new", async () => {
    const a = await area();
    await setQuota(workspacesMongo(tenancy.core), a.workspace.slug, 100);
    const file = await files.addFile(
      a.workspace.owner,
      a.workspace.id,
      a.root.id,
      "doc.txt",
      "x".repeat(85),
    );
    expect(await percents(a.workspace.owner)).toEqual([85]);
    const target = await a.owner.folder(a.root.id, "Copies");
    const copied = await a.w.send(a.workspace.owner, COPY, {
      workspace: a.workspace.id,
      variables: { ids: [file.id], parentId: target.id },
    });
    expect(copied.errors).toBeUndefined();
    expect(await percents(a.workspace.owner)).toEqual([85]);
  });
});
