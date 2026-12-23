import type { ClavixLinks } from "../core/identity";

export type CheckPorts = {
  issuer: string;
  links: Pick<ClavixLinks, "subjectsOf">;
  // Whether the provider knows the subject; throws when it cannot say.
  known: (subject: string) => Promise<boolean>;
};

// Whether every account can be reached from the provider: it has at least one
// link whose subject the provider knows. Reads only. The report names the
// exceptions by account id, nothing else about them.
export async function checkLinks(
  accountIds: string[],
  { issuer, links, known }: CheckPorts,
) {
  const report = {
    accounts: accountIds.length,
    reachable: 0,
    noLink: [] as string[],
    unknownSubject: [] as string[],
  };

  for (const accountId of accountIds) {
    const subjects = await links.subjectsOf(issuer, accountId);
    if (subjects.length === 0) report.noLink.push(accountId);
    else if (await anyKnown(subjects, known)) report.reachable += 1;
    else report.unknownSubject.push(accountId);
  }
  return report;
}

async function anyKnown(subjects: string[], known: CheckPorts["known"]) {
  for (const subject of subjects) {
    if (await known(subject)) return true;
  }
  return false;
}
