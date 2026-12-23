import { printSchemaWithDirectives } from "@graphql-tools/utils";
import { lexicographicSortSchema } from "graphql";

// Writes the schema of /public/graphql, the small surface a consumer's page
// calls with a scoped token, to schema.public.graphql at the repository root.
// With --check, writes nothing and exits 1 when it is stale, which `bun run
// verify` runs. As in schema-print.ts, a placeholder stands in for MONGO_URI.
Bun.env["MONGO_URI"] ??= "mongodb://placeholder.invalid:27017";
const { publicSchema } = await import("@/modules/public-surface/public.schema");

const path = `${import.meta.dir}/../../schema.public.graphql`;
const printed = `${printSchemaWithDirectives(lexicographicSortSchema(publicSchema))}\n`;

if (process.argv.includes("--check")) {
  const file = Bun.file(path);
  const current = (await file.exists()) ? await file.text() : "";
  if (current !== printed) {
    console.error(
      "schema.public.graphql is stale: run `bun run schema:public:print` and commit it",
    );
    process.exit(1);
  }
} else {
  await Bun.write(path, printed);
}
