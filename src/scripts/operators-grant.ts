import { operatorsGrant } from "@softistx/alxia-operators";
import { identity } from "../config/auth";
import { closeDatabases } from "../config/db";
import { operatorsOf } from "../config/operators";

// Names the platform's first operator, or changes a role: the console has
// nobody to invite them. The account must already exist (they signed in once).
// Run it without arguments to read its usage.
//
//   bun run operators:grant --email <address>
try {
  const operators = operatorsOf(identity, {});
  await operators.prepare();
  await operators.log.prepare();
  process.exitCode = await operatorsGrant(Bun.argv.slice(2), {
    operators,
    print: console.log,
  });
} finally {
  await closeDatabases();
}
