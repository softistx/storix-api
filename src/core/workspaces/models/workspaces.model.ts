import { defineCollection, id } from "@softistx/mongo";
import { z } from "zod";

// How a workspace is told apart from an id in the tenant header: a slug is a
// lower-case word, never 24 hexadecimal digits (an ObjectId).
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const isObjectIdLike = (value: string) => /^[0-9a-f]{24}$/.test(value);

// The workspaces, in the core database: the registry of tenants. Each one has
// a database of its own (`MONGO_WORKSPACE_PREFIX` + its id), opened by
// `@softistx/alxia-tenancy`. `status` is the tenancy lifecycle: only an `active`
// workspace answers a request. `quotaBytes` is the storage the workspace may
// hold (default 10 GiB, set by `bun run workspace:quota`) and `usage` its
// counters, kept by `workspaces.usage.ts` (plan §3.9); `settings` are below.
// `suspendedAt` is set by the platform's operators: the workspace is then
// read-only for everyone, and nothing of it is deleted.
// A workspace's picture is a logo (`logoKey`, a key of the `logos` media kind)
// or an icon (`iconName`), never both.
// Actors are account ids.
export const GIB = 1024 ** 3;
export const DEFAULT_QUOTA_BYTES = 10 * GIB;

// The plan a workspace is on: a plain label the platform's operators set. The
// storage it may hold is `quotaBytes`, set apart.
export const PLANS = ["FREE", "TEAM", "BUSINESS"] as const;
export type Plan = (typeof PLANS)[number];

// What a workspace holds, in bytes of distinct blobs (a shared blob once;
// versions and trash count, Q9) and in file nodes. `versionBytes` and
// `trashBytes` are the parts of `bytes` that only versions and the trash hold.
export const usageSchema = z.object({
  bytes: z.number().int().nonnegative().default(0),
  files: z.number().int().nonnegative().default(0),
  versionBytes: z.number().int().nonnegative().default(0),
  trashBytes: z.number().int().nonnegative().default(0),
});

// What an administrator tunes (plan §3.3): how long the trash keeps what it
// holds (`trashDays`) and how many versions a file keeps (`versionsMax`) and
// for how long (`versionsDays`). The retention job (`bun run retention`)
// applies them. A share link lasts `linkMaxDays` at most and needs a password
// when `linkPasswordRequired`. The AI reads files only when `aiEnabled` (off by
// default), at most `aiMonthlyFiles` of them a UTC month.
export const DEFAULT_SETTINGS = {
  trashDays: 30,
  versionsMax: 20,
  versionsDays: 90,
  linkMaxDays: 365,
  linkPasswordRequired: false,
  aiEnabled: false,
  aiMonthlyFiles: 500,
} as const;

export const settingsSchema = z.object({
  trashDays: z.number().int().min(1).max(3650).default(30),
  versionsMax: z.number().int().min(1).max(1000).default(20),
  versionsDays: z.number().int().min(1).max(3650).default(90),
  linkMaxDays: z.number().int().min(1).max(3650).default(365),
  linkPasswordRequired: z.boolean().default(false),
  aiEnabled: z.boolean().default(false),
  aiMonthlyFiles: z.number().int().min(1).max(100_000).default(500),
});

export const workspaces = defineCollection({
  name: "workspaces",
  schema: z.object({
    _id: id(),
    slug: z.string().regex(SLUG_PATTERN),
    name: z.string().min(1).max(100),
    logoKey: z.string().max(200).nullable().default(null),
    iconName: z.string().max(100).nullable().default(null),
    status: z.enum(["provisioning", "active", "archived"]),
    suspendedAt: z.date().nullable().default(null),
    plan: z.enum(PLANS).default("FREE"),
    quotaBytes: z.number().int().positive().default(DEFAULT_QUOTA_BYTES),
    usage: usageSchema.default({
      bytes: 0,
      files: 0,
      versionBytes: 0,
      trashBytes: 0,
    }),
    settings: settingsSchema.default({ ...DEFAULT_SETTINGS }),
  }),
  timestamps: true,
  optimisticLock: true,
  actors: { type: z.string() },
  indexes: [
    { key: { slug: 1 }, unique: true, name: "workspaces_slug_unique" },
    // A logo's read finds the workspace that owns the key.
    {
      key: { logoKey: 1 },
      name: "workspaces_logo_key",
      partialFilterExpression: { logoKey: { $type: "string" } },
    },
  ],
});
