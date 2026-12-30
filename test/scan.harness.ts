import { eicar, type FakeOutcome, fakeScanner } from "@softistx/scan/testing";
import { store } from "@/config/tenancy";
import { storedEvents } from "@/core/audit/audit.harness";
import { filesMongo, type ScansQueue } from "@/modules/files/public";
import type { ScanJob } from "@/queues/scan";

export const SIGNATURE = "Spec-Test-Signature";

const OUTCOMES = {
  clean: { verdict: { status: "clean" } },
  infected: { verdict: { status: "infected", signature: SIGNATURE } },
  unscannable: { verdict: { status: "unscannable", reason: "encrypted" } },
  down: { failure: "UNREACHABLE" },
} satisfies Record<string, unknown>;

export type Outcome = keyof typeof OUTCOMES;

// A `fakeScanner` whose answer the spec sets before each upload, and a `scans`
// queue that only keeps what it was given.
export function scanFakes() {
  let outcome: Outcome = "clean";
  const jobs: ScanJob[] = [];
  const scanner = fakeScanner({
    script: () => OUTCOMES[outcome] as FakeOutcome,
  });
  const queue: ScansQueue = {
    add: async (job) => {
      jobs.push(job);
      return {};
    },
  };
  const answer = (next: Outcome) => {
    outcome = next;
  };
  return { scanner, queue, jobs, answer };
}

// The EICAR bytes as a body; a text of the spec's own when it is named.
export const infectedBody = () => new TextDecoder().decode(eicar());

export const blobOf = async (workspaceId: string, key: string) =>
  filesMongo(await store.databaseOf(workspaceId)).db.blobs.raw.findOne({ key });

export const eventsOf = async (workspaceId: string) =>
  (await storedEvents(workspaceId)).filter((e) =>
    e.action.endsWith("infected"),
  );
