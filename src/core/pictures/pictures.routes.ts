import type { BaseContext } from "@softistx/alxia";
import {
  type AccountPictures,
  accountPictureHandlerRoute,
  type Principal,
} from "@/core/identity";
import { membersMongo } from "@/core/members";
import { workspacesMongo } from "@/core/workspaces";
import { canSeePicture, type PictureAudience } from "./pictures.authorize";

// The route's context: the viewer and the core database the base gives.
type RouteContext = BaseContext & {
  viewer: Principal | null;
  tenancy: { core: unknown };
};

// Who may ask for an account's picture, on the identity seam's route.
export function accountPictureRoute({
  pictures,
  operators,
}: {
  pictures: AccountPictures;
  operators: PictureAudience["operators"];
}) {
  return accountPictureHandlerRoute<RouteContext>({
    pictures,
    async authorize(accountId, { viewer, tenancy }) {
      try {
        return await canSeePicture(
          {
            members: membersMongo(tenancy.core),
            workspaces: workspacesMongo(tenancy.core),
            operators,
            pictures,
          },
          viewer,
          accountId,
        );
      } catch (error) {
        // Closed by default. By name only: never the account or the address.
        console.warn(
          `account picture not authorized: ${(error as Error).name}`,
        );
        return false;
      }
    },
  });
}
