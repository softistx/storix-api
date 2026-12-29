import type { BaseContext } from "@softistx/alxia";
import {
  clavixPictureHandler,
  clavixPictureRoute,
} from "@softistx/alxia-clavix/picture";
import type { AccountPictures } from "../../pictures.port";

// GET /media/accounts/:accountId/picture: the account's picture at the identity
// provider, streamed from the API's origin so its address never leaves the
// server. A request `authorize` refuses is answered like a missing picture.
export function accountPictureHandlerRoute<Context extends BaseContext>({
  pictures,
  authorize,
}: {
  pictures: AccountPictures;
  authorize: (accountId: string, ctx: Context) => Promise<boolean>;
}) {
  const handler = clavixPictureHandler<Context>({
    issuer: pictures.issuer,
    ...(pictures.fetch && { fetch: pictures.fetch }),
    machine: {
      // The handler asks for the route's account id.
      user: async (by) => {
        if (!("id" in by)) return null;
        const [user] = await pictures.users([by.id]);
        if (user instanceof Error) throw user;
        return user ?? null;
      },
    },
    authorize: (_, accountId, ctx) => authorize(accountId, ctx),
  });
  return clavixPictureRoute(handler);
}
