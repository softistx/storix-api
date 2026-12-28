import type { PlatformLog } from "@softistx/alxia-operators";
import { toObjectId, tryObjectId } from "@softistx/mongo";
import type { Identity } from "@/core/identity";
import type { MemberJoinWiring } from "@/core/members";
import {
  createWorkspace,
  type Plan,
  type Provisioner,
  type WorkspacesMongo,
  workspaceNotFound,
} from "@/core/workspaces";
import { ownerDisabled, ownerNotFound } from "../platform.errors";
import { type WorkspaceListFilter, workspaceFilterOf } from "../utils";

type Doc = Awaited<ReturnType<WorkspacesMongo["db"]["workspaces"]["getById"]>>;

type TenantAction = "create" | "suspend" | "restore" | "setPlan" | "setQuota";

// The workspaces as the platform's operators run them. Every write and its
// entry in the platform log commit or roll back together. Nothing here reads a
// workspace's own database: an operator never gets at its content.
export class PlatformWorkspaces {
  constructor(
    private readonly core: WorkspacesMongo,
    private readonly log: PlatformLog,
    // The operator acting, as the log names them.
    private readonly actor: string,
  ) {}

  // Newest first. The cursor is bound to the filter.
  async list(input: {
    filter: WorkspaceListFilter;
    first: number;
    after: string | null;
  }) {
    const filter = workspaceFilterOf(input.filter);
    const page = await this.core.db.workspaces.paginateByCursor({
      filter,
      limit: input.first,
      after: input.after,
      orderBy: "createdAt",
      direction: "desc",
      // A search is patterns, which JSON would all write as `{}`.
      scope: `platform-workspaces:${JSON.stringify(filter, (_, value) =>
        value instanceof RegExp ? value.source : value,
      )}`,
    });
    return {
      nodes: await this.views(page.items),
      endCursor: page.nextCursor,
      totalCount: () => this.core.db.workspaces.count(filter),
    };
  }

  // One workspace; an unknown or malformed id is not found.
  async get(id: string) {
    if (!tryObjectId(id)) throw workspaceNotFound();
    return this.view(await this.find(id));
  }

  // The workspaces among `ids` that still exist, by id, in two queries.
  async ofMany(ids: readonly string[]) {
    const wanted = ids.flatMap((id) => tryObjectId(id) ?? []);
    const docs = await this.core.db.workspaces.findMany({
      filter: { _id: { $in: wanted } },
    });
    return new Map(
      (await this.views(docs)).map((workspace) => [workspace.id, workspace]),
    );
  }

  // A workspace of its own for an existing account, which becomes its OWNER.
  async create(
    deps: {
      accounts: Identity["accounts"];
      provisioner: Provisioner;
      wiring: MemberJoinWiring;
    },
    input: { slug: string; name: string; ownerEmail: string },
  ) {
    const owner = await deps.accounts.byEmail(input.ownerEmail);
    if (!owner) throw ownerNotFound();
    if (!(await deps.accounts.isActive(owner.accountId))) {
      throw ownerDisabled();
    }
    await this.log.prepare();
    const workspace = await createWorkspace(
      this.core,
      deps.provisioner,
      {
        slug: input.slug,
        name: input.name,
        accountId: owner.accountId,
        recorded: (session, id) =>
          this.log.record(this.event("create", id), { session }),
      },
      deps.wiring,
    );
    return this.view(await this.find(workspace.id));
  }

  // Suspending a suspended workspace keeps its date and logs nothing.
  suspend(id: string) {
    return this.write(id, "suspend", {
      filter: { suspendedAt: null },
      set: { suspendedAt: new Date() },
    });
  }

  restore(id: string) {
    return this.write(id, "restore", {
      filter: { suspendedAt: { $ne: null } },
      set: { suspendedAt: null },
    });
  }

  setPlan(id: string, plan: Plan) {
    return this.write(id, "setPlan", { filter: {}, set: { plan } });
  }

  setQuota(id: string, quotaBytes: number) {
    return this.write(id, "setQuota", { filter: {}, set: { quotaBytes } });
  }

  // Sets fields of one workspace and logs it, in one transaction. The row's
  // `version` is left alone, as a rename does.
  private async write(
    id: string,
    action: TenantAction,
    change: {
      filter: Record<string, unknown>;
      set: Record<string, unknown>;
    },
  ) {
    const _id = tryObjectId(id);
    if (!_id) throw workspaceNotFound();
    await this.log.prepare();
    await this.core.transaction(async (tx) => {
      const session = tx.session;
      if (!session) throw new Error("the platform write has no transaction");
      const done = await tx.db.workspaces.raw.updateOne(
        { _id, ...change.filter },
        { $set: { ...change.set, updatedAt: new Date() } },
        { session },
      );
      if (done.matchedCount > 0) {
        await this.log.record(this.event(action, id), { session });
      }
    });
    return this.view(await this.find(id));
  }

  private event(action: TenantAction, id: string) {
    return {
      actor: this.actor,
      action: `tenant.${action}` as const,
      target: { type: "tenant", id },
      tenantId: id,
    };
  }

  private async find(id: string): Promise<Doc> {
    const doc = await this.core.db.workspaces.findById(id);
    if (!doc) throw workspaceNotFound();
    return doc;
  }

  private async view(doc: Doc) {
    const [view] = await this.views([doc]);
    if (!view) throw workspaceNotFound();
    return view;
  }

  // One count of members for them all, those who left aside.
  private async views(docs: readonly Doc[]) {
    const counted = await this.core.db.members.raw
      .aggregate<{ _id: unknown; count: number }>([
        {
          $match: {
            workspaceId: { $in: docs.map((d) => toObjectId(d.id)) },
            removedAt: null,
          },
        },
        { $group: { _id: "$workspaceId", count: { $sum: 1 } } },
      ])
      .toArray();
    const members = new Map(
      counted.map((group) => [String(group._id), group.count]),
    );
    return docs.map((doc) => ({
      id: doc.id,
      slug: doc.slug,
      name: doc.name,
      status: doc.status.toUpperCase() as Uppercase<Doc["status"]>,
      suspendedAt: doc.suspendedAt,
      plan: doc.plan,
      quotaBytes: doc.quotaBytes,
      usedBytes: doc.usage.bytes,
      memberCount: members.get(doc.id) ?? 0,
      createdAt: doc.createdAt,
    }));
  }
}
