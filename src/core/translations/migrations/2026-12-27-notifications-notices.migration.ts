import { removeTexts, upsertTexts } from "@softistx/alxia-i18n";
import { defineMigration } from "@softistx/mongo/migrations";
import { textStore } from "../translations.store";
import { texts } from "./2026-12-27-notifications-notices.texts";

export const notificationsNoticesTexts = defineMigration({
  id: "2026-12-27-notifications-notices",

  async up({ db, session }) {
    await upsertTexts(textStore(db, session), texts);
  },

  async down({ db, session }) {
    await removeTexts(textStore(db, session), texts);
  },
});
