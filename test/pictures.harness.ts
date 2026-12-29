import type { ClavixTenantUser } from "@softistx/alxia-clavix/machine";
import { type AccountPictures, clavixPictures } from "@/core/identity";
import { SPEC_ISSUER, specSubject } from "@/core/identity/identity.harness";
import { platformWorld, specLinks } from "./platform.harness";

// What the fake provider's picture host sends.
export const IMAGE = "png-bytes";

export const pictureUrlOf = (subject: string, version = 1) =>
  `${SPEC_ISSUER}/pictures/${subject}-${version}.png`;

const userOf = (subject: string, picture: string | null): ClavixTenantUser => ({
  id: subject,
  email: `${subject}@storix.test`,
  name: subject,
  emailVerified: true,
  active: true,
  createdAt: new Date(0),
  givenName: null,
  familyName: null,
  locale: null,
  picture,
});

// The platform world plus a provider where the accounts given a picture have
// one, the real pictures port over it, and `picture` to ask for one over HTTP.
export async function picturesWorld(
  options: Parameters<typeof platformWorld>[0] = {},
) {
  const urls = new Map<string, string>();
  const provider = { down: false, reads: [] as string[] };
  const w = await platformWorld({
    ...options,
    pictures: ({ identity }): AccountPictures => ({
      ...clavixPictures({
        issuer: SPEC_ISSUER,
        accounts: identity.accounts,
        links: specLinks,
        profiles: {
          user: async (subject) => {
            provider.reads.push(subject);
            if (provider.down) throw new Error("the provider is down");
            return userOf(subject, urls.get(subject) ?? null);
          },
        },
      }),
      fetch: (async () =>
        new Response(IMAGE, {
          headers: { "content-type": "image/png" },
        })) as unknown as typeof fetch,
    }),
  });

  type User = Awaited<ReturnType<typeof w.h.account>>;

  // Gives the user a picture at the provider.
  function givePicture(user: User, version = 1) {
    const subject = specSubject(user.principal.accountId);
    const url = pictureUrlOf(subject, version);
    urls.set(subject, url);
    return url;
  }

  async function withPicture() {
    const user = await w.h.account();
    givePicture(user);
    return user;
  }

  const get = (path: string, headers: Record<string, string> = {}) =>
    w.h.app.fetch(new Request(`http://localhost${path}`, { headers }));
  const picture = (viewer: User | null, accountId: string) =>
    get(`/media/accounts/${accountId}/picture`, viewer?.headers);

  return { ...w, provider, givePicture, withPicture, get, picture };
}
