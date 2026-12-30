# Roadmap: storix-api

What a user gets, in order. An entry moves Next, Now, Shipped as its effort starts and lands in `develop`.

## Now

- **Antivirus**: uploads are scanned for known threats; an infected file is refused, one the scanner could not check yet is kept from everyone but its uploader, and a threat found later blocks the file and tells its owner. ([issue](https://github.com/softistx/storix-api/issues/299))

- **People's photos**: wherever storix names a person (members, owners of files and folders, the audit log, the console's operators), their photo can be shown to those who share a workspace with them, and among operators. ([issue](https://github.com/softistx/storix-api/issues/296))
- **Backup kept on the server**: whoever runs storix gets a nightly encrypted backup of the databases and the files on the server itself, with a drill that reads it back and a restore that never writes over live data. It does not replace an offsite copy. ([issue](https://github.com/softistx/storix-api/issues/290))
- **Platform console**: the people who run storix get operator accounts (owner, admin, viewer) to create, suspend and restore workspaces, set their plan and quota, and read a log of what operators did. An operator does not see a workspace's files or its people's data. A suspended workspace is read-only and nothing is deleted. The API comes first, then the console's screens. ([issue](https://github.com/softistx/storix-api/issues/284))

## Next

- **E8 Release**: v1 is not declared yet. The deploy stack and the end-to-end run on the real stack are in place. ([issue](https://github.com/softistx/storix-api/issues/20))

## Later

- Files larger than one request (resumable upload).
- Office documents previewed as PDF; video posters and thumbnails.
- Animated images and audio waveforms as previews.
- Custom crop presets; webhooks; live updates; moving very large folders.

## Not planned

- Desktop sync, billing, offline mode, collaborative editing.
- Office-document conversion and video transcoding in v1.

## Shipped

- **Workspace icon**: a workspace's owners and admins give it a logo or an icon, which its members see to tell their workspaces apart. ([issue](https://github.com/softistx/storix-api/issues/288))
- **AI tags and OCR**: a workspace can have its pictures and scanned PDFs tagged and read by an AI, and found by search. Off until a provider is configured and the workspace turns it on. ([issue](https://github.com/softistx/storix-api/issues/47))
- **Search in the content of files**: find a file by the words inside it, text and code files, and the text layer of PDFs. ([issue](https://github.com/softistx/storix-api/issues/46))
- **E7 For integrators**: machine clients of the identity provider bound to a workspace, short-lived scoped tokens for the widget, and where each file is used. ([issue](https://github.com/softistx/storix-api/issues/19))
- **Client apps**: a workspace admin binds a consumer's machine client to the workspace, with scopes and a folder of its own; the client then manages files there through the same API, without any key stored by storix. ([issue](https://github.com/softistx/storix-api/issues/48))
- **Scoped tokens**: a consumer's server hands its pages a token limited to one folder, one origin, reading or uploading, for an hour at most, and can end it; disabling the app or removing an origin ends them too. ([issue](https://github.com/softistx/storix-api/issues/49))
- **Public surface**: a consumer's page calls storix from its own origin with such a token: it lists, searches and previews the folder, and with an upload token adds files and folders within the token's limits. ([issue](https://github.com/softistx/storix-api/issues/50))
- **E5 Share links**: a link with an expiry and a password, to read or download, which can be revoked. Members can make and revoke links, and visitors open them without an account. A folder can also take a drop link, through which anyone who has it sends files without seeing the folder, within a number of files, a size and types the owner sets; the owner is told once per visit. ([issue](https://github.com/softistx/storix-api/issues/17))
- **Catch-up December 2026**: sign in through the shared identity provider, notifications in the app, by mail and by Web Push with a choice per type and channel, search that finds words anywhere in a name, and up-to-date dependencies. ([issue](https://github.com/softistx/storix-api/issues/235))
- **Where a file is used**: a consumer records which of its pages or records holds a file; trashing a used file then asks for a confirmation. ([issue](https://github.com/softistx/storix-api/issues/51))
- **Search by name and tags**: find any file or folder you can read by parts of its name or of its tags, in any order, accents aside, with filters by kind, tags, folder, owner and date. ([issue](https://github.com/softistx/storix-api/issues/45))
- **E4 Sharing**: share a file or a folder with people and teams as viewer or editor, with effective roles worked out for each member, a shared-with-me list and a shared-by-me list, and notifications when something is shared. ([issue](https://github.com/softistx/storix-api/issues/16))
- **Conventions alignment**: the code laid out by role in every module, batched field reads (no per-row queries on file versions or workspace settings), shorter functions and stricter lint guards, with no change to the API's behaviour. ([issue](https://github.com/softistx/storix-api/issues/158))
- **E3 Versions and trash**: earlier versions of a file are kept (the newest 20, or 90 days) and can be listed, restored as a new version and deleted. Deleted files and folders go to a trash for 30 days, from which they can be restored (with a "name (1)" suffix if the name is taken), purged, or the trash emptied. Admins manage the workspace's trash, and the trash counts toward the quota. ([issue](https://github.com/softistx/storix-api/issues/15))
- **E2 Files and folders**: each member has a private "My files", with nested folders that can be created, renamed and moved (up to 16 levels deep), uploaded files recorded in them (two on a name keep both, or refuse), files and folders copied (a copy of a file adds no stored object), files tagged and given free metadata, and a folder listed by type, tag and name, sorted by name, date, size or kind. Moves, copies and the like take up to 100 items at once and apply all or nothing. A workspace has a storage quota (10 GiB by default) that refuses an upload before it is read, and a `storage` query shows what is used. Files can be starred as favourites, and the files a member uploaded or opened lately are listed (200 kept). Pictures (JPEG, PNG, WebP) and PDFs get a 320 px thumbnail and a 1600 px preview made in the background by a worker, `PROCESSING` until ready; a corrupt picture ends `FAILED` and stays downloadable. A picture also gets four crops (square, portrait, story, landscape) centred on a focal point that can be moved, the worker redoing the crops each time. Storage nothing references (released files, uploads never recorded after 75 minutes) is cleaned up by an hourly sweep. ([issue](https://github.com/softistx/storix-api/issues/14))
- **E1 Accounts and workspaces**: sign in, create a workspace with its own isolated database, invite members by e-mail, group them in teams, give them owner, admin or member permissions, and read every change in an audit log. ([issue](https://github.com/softistx/storix-api/issues/13))
- **E0 Bootstrap**: a running API skeleton with health, the verify script, and an error catalogue whose codes and messages, in English and French, any client can read. ([issue](https://github.com/softistx/storix-api/issues/12))
