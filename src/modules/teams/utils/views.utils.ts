import type { TeamDoc } from "../models";

// A team as the API says it, its members kept to the current ones.
export function teamView(team: TeamDoc, current: ReadonlySet<string>) {
  const memberIds = team.memberIds
    .map((id) => id.toHexString())
    .filter((id) => current.has(id));
  return {
    id: team.id,
    name: team.name,
    memberIds,
    memberCount: memberIds.length,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
  };
}
