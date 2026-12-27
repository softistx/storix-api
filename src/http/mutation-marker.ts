import { definePlugin } from "@softistx/graxia";
import { getOperationAST } from "graphql";

// Marks the context of a mutation, so the guards refuse it in a suspended
// workspace while every query still reads (src/core/access/guards.ts).
export const mutationMarker = definePlugin({
  name: "storix-mutation-marker",
  onExecute: ({ args }) => {
    const operation = getOperationAST(args.document, args.operationName);
    if (operation?.operation !== "mutation") return;
    (args.contextValue as { mutating?: boolean }).mutating = true;
  },
});
