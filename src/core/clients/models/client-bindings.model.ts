import { defineCollection, id } from "@softistx/mongo";
import { z } from "zod";
import { bindingStatuses, clientScopes, MAX_BINDINGS } from "../scopes";

// A machine client of the identity provider bound to one workspace (plan §3.7).
// It lives in the core database and holds no secret: the client id is public.
export const clientBindings = defineCollection({
  name: "clientBindings",
  schema: z.object({
    _id: id(),
    workspaceId: z.string().min(1),
    clientId: z.string().min(1),
    name: z.string().min(1),
    scopes: z.array(z.enum(clientScopes)),
    // The folder the client's app space starts at, in the workspace database.
    rootFolderId: z.string().min(1),
    // Exact web origins, stored for the public surface.
    allowedOrigins: z.array(z.string()).default([]),
    status: z.enum(bindingStatuses).default("ACTIVE"),
    // One of the workspace's places while the binding is not revoked.
    slot: z
      .number()
      .int()
      .min(0)
      .max(MAX_BINDINGS - 1),
    grantedBy: z.string().min(1),
    grantedAt: z.date(),
    revokedBy: z.string().nullable().default(null),
    revokedAt: z.date().nullable().default(null),
    lastUsedAt: z.date().nullable().default(null),
  }),
  timestamps: true,
  optimisticLock: true,
  actors: { type: z.string() },
  indexes: [
    // At most one binding per workspace and client until it is revoked.
    {
      key: { workspaceId: 1, clientId: 1 },
      unique: true,
      partialFilterExpression: { revokedAt: { $type: "null" } },
      name: "client_bindings_live_unique",
    },
    // And at most as many as there are places, whatever runs at once.
    {
      key: { workspaceId: 1, slot: 1 },
      unique: true,
      partialFilterExpression: { revokedAt: { $type: "null" } },
      name: "client_bindings_slot_unique",
    },
    { key: { workspaceId: 1, _id: 1 }, name: "client_bindings_workspace" },
  ],
});
