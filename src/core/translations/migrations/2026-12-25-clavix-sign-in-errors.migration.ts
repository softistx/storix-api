import { removeTexts, upsertTexts } from "@softistx/alxia-i18n";
import { defineMigration } from "@softistx/mongo/migrations";
import { textStore } from "../translations.store";
import { texts } from "./2026-12-25-clavix-sign-in-errors.texts";

export const clavixSignInErrors = defineMigration({
  id: "2026-12-25-clavix-sign-in-errors",

  async up({ db, session }) {
    await upsertTexts(textStore(db, session), texts);
  },

  async down({ db, session }) {
    await removeTexts(textStore(db, session), texts);
  },
});
