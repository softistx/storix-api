// The notifications surface: the module, the notice centre and notifier the
// app builds, and the mail sending they need. Everything else in this folder
// is private.
export { notificationsModule, notificationsOnRemoved } from "./module";
export {
  createNoticeCentre,
  type NoticeCentre,
  type NoticeCentreDeps,
  Notifier,
  type NotifierDeps,
} from "./services";
export { mailsHandler, type Translate } from "./utils";
