import { apiErrors } from "./api-errors";
import { clientGate } from "./client-gate";
import { requireClientHeader } from "./csrf";
import { mutationMarker } from "./mutation-marker";
import { noStore } from "./no-store";

// The graxia plugins of /graphql, in order: no-store first, since `respond`
// skips the plugins after the one that answers.
export const graphqlPlugins = [
  noStore,
  requireClientHeader,
  clientGate,
  mutationMarker,
  apiErrors,
];
