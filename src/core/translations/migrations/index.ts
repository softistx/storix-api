import { authValidationErrors } from "./2026-11-13-auth-validation-errors.migration";
import { identityErrors } from "./2026-11-14-identity-errors.migration";
import { workspacesErrors } from "./2026-11-14-workspaces-errors.migration";
import { invitationsErrors } from "./2026-11-15-invitations-errors.migration";
import { teamsErrors } from "./2026-11-15-teams-errors.migration";
import { nodesErrors } from "./2026-11-16-nodes-errors.migration";
import { storageErrors } from "./2026-11-16-storage-errors.migration";
import { filesErrors } from "./2026-11-17-files-errors.migration";
import { filesCopyErrors } from "./2026-11-18-files-copy-errors.migration";
import { quotasErrors } from "./2026-11-19-quotas-errors.migration";
import { filesFocalErrors } from "./2026-11-20-files-focal-errors.migration";
import { versionsErrors } from "./2026-11-21-versions-errors.migration";
import { trashErrors } from "./2026-11-21-versions-trash-errors.migration";
import { invitationsStatesErrors } from "./2026-11-22-invitations-states-errors.migration";
import { accountSecurityErrors } from "./2026-11-23-account-security-errors.migration";
import { sharesErrors } from "./2026-11-24-shares-errors.migration";
import { notificationsErrors } from "./2026-11-25-notifications-errors.migration";
import { notificationsMail } from "./2026-11-25-notifications-mail.migration";
import { invitationsWrongAddressErrors } from "./2026-12-24-invitations-wrong-address-errors.migration";
import { clavixSignInErrors } from "./2026-12-25-clavix-sign-in-errors.migration";
import { notificationsNoticesTexts } from "./2026-12-27-notifications-notices.migration";
import { searchErrorTexts } from "./2026-12-29-search-errors.migration";
import { linkErrorTexts } from "./2026-12-30-links-errors.migration";
import { linkVisitorErrorTexts } from "./2026-12-31-links-visitor-errors.migration";
import { linkDropTexts } from "./2027-01-01-links-drop.migration";
import { clientAppsErrorTexts } from "./2027-01-02-client-apps-errors.migration";
import { tokensErrorTexts } from "./2027-01-03-tokens-errors.migration";
import { publicErrorTexts } from "./2027-01-04-public-errors.migration";
import { usagesErrorTexts } from "./2027-01-05-usages-errors.migration";
import { aiErrorTexts } from "./2027-01-06-ai-errors.migration";
import { platformTexts } from "./2027-01-08-platform.migration";
import { workspacesIconTexts } from "./2027-01-09-workspaces-icon.migration";
import { scanTexts } from "./2027-01-10-scan.migration";
import { scanSubjectTexts } from "./2027-01-12-scan-subject.migration";

// The core database's migrations, in order. The list only grows at its end; an
// id is permanent. `db:migrate` applies them (src/scripts/db-migrate.ts).
export const translationMigrations = [
  authValidationErrors,
  identityErrors,
  workspacesErrors,
  invitationsErrors,
  teamsErrors,
  nodesErrors,
  storageErrors,
  filesErrors,
  filesCopyErrors,
  quotasErrors,
  filesFocalErrors,
  versionsErrors,
  trashErrors,
  invitationsStatesErrors,
  accountSecurityErrors,
  sharesErrors,
  notificationsErrors,
  notificationsMail,
  invitationsWrongAddressErrors,
  clavixSignInErrors,
  notificationsNoticesTexts,
  searchErrorTexts,
  linkErrorTexts,
  linkVisitorErrorTexts,
  linkDropTexts,
  clientAppsErrorTexts,
  tokensErrorTexts,
  publicErrorTexts,
  usagesErrorTexts,
  aiErrorTexts,
  platformTexts,
  workspacesIconTexts,
  scanTexts,
  scanSubjectTexts,
];
