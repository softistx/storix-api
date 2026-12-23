import { ObjectId } from "mongodb";
import { type AuditActor, type Auditor, toEvent } from "@/core/audit";
import { fail } from "@/i18n/fail";
import { decodeCursor } from "@/modules/nodes/public";
import type { UsageDoc } from "./models";

// The apps whose references count in a workspace: binding id to name.
export type AppNames = ReadonlyMap<string, string>;

export const usageView = (doc: UsageDoc, apps: AppNames) => ({
  id: doc.id,
  fileId: doc.fileId.toHexString(),
  appId: doc.app,
  app: apps.get(doc.app) ?? "",
  refType: doc.refType,
  refId: doc.refId,
  label: doc.label,
  url: doc.url,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

export type UsageView = ReturnType<typeof usageView>;

// The events of the usage writes, recorded after each has committed
// (`auditor.record` never throws), on the file they name.
export const recordUsage = (
  done: {
    workspaceId: string;
    actor: AuditActor;
    ip: string | null | undefined;
    auditor: Auditor;
  },
  action: "file.usage.set" | "file.usage.remove",
  file: { id: string; type: string; name: string },
  ref: { refType: string; refId: string },
) =>
  done.auditor.record({
    ...toEvent(done),
    action,
    target: { type: file.type, id: file.id, name: file.name },
    meta: { refType: ref.refType, refId: ref.refId },
  });

// The `_id` an `after` cursor of the list carries (400
// `validation.errors.invalid-cursor`).
export const cursorId = (scope: string, cursor: string): ObjectId => {
  const [id] = decodeCursor(scope, cursor, 1);
  if (!(id instanceof ObjectId)) {
    throw fail("validation.errors.invalid-cursor", {
      status: 400,
      field: "after",
    });
  }
  return id;
};
