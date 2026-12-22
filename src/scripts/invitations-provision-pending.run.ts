export type ProvisionPorts = {
  // The ids of every workspace.
  workspaces: () => Promise<string[]>;
  // The addresses of a workspace's pending invitations.
  pending: (scope: string) => Promise<string[]>;
  provision: (email: string) => Promise<void>;
  dryRun: boolean;
};

// Makes every pending invitee exist at the identity provider, once per
// address, so that the invitations sent before the cut-over can be accepted
// after it. Counts only: an address is never part of the report.
export async function provisionPending({
  workspaces,
  pending,
  provision,
  dryRun,
}: ProvisionPorts) {
  const ids = await workspaces();
  const addresses = new Set<string>();
  for (const id of ids) {
    for (const address of await pending(id)) addresses.add(address);
  }
  const report = {
    workspaces: ids.length,
    pending: addresses.size,
    provisioned: 0,
    failed: 0,
  };
  if (dryRun) return report;

  for (const address of addresses) {
    try {
      await provision(address);
      report.provisioned += 1;
    } catch {
      // The provider adapter has logged why.
      report.failed += 1;
    }
  }
  return report;
}
