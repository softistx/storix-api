import { Glob } from "bun";

// The identity seam (docs/plan.md §3.11): every module stores `accountId` as
// an opaque string and never imports a janus package. Only the identity port's
// adapter (`src/core/identity/**`) and `src/config/auth.ts` may. This lists
// the files under src/ (specs included) that import `@softistx/janus*`
// elsewhere and fails, naming each.
//
// The same fence holds the identity provider's package: only the adapter and
// `src/config/clavix*.ts` may import `@softistx/alxia-clavix`.
//
//   bun run deps:check
const root = new URL("../..", import.meta.url).pathname;

const allowed = [/^src\/core\/identity\//, /^src\/config\/auth\.ts$/];
const janus =
  /(?:from|import)\s*\(?\s*["']@softistx\/janus(?:-[a-z]+)*(?:\/[^"']*)?["']/;

const clavixAllowed = [
  /^src\/core\/identity\//,
  /^src\/config\/clavix(\.[a-z]+)*\.ts$/,
];
const clavix =
  /(?:from|import)\s*\(?\s*["']@softistx\/alxia-clavix(?:\/[^"']*)?["']/;

const importers = (
  files: Record<string, string>,
  pattern: RegExp,
  seam: RegExp[],
) =>
  Object.entries(files)
    .filter(
      ([file, source]) =>
        pattern.test(source) && !seam.some((inside) => inside.test(file)),
    )
    .map(([file]) => file)
    .sort();

export const janusImporters = (files: Record<string, string>) =>
  importers(files, janus, allowed);

export const clavixImporters = (files: Record<string, string>) =>
  importers(files, clavix, clavixAllowed);

if (import.meta.main) {
  const files: Record<string, string> = {};
  for await (const file of new Glob("src/**/*.ts").scan({ cwd: root })) {
    // Its own spec holds import lines as fixtures.
    if (file === "src/scripts/janus-imports-check.spec.ts") continue;
    files[file] = await Bun.file(`${root}${file}`).text();
  }
  const fences = [
    [janusImporters(files), "a janus package", "src/config/auth.ts"],
    [clavixImporters(files), "alxia-clavix", "src/config/clavix*.ts"],
  ] as const;
  for (const [offenders, name, seam] of fences) {
    if (offenders.length === 0) continue;
    console.error(
      `${offenders.length} file(s) import ${name} outside the identity seam (src/core/identity, ${seam}):\n${offenders.map((f) => `  ${f}`).join("\n")}`,
    );
    process.exitCode = 1;
  }
  if (!process.exitCode) console.log("no identity import outside the seam");
}
