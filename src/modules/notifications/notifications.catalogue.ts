import { defineNotices } from "@softistx/notify";

// The notice types and their defaults: in-app, push (once a device is
// subscribed) and mail are all on until the user turns them off. No type is
// `sensitive`: @softistx/notify never previews such a type, whatever the user
// chose. Previews are off by default, so a locked screen gets a generic title
// until the user allows them.
export const catalogue = defineNotices({
  types: {
    share: { defaults: { mail: true } },
    "role-changed": { defaults: { mail: true } },
    quota: { defaults: { mail: true } },
    drop: { defaults: { mail: true } },
    infected: { defaults: { mail: true } },
  },
});

export type NoticeType = keyof typeof catalogue.types;

export const noticeTypes = Object.keys(catalogue.types) as NoticeType[];
