import { membersMongo } from "@/core/members";
import type {
  DropEvent,
  InfectedEvent,
  Notify,
  ShareEvent,
  UsageEvent,
} from "@/core/notify";
import { storageOf, workspacesMongo } from "@/core/workspaces";
import { notificationsMongo } from "../models";
import type { NoticeType } from "../notifications.catalogue";
import { levelOf, recipientOf } from "../utils";
import type { NoticeCentre } from "./centre.service";
import { claimLevel } from "./quota.service";
import { administratorsOf, recipientsOfGrant } from "./recipients.service";

export interface NotifierDeps {
  centre: Pick<NoticeCentre, "notify">;
  accounts: {
    byIds(
      ids: readonly string[],
    ): Promise<readonly { accountId: string; name: string }[]>;
  };
  log?: (message: string) => void;
}

type NoticeData = Record<string, string | number>;

// Makes the notices of the events the other modules report (`@/core/notify`);
// @softistx/notify stores them and delivers them by each recipient's
// preferences. It never throws: a notice that fails is logged, and the request
// that caused it stands.
export class Notifier implements Notify {
  readonly #deps: NotifierDeps;

  constructor(deps: NotifierDeps) {
    this.#deps = deps;
  }

  shared(event: ShareEvent): Promise<void> {
    return this.#grant(event, "share");
  }

  roleChanged(event: ShareEvent): Promise<void> {
    return this.#grant(event, "role-changed");
  }

  usage(event: UsageEvent): Promise<void> {
    return this.#guarded(async () => {
      const { scope } = event;
      const workspaceId = scope.tenant.id;
      const storage = await storageOf(workspacesMongo(scope.core), workspaceId);
      if (storage === undefined) return;
      const level = levelOf(storage.usage.bytes, storage.quotaBytes);
      const core = notificationsMongo(scope.core);
      if (!(await claimLevel(core, workspaceId, level))) return;
      const admins = await administratorsOf(
        membersMongo(scope.core),
        workspaceId,
      );
      await this.#send(admins, "quota", workspaceId, {
        workspaceId,
        workspace: scope.tenant.name,
        percent: level,
      });
    });
  }

  dropped(event: DropEvent): Promise<void> {
    return this.#guarded(async () => {
      const { workspaceId, workspace, node } = event;
      await this.#send([event.ownerId], "drop", node.id, {
        workspaceId,
        workspace,
        nodeId: node.id,
        node: node.name,
      });
    });
  }

  infected(event: InfectedEvent): Promise<void> {
    return this.#guarded(async () => {
      const { workspaceId, workspace, node } = event;
      await this.#send([event.ownerId], "infected", node.id, {
        workspaceId,
        workspace,
        nodeId: node.id,
        node: node.name,
      });
    });
  }

  #grant(event: ShareEvent, type: NoticeType): Promise<void> {
    return this.#guarded(async () => {
      const { scope } = event;
      const workspaceId = scope.tenant.id;
      const recipients = await recipientsOfGrant(
        {
          members: membersMongo(scope.core),
          database: scope.mongo,
          workspaceId,
        },
        event,
      );
      if (recipients.length === 0) return;
      const [actor] = await this.#deps.accounts.byIds([event.actorId]);
      await this.#send(recipients, type, event.node.id, {
        workspaceId,
        workspace: scope.tenant.name,
        actorId: event.actorId,
        actor: actor?.name ?? "",
        nodeId: event.node.id,
        node: event.node.name,
        role: event.role,
      });
    });
  }

  // One notice per recipient; one that fails leaves the others.
  async #send(
    accountIds: readonly string[],
    type: NoticeType,
    ref: string,
    data: NoticeData,
  ): Promise<void> {
    await Promise.all(
      accountIds.map((accountId) =>
        this.#guarded(async () => {
          await this.#deps.centre.notify(recipientOf(accountId), {
            type,
            ref,
            data,
          });
        }),
      ),
    );
  }

  async #guarded(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      (this.#deps.log ?? ((text: string) => console.warn(text)))(
        `notification not made: ${String(error)}`,
      );
    }
  }
}
