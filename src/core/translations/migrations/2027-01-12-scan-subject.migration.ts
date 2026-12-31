import { upsertTexts } from "@softistx/alxia-i18n";
import { defineMigration } from "@softistx/mongo/migrations";
import { textStore } from "../translations.store";
import { texts as before } from "./2027-01-10-scan.texts";
import { texts } from "./2027-01-12-scan-subject.texts";

// Rewords the subject of the blocked-file mail. `down` puts the earlier text
// back: the code stays in use, so its text is never removed.
export const scanSubjectTexts = defineMigration({
  id: "2027-01-12-scan-subject",
  async up({ db, session }) {
    await upsertTexts(textStore(db, session), texts);
  },
  async down({ db, session }) {
    const former = Object.fromEntries(
      Object.entries(before).filter(([code]) => code in texts),
    );
    await upsertTexts(textStore(db, session), former);
  },
});
