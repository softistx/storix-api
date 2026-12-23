import { defineNotices } from "@softistx/notify";

// The notice types and their defaults: in-app, push (once a device is
// subscribed) and mail are all on until the user turns them off. A sensitive
// type names people and files: a locked screen gets a generic title unless the
// user allows previews.
export const catalogue = defineNotices({
  types: {
    share: { sensitive: true, defaults: { mail: true } },
    "role-changed": { sensitive: true, defaults: { mail: true } },
    quota: { defaults: { mail: true } },
  },
});

export type NoticeType = keyof typeof catalogue.types;

export const noticeTypes = Object.keys(catalogue.types) as NoticeType[];
