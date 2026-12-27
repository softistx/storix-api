import type { MongoClient } from "mongodb";
import { CORE_PART, WORKSPACE_ID, WORKSPACE_PART } from "./constants";
import type { BackupEnv } from "./env";

// The names that are a workspace's database: the prefix, then an id. A drill's
// database, a restored copy and any other name are left out.
export const workspaceIdsIn = (names: readonly string[], prefix: string) =>
  names
    .filter((name) => name.startsWith(prefix))
    .map((name) => name.slice(prefix.length))
    .filter((id) => WORKSPACE_ID.test(id))
    .sort();

export const databaseNames = async (client: MongoClient) => {
  const { databases } = await client
    .db()
    .admin()
    .listDatabases({ nameOnly: true });
  return databases.map(({ name }) => name);
};

// A Mongo part's backup name and the database it holds.
export function mongoPartOf(
  part: string,
  env: Pick<BackupEnv, "MONGO_CORE_DATABASE" | "MONGO_WORKSPACE_PREFIX">,
) {
  if (part === CORE_PART) {
    return { name: CORE_PART, database: env.MONGO_CORE_DATABASE };
  }
  const id = part.slice(WORKSPACE_PART.length);
  return {
    name: `workspace-${id}`,
    database: `${env.MONGO_WORKSPACE_PREFIX}${id}`,
  };
}
