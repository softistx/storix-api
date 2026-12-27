import type { Texts } from "@softistx/alxia-i18n";

// The operators' console: its refusals, the suspended workspace and the
// invitation mail.
export const texts: Texts = {
  "platform.errors.not-found": {
    en: "Not found.",
    fr: "Introuvable.",
  },
  "platform.errors.forbidden": {
    en: "Your operator role does not allow this.",
    fr: "Votre rôle d’opérateur ne le permet pas.",
  },
  "platform.errors.already-operator": {
    en: "This person is already an operator.",
    fr: "Cette personne est déjà opérateur.",
  },
  "platform.errors.last-owner": {
    en: "The platform must keep at least one owner.",
    fr: "La plateforme doit garder au moins un propriétaire.",
  },
  "platform.errors.account-not-found": {
    en: "No account has this address.",
    fr: "Aucun compte n’a cette adresse.",
  },
  "platform.errors.account-disabled": {
    en: "This account is disabled.",
    fr: "Ce compte est désactivé.",
  },
  "platform.errors.email-invalid": {
    en: "Enter a valid e-mail address.",
    fr: "Saisissez une adresse e-mail valide.",
  },
  "platform.errors.role-invalid": {
    en: "This role does not exist.",
    fr: "Ce rôle n’existe pas.",
  },
  "platform.errors.email-not-verified": {
    en: "Verify your e-mail address first.",
    fr: "Vérifiez d’abord votre adresse e-mail.",
  },
  "platform.errors.email-mismatch": {
    en: "This invitation was sent to another address.",
    fr: "Cette invitation a été envoyée à une autre adresse.",
  },
  "platform.errors.invitation-invalid": {
    en: "This invitation is invalid or has expired.",
    fr: "Cette invitation n’est pas valide ou a expiré.",
  },
  "platform.errors.invitation-not-pending": {
    en: "This invitation is no longer pending.",
    fr: "Cette invitation n’est plus en attente.",
  },
  "platform.errors.invite-too-soon": {
    en: "Wait {minutes} min before sending this invitation again.",
    fr: "Attendez {minutes} min avant de renvoyer cette invitation.",
  },
  "platform.errors.pending-invitations-limit": {
    en: "Too many invitations are pending. Revoke one first.",
    fr: "Trop d’invitations sont en attente. Annulez-en une d’abord.",
  },
  "platform.errors.accounts-timeout": {
    en: "Accounts could not be checked. Try again.",
    fr: "Les comptes n’ont pas pu être vérifiés. Réessayez.",
  },
  "workspaces.errors.suspended": {
    en: "This workspace is suspended: it can only be read.",
    fr: "Cet espace est suspendu : il est en lecture seule.",
  },
  "platform.mail.invitation.subject": {
    en: "Invitation to run storix",
    fr: "Invitation à administrer storix",
  },
  "platform.mail.invitation.body": {
    en: "You are invited to run the platform with the {role} role. Open this link to accept:",
    fr: "Vous êtes invité à administrer la plateforme avec le rôle {role}. Ouvrez ce lien pour accepter :",
  },
  "platform.mail.role.owner": {
    en: "owner",
    fr: "propriétaire",
  },
  "platform.mail.role.admin": {
    en: "administrator",
    fr: "administrateur",
  },
  "platform.mail.role.viewer": {
    en: "viewer",
    fr: "observateur",
  },
};
