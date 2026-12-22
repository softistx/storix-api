import { describe, expect, test } from "bun:test";
import type { ClavixLinks } from "../core/identity";
import { importLinks, parseMapping } from "./clavix-links-import.run";

const issuer = "https://tenant.example.test";

const row = (
  externalId: string,
  sub: string,
  status = "CREATED",
  emailVerified = true,
) => JSON.stringify({ externalId, sub, status, emailVerified });

function memoryLinks(start: [string, string][] = []) {
  const held = new Map(start);
  const links: ClavixLinks = {
    find: async ({ subject }) => held.get(subject) ?? null,
    subjectsOf: async (_, accountId) =>
      [...held].flatMap(([subject, id]) => (id === accountId ? [subject] : [])),
    add: async ({ subject }, accountId) => {
      const winner = held.get(subject) ?? accountId;
      held.set(subject, winner);
      return winner;
    },
  };
  return { held, links };
}

const mapping = parseMapping(
  [
    row("a", "s-a"),
    row("b", "s-b", "EXISTING"),
    row("c", "s-c", "EXISTING", false),
    row("gone", "s-gone"),
    row("a", "s-taken"),
    "",
  ].join("\n"),
);

const ports = (links: ClavixLinks, dryRun: boolean) => ({
  issuer,
  links,
  existing: async () => new Set(["a", "b", "c"]),
  dryRun,
});

describe("importing the user mapping", () => {
  test("links the rows that are safe, keeps the links there, reports the rest", async () => {
    const { held, links } = memoryLinks([["s-taken", "b"]]);
    const expected = {
      linked: 2,
      unchanged: 0,
      unknownAccount: ["gone"],
      unverified: ["c"],
      conflicts: ["a"],
    };

    expect(await importLinks(mapping, ports(links, true))).toEqual(expected);
    expect(held.size).toBe(1);
    expect(await importLinks(mapping, ports(links, false))).toEqual(expected);
    expect([...held]).toEqual([
      ["s-taken", "b"],
      ["s-a", "a"],
      ["s-b", "b"],
    ]);
    expect(await importLinks(mapping, ports(links, false))).toEqual({
      ...expected,
      linked: 0,
      unchanged: 2,
    });
  });

  test("a line that is no mapping row is named", () => {
    expect(() => parseMapping(`${row("a", "s")}\n{"sub":"x"}`)).toThrow(
      "line 2 is not a mapping row",
    );
  });
});
