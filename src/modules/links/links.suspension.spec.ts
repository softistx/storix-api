import { describe, expect, test } from "bun:test";
import {
  LINK_NODES,
  OPEN_LINK,
  SHARE_LINK,
  visitorWorld,
} from "../../../test/links.visitor.harness";
import { setSuspended } from "../../../test/suspension";

const world = visitorWorld();
const SUSPENDED = "workspaces.errors.suspended";
const DROP =
  "mutation($token: String!, $key: String!, $name: String!) { addDroppedFile(token: $token, key: $key, name: $name) { name } }";

async function dropLink() {
  const area = await world.area();
  const { token } = await area.create(area.owner, { mode: "DROP" });
  const grant = await world.open(token);
  const put = () =>
    world.media("", grant, {
      method: "PUT",
      body: "hello",
      headers: { "content-type": "text/plain", "content-length": "5" },
    });
  return { area, token, grant, put };
}

const codeOf = (result: {
  errors?: { extensions?: { code?: string } }[] | undefined;
}) => result.errors?.[0]?.extensions?.code;

describe("the share links of a suspended workspace", () => {
  test("open no new grant, and a held grant still reads", async () => {
    const area = await world.area();
    const { token } = await area.create(area.owner);
    const grant = await world.open(token);
    await setSuspended(area.workspace.id, true);

    const seen = await world.ask(SHARE_LINK, { token });
    expect(seen.errors).toBeUndefined();
    const listed = await world.ask(LINK_NODES, { token }, grant);
    expect(listed.errors).toBeUndefined();
    expect(codeOf(await world.ask(OPEN_LINK, { token }))).toBe(SUSPENDED);

    await setSuspended(area.workspace.id, false);
    expect((await world.ask(OPEN_LINK, { token })).errors).toBeUndefined();
  });

  test("take no upload and register no dropped file", async () => {
    const { area, token, grant, put } = await dropLink();
    const uploaded = await put();
    const { key } = (await uploaded.json()) as { key: string };
    await setSuspended(area.workspace.id, true);

    const refused = await put();
    expect(refused.status).toBe(403);
    expect(await refused.text()).toContain(SUSPENDED);
    const add = () => world.ask(DROP, { token, key, name: "a.txt" }, grant);
    expect(codeOf(await add())).toBe(SUSPENDED);

    await setSuspended(area.workspace.id, false);
    expect((await add()).errors).toBeUndefined();
  });
});
