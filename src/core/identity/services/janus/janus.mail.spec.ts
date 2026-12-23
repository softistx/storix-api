import { expect, test } from "bun:test";
import { mailLinks } from "./janus.mail";

test("a security notice links the UI's settings page", () => {
  const links = mailLinks("https://storix.test");

  expect(links.secureAccount()).toBe("https://storix.test/settings");
});
