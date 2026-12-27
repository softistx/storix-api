import { describe, expect, test } from "bun:test";
import { BackupUsageError, parseCommand } from "./command";

const id = "0123456789abcdef01234567";

describe("the backup commands", () => {
  test("backup and drill take nothing more", () => {
    expect(parseCommand(["backup"])).toEqual({ name: "backup" });
    expect(parseCommand(["drill"])).toEqual({ name: "drill" });
  });

  test("restore names a part, a destination and maybe a backup", () => {
    expect(parseCommand(["restore", `workspace:${id}`, "copy", "b1"])).toEqual({
      name: "restore",
      part: `workspace:${id}`,
      destination: "copy",
      id: "b1",
    });
    expect(parseCommand(["restore", "files", "/restore"]).name).toBe("restore");
  });

  test.each([
    [[]],
    [["prune"]],
    [["backup", "core"]],
    [["restore", "core"]],
    [["restore", "workspaces", "copy"]],
    [["restore", "workspace:../x", "copy"]],
    [["restore", "core", "copy", "b1", "more"]],
  ])("refuses %j with the usage", (args) => {
    expect(() => parseCommand(args)).toThrow(BackupUsageError);
  });
});
