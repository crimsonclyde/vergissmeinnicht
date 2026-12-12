# Security Policy & Security Checks

## Security is the highest priority

For VergissMeinNicht, **security takes precedence over convenience, speed of implementation, and feature count**.

The application manages authenticated users, collaborative procedures, audit trails, security-sensitive household/operational routines, and potentially shareable entry links. A weakness in login or authorization can expose far more than a normal todo list.

Authentication, sessions, MFA, authorization, Workspace isolation, account recovery, Knot tokens, imports, uploaded files, stored third-party credentials, outbound connections, and audit integrity must be treated as security-critical.

This file is normative and must evolve with the application.

**Every agent must review this file before implementing security-sensitive behavior.**

**Whenever a task introduces a new attack surface, credential type, permission boundary, sensitive input, or sensitive data flow, the agent must add or update checks in this file before marking the task complete in `steps.md`.**

---

## 1. Authentication baseline

### Password login
- [x] Use a mature maintained authentication library/framework. (Better Auth 1.7.6, reviewed 2026-09-26; its HTTP handler is not mounted, see "local password login and sessions".)
- [x] Never store plaintext or reversibly encrypted passwords.
- [x] Use Argon2id or a currently recommended reviewed equivalent. (Argon2id via `@node-rs/argon2`; Better Auth's default scrypt is replaced.)
- [x] Parameter choices are documented and tested. (m=64 MiB, t=3, p=1, 32-byte output, 16-byte salt; `packages/auth/src/password-hashing.ts` + test.)
- [x] Compare secrets using library primitives designed for the purpose. (Argon2 `verify`; cookie signatures verified by Better Auth.)
- [x] Login errors do not reveal whether an account exists. (One `401 invalid_credentials` for every failure; unknown users still cost one hash.)
- [x] Login attempts are rate-limited. (10/min per client address, 10/15 min per account. Limits apply by the matched route, never the raw URL spelling — 21.1.)
- [x] Successful login rotates the session identifier. (New session per login; a session presented with the login request is revoked.)
- [x] Password changes invalidate relevant old sessions as policy requires. (Self-service change and recovery reset delete all sessions of the user in the same transaction; the changing client gets a fresh session.)
- [x] Password values never appear in application logs, traces, analytics, or error payloads. (Verified by log capture in `apps/server/src/http/auth.test.ts`.)
- [x] New passwords: 15–128 characters (NIST SP 800-63B-4 single-factor minimum), no composition rules, NFKC-normalized before hashing.
- [x] Breached/common-password blocklist. (Offline: 60 003 most common 15+ character passwords from public breach corpora, bundled with the server, compared in NFKC/lower-case/no-space form; plus repetitive/sequential patterns and passwords made mostly of the service name or the account's own email/name. Checked at invitation acceptance, password change and recovery; passwords never leave the server. Update procedure: `packages/auth/data/README.md` — 13.3.)

### TOTP MFA
- [x] TOTP is built in and user-activated (optional) for V1 accounts; the MFA requirement is evaluated by a central server-side policy so enforcement (e.g. for ADMIN) can be added later. (`requiresTotpChallenge()` in `packages/domain/src/mfa.ts`.)
- [x] Seed generated with a CSPRNG. (160 bits via `otpauth` → `crypto.randomBytes`.)
- [x] Enrollment is not active until the user proves a valid OTP. (Unconfirmed enrollment expires after 10 min.)
- [x] TOTP seed is treated as highly sensitive data. (AES-256-GCM at rest with `DATA_ENCRYPTION_KEY`, bound to the user id; shown once at enrollment; never logged.)
- [x] Submitted OTP values are never logged. (Verified by log capture.)
- [x] Verification attempts are rate-limited. (Per client, per account, 5 per challenge, account lock after 10 consecutive failures escalating to 24 h.)
- [x] Time-window handling is intentionally bounded. (±1 step of 30 s; each step accepted once per account — replay protection.)
- [x] Recovery codes are high entropy. (10 × 80 bits.)
- [x] Recovery codes are stored hashed. (SHA-256 per code.)
- [x] Recovery code use is one-time and atomic. (Conditional update; concurrency tested.)
- [x] MFA enable/disable/reset is audited. (Enable/disable/use/regenerate/lock and admin/operator TOTP reset.)
- [x] Enabling TOTP and regenerating recovery codes require recent re-authentication. (Current password in the same request.)
- [x] Disabling TOTP requires re-authentication plus a valid OTP or recovery code.
- [x] For a TOTP-enabled account, a password-authenticated session that has not passed the TOTP challenge cannot access authenticated app resources. (No session exists before the challenge; only a challenge cookie scoped to `/api/auth/mfa`.)
- [x] The session is rotated after a successful TOTP challenge. (The full session is created only then; enabling/disabling TOTP revokes all sessions of the user.)
- [x] No "remember this device" / trusted-device bypass.

### Future external login: Apple / GitHub (planned), Microsoft (possible)
_Deferred with 2.6; these checks apply when external login is implemented (reviewed 2026-09-29: no external login code exists)._
- [ ] Internal User UUID remains primary identity.
- [ ] External subject/provider ID mapping is explicit.
- [ ] No implicit account linking merely because two providers claim the same email.
- [ ] Use maintained OAuth/OIDC libraries.
- [ ] Validate issuer/audience/signature as applicable.
- [ ] Use state and nonce where required.
- [ ] Use PKCE where applicable.
- [ ] Access/refresh tokens are secrets and never logged.
- [ ] Linking/unlinking identity providers requires recent authenticated confirmation.
- [ ] Provider login cannot bypass TOTP for a user who enabled it, unless an explicitly reviewed policy says otherwise.

---

## 2. Sessions and browser security

- [x] Session IDs are opaque and generated with sufficient entropy. (32 chars from a 62-symbol alphabet via `crypto.getRandomValues`, ≈190 bits; cookie value HMAC-signed with `AUTH_SECRET`.)
- [x] Server-side session state is authoritative. (`sessions` table; `cookieCache` disabled; user status re-checked on every request.)
- [x] Production session cookie is `Secure`. (`__Secure-vmn.session_token`.)
- [x] Session cookie is `HttpOnly`.
- [x] `SameSite` policy is intentional and documented. (`Strict`: the SPA only needs the cookie on same-site `fetch` calls; cross-site navigations such as email links load the public shell first.)
- [x] Cookie Domain/Path are no broader than necessary. (No `Domain`, `Path=/`.)
- [x] Session rotates after login and security-sensitive privilege changes. (Login, TOTP enable/disable, password change and account recovery: yes — all sessions of the user are replaced. Account disabling deletes every session in the same transaction (2.7). Workspace role changes need no rotation: no role is cached in the session, every request re-reads the Membership. Reviewed 2026-09-29: no server-admin grant/removal flow exists — **when one is added it must replace the user's sessions** (review trigger).)
- [x] Logout invalidates server-side session.
- [x] Idle/absolute expiration policies are documented. (Idle 7 days, refreshed at most daily; absolute 30 days, enforced per request — `SESSION_POLICY` in `packages/auth`.)
- [x] CSRF protection covers state-changing cookie-authenticated operations. (Every non-GET/HEAD/OPTIONS request needs `Origin` = `PUBLIC_ORIGIN`, missing `Origin` rejected; JSON-only bodies; `SameSite=Strict`.)
- [x] Authentication library endpoints are not exposed wholesale: only allow-listed server routes call Better Auth (`/api/auth/sign-in`, `/sign-out`, `/session`); tests assert other Better Auth paths return 404.
- [x] Disabled users cannot start sessions; disabling deletes their sessions and pending sign-in challenges at once (2.7), and any leftover session is revoked on the next request.
- [x] CORS is deny-by-default / narrowly configured. (No CORS plugin registered: same-origin only; any future CORS needs review.)
- [x] Sensitive responses are not cached publicly. (`Cache-Control: no-store` on all `/api/*`.)
- [x] Production uses HTTPS. (Config rejects non-https `PUBLIC_ORIGIN` except loopback; the Compose deployment terminates TLS in Caddy with automatic certificates, 10.1.)
- [x] HSTS enabled when deployment topology makes it safe. (For https origins, one year by default, `HSTS_MAX_AGE`; no `includeSubDomains`/`preload` so other services on the domain are unaffected, 10.3.)
- [x] Content-Security-Policy is defined. (`default-src 'self'`, `script-src 'self'`, `style-src 'self'` and `font-src 'self'` without `'unsafe-inline'` since 8.3, `object-src 'none'`, `frame-ancestors 'none'`; the e2e flow fails on any CSP violation.)
- [x] Clickjacking prevented via CSP `frame-ancestors`.
- [x] `X-Content-Type-Options: nosniff`.
- [x] Strict `Referrer-Policy`, especially around Knot URLs. (`no-referrer` header + meta tag; verified on `/knot/{token}` by e2e, 7.1.)

---

## 3. Authorization and ACLs

- [x] Authorization happens server-side for every protected operation. (`requireUser` + `authorizeWorkspace`/server-admin checks in every use-case. `apps/server/src/http/route-security.test.ts` checks the registered route table itself, so every new route is covered: pinned public routes, 401 without session, 404 for non-members on every Workspace route, 403 for non-admins on every `/api/admin/*` route — 13.2.)
- [x] UI-hidden buttons are never the authorization mechanism. (The web client receives capabilities only to adapt its UI; every request is re-authorized.)
- [x] Workspace membership checked for resource access. (`authorizeWorkspace` in `packages/application/src/workspaces/use-cases.ts` reads the Membership on every call; non-members get the same 404 as unknown ids.)
- [x] Role/capability checked for the requested operation. (Capabilities, not role strings; mutations re-check the actor's current role and ACTIVE status inside the write transaction.)
- [x] Child resources cannot bypass parent Workspace checks. (Memberships, Procedures, Sections, Steps, Runs, RunSteps, Knots: every query is scoped by the route's Workspace id plus the child id; a child id from another Workspace behaves like an unknown id; Section/Step ids in a save must already belong to that Procedure, enforced in the transaction and by a composite FK. The route-table test uses every child id of Workspace A under Workspace B → 404, nothing changes; it found and fixed Procedure history answering `200 []` instead of 404 — 13.2.)
- [x] Object identifiers are opaque but are not treated as authorization. (UUIDv4 Workspace ids; knowing an id grants nothing.)
- [x] Guest/User/Editor/Admin policies are centrally defined. (`packages/permissions`: one role → capability table incl. Procedure/Run capabilities (3.2), exact-matrix test; matrix documented in steps.md 3.2.)
- [x] Cross-Workspace access has negative tests.
- [x] Horizontal privilege escalation has negative tests. (Admin of Workspace A cannot manage members of Workspace B; members cannot see other Workspaces.)
- [x] Vertical privilege escalation has negative tests. (GUEST/USER/EDITOR cannot add, re-role, remove or rename; self-promotion refused; Workspace ADMIN ≠ server admin.)
- [x] Membership/role changes are audited. (`WORKSPACE_CREATED`, `WORKSPACE_RENAMED`, `MEMBERSHIP_ADDED`, `MEMBERSHIP_ROLE_CHANGED`, `MEMBERSHIP_REMOVED` in `security_events`, same transaction.)
- [x] Removing a member invalidates/updates active access promptly. (No cached authorization: the next request with the same session is denied. SSE streams re-check membership before every delivered change and at every 20 s heartbeat — Step 6.1.)
- [x] Workspace creation goes through one capability (`canCreateWorkspace`: ACTIVE server admins only).
- [x] Every Workspace keeps at least one ACTIVE member with `workspace.members.manage`; enforced inside the membership transaction.
- [x] Lists (15.3) have their own capabilities: `list.view` (every role) and `list.edit` (USER, EDITOR, ADMIN — GUEST stays read-only). Every List and item lookup is scoped by the route's Workspace id and List id; a foreign or deleted List and a foreign or removed item answer like unknown ids (`packages/database/src/list-use-cases.test.ts`, `apps/server/src/http/list.test.ts`, route-table test).
- [x] Assignment grants no access. (An Assignee of a Schedule or Occurrence (14.1) must be an ACTIVE member who can see the Workspace's Procedures when assigned; completing, skipping, starting and linking are authorized by the actor's own capabilities only — a GUEST Assignee can see but not act. Negative tests in `schedule-use-cases.test.ts` and `apps/server/src/http/schedule.test.ts`.)

- [x] Journal (27): `journal.view` is granted to GUEST/USER/EDITOR/ADMIN; `journal.manage` only to USER/EDITOR/ADMIN. Private account journal reads/writes require the author’s ACTIVE account, with no Workspace/server-admin application override. Owner and Workspace identity cannot be changed in place.
- [x] The Daily Planet (Gazette, 43): `gazette.view` is granted to GUEST/USER/EDITOR/ADMIN; `gazette.publish` (write, publish, read drafts) to EDITOR/ADMIN; `gazette.manage` (settings, sections, retention) to ADMIN only. All three need the `GAZETTE` tool switched on.

### House-management tools (steps.md section 16)
_Planned 2026-10-01, nothing implemented. Each line is checked off by the step that implements it (named in brackets) together with that step's "Security check"._
- [x] Each tool (Documents, Contacts, Maintenance, Equipment, Mail) has its own capabilities in the central table; enabling or disabling a tool and permanent deletion need a Workspace ADMIN capability; the exact matrix is pinned by `policy.test.ts`. (16.2 for Documents: `document.view` every role, `document.manage` USER and above, `workspace.tools.manage` ADMIN only; 16.4: `document.purge` ADMIN only — permanent deletion; the Workspace's storage view and own limit use the existing ADMIN-only `workspace.settings.manage`. The other tools with their steps.)
- [x] A disabled tool answers like an unknown resource on every one of its routes (404, no counts, no fields in other responses); the check is server-side, and hiding the navigation entry is presentation only. Enabling and disabling are audited and delete nothing. (16.2; one gate since 45.2: `requireTool` in `packages/application/src/tools/require-tool.ts` — membership, then the switch, then the capability, the same check `authorizeWorkspace` applies for a capability's own tool — in every use-case of an optional tool, and `toolEnabled` (`packages/database/src/tool-policy.ts`) again inside every write transaction; `404 tool_not_enabled` for every role incl. ADMIN; `WORKSPACE_TOOL_ENABLED` / `_DISABLED` audit events. 45.1: `route-security.test.ts` maps every Workspace route to the tool switch that turns it off (since 45.8 from the tool manifests' `routes`, `toolGatesFor` in `packages/domain/src/tool-manifest.ts`) or marks it tool-independent; an unclassified route, an optional tool without gated routes, or a gated route that answers anything but 404 with its tool off (as ADMIN) fails the test.)
- [ ] GUEST is read-only by decision (H4): views Documents and Contacts, previews, downloads and bulk-exports Documents; every write route refuses a GUEST. (16.7 for Maintenance, by its own decision P3: a GUEST reads every MaintenanceRecord incl. costs; every write route refuses, tested per route.) (16.6 for Contacts: a GUEST reads Contacts and their links; create, edit, delete, restore, link, import and — unlike Documents — export are refused, tested per route.) Because guests receive originals with embedded metadata, the upload screen states that originals may contain location or other embedded data. (16.1, 16.2 done for Documents: every write route refuses a GUEST — use-case, HTTP and route-table tests — and the notice is on the upload screen and in the user guide; 16.4: a GUEST exports like any member — the same archive, with the notice repeated in the export dialog — and cannot purge; open: Contacts 16.6.)
- [ ] Every file, preview, thumbnail, download, export entry, search result, snippet, count, suggestion and link target is authorised per request and scoped by the route's Workspace id; an id of another Workspace resolves to nothing, also inside link lists, search results and archives. (16.1–16.5, 16.9. Done so far: files, previews, thumbnails, downloads 16.1; Folders and Documents 16.2; search results, totals, filter values and paging cursors 16.3 — a Folder, type or cursor of another Workspace used as a filter finds nothing. Export 16.4: scope resolved inside the Workspace, Trash excluded. Links 16.5: both ends and every Run version resolved inside the route's Workspace. Open: text 16.9.)
- [x] A Link never grants access: creating one needs read access to both ends plus the manage capability; a linked record the viewer may not read is not disclosed — no title, no revealing count, no file. Cross-Workspace Links cannot exist at the database level. (16.5: a Link is only a row naming two ids — each record is still read through its own authorised routes; `document.manage` plus the other end's view capability, re-checked in the transaction; a Document in Trash is named only to those who can open Trash; triggers refuse a Link whose ends are not both in its Workspace. **Mail (16.11) and guest-restricted tools must filter linked records through the same per-viewer check.**)
- [x] An export contains only what the exporter may read; relationships to records the exporter cannot access are omitted entirely. One running export per user, rate-limited, size-bounded, audited. (16.4: `document.view` re-checked in the transaction that reads the plan and writes `DOCUMENTS_EXPORTED`; live Documents of the route's Workspace only; one at a time per person, ten requests per 15 minutes, 2 GB / 5 000 files. No relationships exist yet — `links` is empty; **16.5 and 16.11 must add them through the "may this viewer read it" port, never directly.**)
- [x] Permanent deletion from Trash is a Workspace ADMIN action with an explicit confirmation and an audit event (ids, titles, counts — no content); no time-based purge exists (test). A Document version retained by a Run survives it. (16.4 done: `document.purge`, re-checked in the deleting transaction; only items in Trash can be named — also enforced by triggers; confirmation dialog; `DOCUMENT_PURGED` / `FOLDER_PURGED`; a test lets 400 days of housekeeping pass. 16.5: the version a Run keeps survives Trash and permanent deletion of its Document — tested through both, with housekeeping in between.)
- [ ] Mail has its own capabilities (read, download attachments, compose, send, administer); GUEST has none and gets 404 on every Mail route; access to Documents grants nothing in Mail; a server admin gets no mail access through the UI. (16.10)
- [ ] Moving content across the Mail → Documents boundary (saving a copy or an attachment) happens only by explicit user action after the audience change is stated; attaching a Document to an outgoing message re-checks the sender's read access in the send transaction. (16.11)

---

## 4. Knot links

Canonical shape:
`/knot/{opaque-token}`

- [x] Token generated by CSPRNG with adequate entropy. (256 bits, `crypto.randomBytes`, base64url.)
- [x] Token is never placed in query parameters. (Path `/knot/{token}` for the page; the API takes it in the JSON body of `POST /api/knots/resolve`.)
- [x] Token values are redacted from application/proxy logs where possible. (`/knot/…` and `/api/knots/…` paths redacted by the request serializer; reverse-proxy logs must be configured by the operator — 10.x.)
- [x] Stored token is hashed where practical. (SHA-256 only; the link is shown once at creation.)
- [x] Knot has explicit scope/target and permission. (Exactly one Procedure or Run of its Workspace, DB CHECK; managed with `knot.manage`.)
- [x] Knot can expire. (1–365 days or never.)
- [x] Knot can be revoked. (Final, audited, record kept; DB trigger forbids un-revoking.)
- [x] Expired/revoked tokens have negative tests.
- [x] Knot possession does not replace authentication under current requirements. (Resolution requires a session; 401 without one.)
- [x] User authorization is checked after Knot resolution. (`procedure.view` / `run.view` in the Knot's Workspace, and again by every request of the target page.)
- [x] Referrer policy prevents accidental propagation. (`no-referrer`; the app also replaces the history entry after opening.)
- [x] Error responses do not disclose sensitive target details before authorization. (One `404 knot_not_found` for every failure.)

---

## 5. Input and output safety

- [x] Validate all inputs at server trust boundaries. (Params, query and body of every route are parsed by strict Zod schemas before use; imports by the strict import-export parser; domain parsers re-validate — reviewed 2026-09-29.)
- [x] Use schema validation for API payloads. (`z.strictObject` everywhere: unknown fields rejected.)
- [x] Parameterize SQL / use safe query builder or ORM. (Drizzle; `sql` templates bind interpolated values as parameters.)
- [x] Never concatenate user input into SQL. (`sql.raw` only in schema CHECK constraints from compile-time constants; `prepare`/`exec` only with constant strings — guarded by `packages/database/src/sql-safety.test.ts`.)
- [x] Escape output according to rendering context. (React text rendering only; no HTML sinks — guarded by `apps/server/src/http/web-output-safety.test.ts`; emails are text-only; JSON responses.)
- [x] Do not accept arbitrary HTML by default. (Procedure text is plain text; the web client renders it as text, never via `innerHTML`.)
- [x] User-selectable icons are trusted icon keys, not arbitrary uploaded SVG/HTML. (`PROCEDURE_ICONS`, validated in the domain; in the database every icon column references the `procedure_icons` table since migration 0019 — keys are only ever added by migrations. Artwork comes from one registry in the web bundle (`apps/web/src/procedure-icons.tsx` with its generated part `icon-catalog.generated.ts`: Tabler Icons plus drawn icons, static named imports only — the generator runs at development time, never at runtime or from user input, and refuses to drop a key it produced before); stored data holds keys, never artwork, markup, URLs or library component names, and no icon is ever loaded or built from data. `AppIcon` resolves keys with an own-property lookup (so `constructor`/`__proto__` cannot resolve to anything) and shows a neutral fallback for unknown values; writes and imports still refuse unknown keys (domain + foreign key). Tests: `packages/database/src/procedure-icons.test.ts` (table = key list), `apps/web/src/procedure-icons.test.tsx` (fallback for unknown/malicious values), `procedure-copy-use-cases.test.ts` (imports with library names, prototype keys, markup or URLs as icons are refused and write nothing).)
- [x] Apply sensible text/array/file-size limits. (Procedures: title 120, description 4000 code points, ≤10 tags × 32, ≤1000 per Workspace; ≤50 Sections, ≤200 Steps per Procedure, 1 MiB body limit on Procedure saves; scheduled items: ≤5 reminders, 0–30 days / 1–48 hours, ≤731 days ahead, ≤1000 open per Workspace, 4 KiB bodies; bot token ≤128, notification bodies 1 KiB; global 64 KiB body limit; coarse transport bounds in the Zod schemas. Keep extending per feature — reviewed 2026-09-29.)
- [x] Lists (15.3) are bounded: ≤100 Lists per Workspace, ≤300 items per List (deleted ones do not count), name 80 / item 120 / unit 16 code points, quantity a positive decimal of ≤5 digits and ≤3 decimals, 4 KiB bodies; text is plain text with control and bidi characters refused (domain + DB CHECKs).
- [x] Reject malformed UUIDs/tokens/state transitions. (Lower-case UUIDv4 path/body ids; malformed, upper-case and nil ids in every path parameter → 400/404, never 5xx (route-table test); tokens length/alphabet-checked before hashing; state transitions by the domain state machine with compare-and-set.)
- [x] Drag/drop order input is validated, authorized, and bounded. (Reordering is client-side only; the result is saved through the 4.2 Procedure save: `procedure.edit`, ids must belong to the Procedure, ≤50 Sections / ≤200 Steps, revision check.)

- [x] Emails are normalized (trim, NFC, lower-case) before storage/lookup; uniqueness is enforced on the normalized value by a unique index.
- [x] Emails with invisible or broken characters are rejected (control, format — zero-width, direction marks, soft hyphen —, private-use, unassigned, lone surrogates, U+FFFD, non-ASCII spaces): they would create look-alike accounts or addresses nobody can type (found on the first Unraid install, 0.1.0-beta.3).
- [x] Display names reject control and bidi override/isolate characters so audit snapshots cannot be visually spoofed.
- [x] Critical invariants (id shape, normalized email, status enum) are also enforced by DB CHECK constraints.
- [x] Validation errors carry stable codes and never echo the rejected input.
- [x] Auth/invitation API bodies are validated with strict Zod schemas (unknown fields rejected, string length bounds); global body limit 64 KiB, 4 KiB on auth routes; only `application/json` is parsed.
- [x] Link tokens travel in JSON bodies for API calls, never in API URLs.

### JSON import
- [x] Treat imports as hostile input. (`packages/import-export`: strict parse, then the regular create path with all domain rules.)
- [x] Require/validate `schemaVersion`. (Only `1`; checked before the schema; anything else → `unsupported_schema_version`.)
- [x] Validate full shape before persistence. (Strict Zod schema, then domain normalization of every field before the transaction.)
- [x] Reject invalid references/state/type values. (Unknown keys at every level rejected; enums/kinds validated; the format carries no references.)
- [x] Bound input size and collection counts. (1 MiB body, coarse array bounds in the schema, exact domain limits, per-Workspace Procedure limit.)
- [x] Do not allow imported IDs to overwrite unauthorized existing records. (Documents contain no ids; any id field is rejected; all ids are server-generated.)
- [x] Import is transactional or fails cleanly. (One `IMMEDIATE` transaction with the audit event; tests assert nothing is created on failure.)

### Document files, previews and other hostile content (steps.md section 16)
_Planned 2026-10-01, nothing implemented. These rules differ from instruction images (14.3) on purpose: there the upload is discarded and only a processed, metadata-free JPEG is kept; here the original is kept unchanged. The 14.3 controls stay as they are._
- [x] **Originals are stored and returned byte-for-byte, including embedded metadata** (H6): nothing rewrites, re-encodes, rotates or strips an original; a download has the SHA-256 of the upload. Consequence, accepted by decision: EXIF/GPS, author names and other embedded data reach every member including guests — stated on the upload screen and in the user guide. (16.1: the upload is streamed into the store and only ever read afterwards; tests compare SHA-256 and find the GPS data again. The notice is on the Add document screen and in the user guide since 16.2; the e2e flow asserts it.)
- [x] The content is identified and validated; file name and declared type are never trusted. Allow-list: PDF, JPEG, PNG, HEIC/HEIF. Executables, scripts, HTML, SVG, archives, office files and polyglots are refused and nothing is stored. The instance admin may narrow the list, never widen it beyond what the server can validate. (16.1: signature at offset 0, then the format's own parser; images containing HTML markup anywhere are refused; `documentFormats` accepts only known formats — domain, use-case and a database trigger.)
- [x] Size is enforced while receiving (50 MB initially, instance-admin setting); pixel, page-count, time, memory and concurrency limits apply before and during every decode; processing is queued, never unbounded. (16.1: counted in the stream, 1–100 MB setting; 50 MP checked from the header; 500 preview pages; 30 s per parser job; one parser job (time-limited; memory bounded by the WebAssembly module at 2 GiB, plus a best-effort watchdog) and two libvips decodes at a time; three uploads per person at once; previews one page at a time.)
- [x] **An original is never rendered or executed by VMN or handed to the browser as active content:** originals are served only as `Content-Disposition: attachment` with a fixed safe `Content-Type`, `nosniff` and no public caching; no public or signed URLs; the storage name (content hash) is never a URL or a capability. (16.1: content type from the detected format only, `Cache-Control: no-store`, additionally `Content-Security-Policy: sandbox; default-src 'none'`; the hash appears in no response.)
- [x] **Previews and converted versions are derived, inert and metadata-free**, labelled as such, regenerable, authorised exactly like their original and never served or labelled as the original (a JPEG converted from HEIC is never "the original"). A preview supplied by the browser is untrusted input and is re-validated and re-encoded like any upload. The CSP is not loosened for previews without a review recorded here (HT3). (16.1: every preview is a JPEG re-encoded on the server and served by its own routes; **no browser-supplied preview is accepted at all** and **the CSP is unchanged** — previews are ordinary same-origin images. HEIC files have no preview for now: no HEVC decoder is shipped (HT1). Since 16.2 every preview is captioned "Preview — the original file is unchanged", and a HEIC shows "Preview unavailable for this format".)
- [x] PDFs are never rendered with scripting; encrypted PDFs and PDFs carrying JavaScript or embedded files are refused or stored download-only without preview (HT4). (16.1, HT4: a password-protected PDF is stored download-only; a PDF with JavaScript or embedded files is stored and flagged, and its preview is a raster image of each page drawn by MuPDF's WebAssembly build, which has no JavaScript engine and draws no form widgets or annotations — nothing active can be in it. The original stays a download.)
- [x] File names are data: normalised, length-limited, control and bidi characters refused, never used as storage paths; download and archive names are generated by the server (no traversal, no absolute or reserved names). (16.1: stored names and download names. 16.4: every path segment of an export comes from `exportSegment` / `planExportPaths` — titles, Folder names and file names alike.)
- [x] Export archives: server-generated paths, streamed, size-bounded; the HTML index is static, escapes every value and contains no script, no remote resource and only relative links. (16.4: yazl stream with files opened one at a time; 2 GB / 5 000 files; `documentsIndexHtml` — a test checks the set of tags and attributes, every link, and hostile titles, names and notes.)
- [x] Malware scanning is a documented choice (HT6): either none, relying on "never executed, download only", or an optional separate `clamd` — never a required service. (16.1, HT6: **none**. A stored file can still be malicious for the program that opens the download — VMN does not scan; said in `deployment.md` and to be said in the user guide with 16.2.)
- [x] Search and sort parameters are bound parameters with bounded lengths; items in Trash or in another Workspace are never found and reveal no count. (16.3: every listing query starts with `workspace_id = ?` and "not in Trash"; search words are `LIKE` parameters with `%`, `_` and `\` made literal; sort and direction are names from a fixed list that choose between fixed columns — never text that reaches SQL; ≤100 characters and ≤8 words of search, ≤10 tags, strict query schema; totals, filter values and cursors are computed inside the same scope. See "Security check: finding Documents".)
- [x] Contact imports (CSV, vCard) are hostile input: strict, size- and count-limited, previewed before anything is saved, embedded binaries ignored; CSV export neutralises spreadsheet formulas; `mailto:` / `tel:` links only from validated values, website links only `http` / `https` with `noopener noreferrer`. (16.6: 1 MiB, 1000 contacts, 10 000 characters per value; the file is read only after authorisation; the preview saves nothing and the confirmed entries are validated again; photos and every base64 value are skipped undecoded; links are built by the server and checked again by the client. See "Security check: Contacts".)
- [x] **Derived text** (embedded PDF text, OCR) is derived, sensitive data with the permissions of its source Document — for the text, snippets and the existence of a hit; removed from search when the Document goes to Trash and deleted with it; produced only on VMN's own infrastructure with no network connection (egress-blocked test); escaped on output and never interpreted as markup, commands or instructions by any later processing, including any later AI suggestion. (16.9, 2026-10-06: search and snippets only inside the asking member's own result list; Trash excluded by the listing query; text deleted at permanent deletion unless a Run keeps the version; MuPDF and Tesseract as WebAssembly in worker threads with no network — `fetch` disabled in the OCR worker, the smoke test reads a word in a read-only container started with `--network none`; snippets are JSON strings rendered by React as text. See "Security check: text recognition". 16.13, 2026-10-07: a person's correction is held to the same rules — read with `document.view`, changed with `document.manage`, cleaned as untrusted text, plain text on output, deleted with its file, never in audit or logs; see "Security check: text corrections".)
- [x] A suggestion never applies itself: no field is overwritten and no Reminder or Contact created without user confirmation; suggested and confirmed values stay distinct. (16.9 task 5, 2026-10-06: suggestions are computed from stored text on request and never stored; the listing route writes nothing (tested: no Document, Schedule, Contact or audit change); **Use** is the ordinary revision-checked `updateDocument`; a due date only pre-fills the schedule dialog; only dismissals are stored; `document.manage` for both routes.)
- [ ] **Mail is hostile input:** HTML mail is sanitised with a strict allow-list and shown in a sandboxed frame without scripts, forms, plugins or same-origin access under a CSP that blocks all network loads; remote content is blocked by default (per-message "Load images"); links show their real target; header values are decoded and escaped and the address is always shown beside a display name; attachments are download-only or previewed through the document pipeline; message content never triggers an action. (16.10)

---

## 6. Audit integrity

- [x] Important mutations record internal User UUID. (Procedures, Runs, Step state changes, Run completion/abort in `audit_events`; account/access changes in `security_events`.)
- [x] Store actor display-name snapshot where historical readability requires it. (Audit events, Run starter, Step state changes.)
- [x] Store trusted server timestamp. (Server clock only. Since 8.5 an offline change may report its device time; it is stored separately as `deviceAt`, labelled as device clock, bounded by `plausibleDeviceTime`, and never replaces the server time.)
- [x] Required state change + AuditEvent are one DB transaction. (Every repository mutation; tests force the audit insert to fail and assert a full rollback.)
- [x] Normal users cannot edit/delete audit history. (No write API; history is read-only via `AuditHistory`; UPDATE/DELETE blocked by triggers for everyone.)
- [x] `security_events` is append-only at the DB level (UPDATE/DELETE triggers abort); readable only by ACTIVE server admins through `GET /api/admin/security-events` (5.7).
- [x] `audit_events` (Workspace content history) is append-only at the DB level; Procedure changes and their audit event commit in one transaction with actor id, display-name snapshot and server timestamp.
- [x] Corrections are additive rather than silent rewrites. (Undo is a new event; finished Runs are frozen; no correction workflow exists in V1.)
- [x] Audit metadata does not contain credentials/secrets. (Titles, field names, states, counts, reasons and ids only; history responses expose display names, not user ids.)
- [x] Procedure deletion cannot cascade-delete historical Runs. (Soft delete only; `runs.procedure_id` FK without cascade blocks even a hard delete; Run rows cannot be deleted — triggers.)
- [x] Historical Run snapshot remains readable after Procedure change/deletion. (Definition copied at start; snapshot columns immutable by triggers; tests edit, restructure and delete the source.)
- [x] Completed/aborted Runs are immutable (application checks plus triggers `runs_finished_immutable` and `run_steps_state_only_while_active`); no correction workflow in V1 — any future one must be additive and audited.

---

## 7. Realtime collaboration

- [x] Realtime connection authenticates current session. (`requireUser` on connect; the same session is re-checked — exists, not expired/revoked, User ACTIVE — before every event and every 20 s.)
- [x] Subscription to a Run is authorized server-side. (`authorizeRunSubscription`: `run.view` + Run within the Workspace; re-evaluated like the session.)
- [x] User cannot subscribe to arbitrary Workspace/Run channels. (Channels are addressed only by Workspace + Run id through the authorized route; there is no client-chosen channel name.)
- [x] Realtime event does not expose unnecessary sensitive data. (Revision, event kind, Step id, actor display name, time — no user ids, emails or Step/Run text; content is refetched through the API.)
- [x] Mutations still use authoritative server validation. (The stream is server → client only; changes go through the existing POST routes.)
- [x] Client-supplied actor/timestamps are ignored for audit authority. (Events are built from the committed server result; an offline change's device time is informational metadata only, 8.5.)
- [x] Reconnect fetches canonical state. (Every (re)connect starts with a `ready` event carrying the current revision, read after subscribing; the client refetches when it is newer.)
- [x] Revision/version conflicts are handled deliberately. (`Run.revision`; Step writes keep the 5.2 `expectedState` check; the client never hides a revision gap and ignores older answers.)
- [x] Realtime endpoint has resource/rate/connection limits. (10 streams per user, 1000 per process, 30 connects/min per client, 15 min maximum lifetime, 20 s heartbeat, closed on shutdown.)

---

## 8. Database and storage

- [x] SQLite foreign keys enabled.
- [x] Migrations exist from first schema. (`packages/database/migrations` 0000–0040; readiness reports pending ones. 0020 is hand-edited — drizzle-kit would rebuild `instance_settings` — and verified free of schema drift.)
- [x] Writes requiring audit consistency are transactional. (Every repository mutation with its audit/security event in one `IMMEDIATE` transaction — §6.)
- [x] SQLite file permissions are restrictive.
- [x] WAL/sidecar files are treated as sensitive data too. (Same `0700` directory; backups use the online backup API so WAL content is included, and are converted to a single file; restores move the old database together with its WAL/SHM.)
- [x] DB files are excluded from Git. (Also `deploy/secrets/`, `deploy/vergissmeinnicht.env`; `.dockerignore` keeps data and secrets out of the build context.)
- [x] Backup contains sensitive data and is protected accordingly. (`0600` files in `0700` `/data/backups`; docs require encrypted off-host copies and a separately stored `DATA_ENCRYPTION_KEY`. Scheduled backups (10.5) use the same verified path and retention only deletes automatic backups.)
- [x] Restore procedure is tested. (Automated round-trip tests plus a container drill, 10.2.)
- [x] Instruction image files (14.3) are treated like the database: `/data/media` (`0700`/`0600`), immutable and content-addressed, written and fsynced before their row commits, deleted only by housekeeping when nothing references them and the 24 h grace period has passed. Backups keep the files they reference in `/data/backups/media` (shared between backups, pruned with the last backup that needs them); `verify` checks every file's presence and SHA-256; `restore` refuses an incomplete set.
- [ ] A future PostgreSQL migration must preserve security/integrity semantics.

### Document storage, Trash and derived data (steps.md section 16)
_Planned 2026-10-01, nothing implemented._
- [x] Document files follow the 14.3 store rules: immutable, content-addressed, `0700`/`0600`, written and fsynced before their row commits, deleted only by housekeeping when nothing — no Document, Trash item or Run-retained version — references them and the grace period has passed. Store layout and backup behaviour at gigabyte scale are HT2. (16.1: `/data/documents`, uploads staged in `/data/documents/.staging` — never in memory or `/tmp`. Since 16.2 a file is kept while it is a page of a Document — Documents in Trash included; the rule is `unreferenced` in `document-file-repository.ts`, mirrored in `copyDocuments` of `backup.ts`. 16.5 adds "or retained by a Run" in the same two places.)
- [x] `backup` / `verify` / `restore` and the pre-migration backup cover every new file store; `verify` fails on a missing or altered original; a restore on a fresh volume returns every original byte-identical. (16.1: `/data/backups/documents`, hard links where possible; each file hashed when it enters the backup store, every file hashed by `verify` and `restore`.)
- [x] One combined storage quota per Workspace (default 5 GB, a usage limit — no disk space is reserved) is enforced atomically like the 14.3 quota: concurrent uploads cannot exceed it together; Trash, previews, retained versions and derived data count; a full quota refuses new storage and never breaks reading; lowering a limit deletes nothing; ceilings are set only by the instance admin (security-log event), lower limits by a Workspace admin (audited). The migration from the image quota (D11a) must not reduce any Workspace's storage. (16.4: `storageUsageIn` inside the IMMEDIATE transaction of every image, file and preview write; images, originals, previews and Trash counted; retained versions and derived text join with 16.5 / 16.9. Every Workspace had 5 GB since migration 0027 — more than any image quota.)
- [x] **Trash is not deletion:** items in Trash keep their files, stay charged and stay readable to those who may open Trash; they are excluded from search, lists and exports. Only permanent deletion removes records, and the bytes are released by housekeeping afterwards. (16.2 Trash, 16.3 search, 16.4: the usage view names what Trash holds; exports skip it; purge removes rows, housekeeping the files.)
- [x] **Permanent deletion does not reach backups:** copies remain in existing backups until those rotate (`BACKUP_KEEP`) and in off-host copies; the confirmation dialog, the user guide and `deployment.md` say so and never imply otherwise. (16.4: the dialog's last line, asserted by the e2e flow; "Backups and deletion" in `deployment.md`.)
- [x] A Document version retained by a Run is immutable, survives edits, Trash and permanent deletion of its source, is never deleted by housekeeping while the Run exists, and stays charged to storage. Whether it can ever be removed is an open product point (P4). (16.5: `run_documents` / `run_document_files`, immutable by triggers; removable while the Run is ACTIVE by those who manage Documents, and — **P4, decided 2026-10-02** — from a finished Run only by a Workspace admin (`run.document.remove`) with a confirmation and a reason, leaving a permanent note without document content; the file reference is part of the one rule for what housekeeping and backups may drop; counted under "kept for executions".)
- [x] Derived text is regenerable (Retry; the original is never changed), counted in the quota (`storageUsageIn`, "Documents — recognised text"; in Trash and kept-for-Runs classes like previews) and deleted with its source. (16.9, 2026-10-06. 16.13, 2026-10-07: a correction is **not** regenerable — it is a person's input, kept apart from the machine reading, never replaced by Retry; counted in the same storage line and deleted with the file's text row.)
- [ ] The mail cache is regenerable, counted in the quota and deleted at disconnect; it is never an archive. Whether the cache is in backups is HT11. (16.10)
- [ ] Mailbox credentials are sealed at rest (AES-256-GCM from `DATA_ENCRYPTION_KEY`, bound to the Mailbox id), deleted at disconnect, and — like TOTP seeds and the bot token — readable by whoever holds a backup **and** the key. (16.10)

---

## 9. Secret handling and logging

Never commit or log:
- passwords;
- password hashes in diagnostic output;
- session IDs;
- CSRF secrets/tokens;
- TOTP seeds;
- submitted OTPs;
- recovery codes;
- OAuth client secrets;
- OAuth access/refresh tokens;
- Knot tokens;
- calendar subscription tokens (39): the `…/calendar-feed/{token}.ics` path is redacted from logs; only SHA-256 hashes are stored;
- notification provider credentials (Telegram bot token) and Telegram pairing tokens;
- weather provider credentials (OpenWeather API keys, Meteomatics usernames and passwords — 19.4b), server-wide and personal;
- Workspace backup packages (section 18): never logged, never served statically, deleted 24 h after completion;
- Mailbox credentials (IMAP/SMTP passwords and app passwords, later OAuth tokens — 16.10);
- contents of Documents, extracted text, mail bodies and attachment contents (section 16: never in logs, audit metadata or error payloads);
- encryption keys;
- production DB files;
- private keys/certificates.

Checks:
- [x] `.gitignore` covers common local secret files.
- [x] `DATA_ENCRYPTION_KEY` (encryption at rest) is separate from `AUTH_SECRET` (cookie signing), wrapped in `Secret`, required in production, rejected if equal to `AUTH_SECRET`.
- [x] Safe `.env.example` contains placeholders only.
- [x] Structured logging has redaction.
- [x] Request logging avoids sensitive URL/path token leakage. (Knot paths — `/knot/…`, `/api/knot(s)/…` —, calendar subscription paths — `/api/calendar-feed/…` (39) — and query strings redacted; add each new token route to the pattern in `apps/server/src/logging.ts`.)
- [x] Exceptions do not serialize credential-bearing objects. (MFA use-case errors carry no codes or secrets.) (Config secrets use the `Secret` wrapper; the HTTP error handler logs only error type + stack frames because messages can embed query parameters; Better Auth log calls are reduced to their message string. Notification credentials (13.7): the Telegram adapter turns every failure — whose URL would contain the bot token — into a `NotificationDeliveryError` with a stable code only; the reminder scheduler logs error type and code only; tests capture the logs and responses and assert the token is absent. Extend to every new credential type.)
- [x] Production debug mode is disabled. (`LOG_LEVEL` debug/trace rejected in production.)
- [x] Secret rotation process can be documented. (`AUTH_SECRET`: see deployment.md — rotation signs everyone out.)
- [x] Configuration is validated at startup and fails closed; production has no default for any secret, origin or DB path.
- [x] Development and production modes cannot overlap: `NODE_ENV` must be explicit and `.env` cannot override it; production never loads `.env`.
- [x] Placeholder or short (<32 chars) `AUTH_SECRET` values are rejected in every mode.
- [x] Configuration errors name variables but never echo their values.

---

## 10. Dependency / supply-chain security

### Reviewed local mitigation: picomatch 4.0.7 (release 76, 2026-11-17)

**Published in 0.16.1 (owner release 76).** Candidate/main CI and the signed-image release
workflow passed, including native runtime-exclusion smoke checks/scans, the pinned mitigation
guard, exact-image verification and all four populated upgrades. The remaining audit findings
were two moderate Hono advisories; the single mitigated picomatch disposition expired on
2026-11-24 and is retired below. No live installation was changed. Publication evidence
and the immutable image digest are in steps.md Current state.

The renewed launch request is implemented with a mitigation rather than an unmodified vulnerable
matcher. `patches/picomatch@4.0.7.patch` uses the existing parser's risky-pattern literal fallback
for every non-literal single-branch repeated extglob. The check precedes the optional recursion
opt-out. This deliberately restricts complex repeated extglob semantics in build/test tooling;
ordinary globs, brace extensions and repeated plain literal alternatives remain supported.
The original advisory pattern `+(*a)b` exceeded a one-second child-process deadline against the
unpatched package; deadline-bounded patched probes cover star/plus/wildcard/nested variants,
both with default options and recursion checks disabled, alongside ordinary positive/negative
matches. This is a local fail-closed mitigation, not a claim of an upstream patched version.

**2026-12-06 review for release 81:** GitHub [withdrew GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf)
on 2026-11-18. The public advisory and GitHub API confirm withdrawal. npm still lists 4.0.7
as current. VMN removes the expired advisory ignore and its date gate. The lockfile version,
reviewed local patch, installed parser checksum, dependency-edge verification and bounded
behavior checks stay as hardening for build tooling. A locally unpatched or different
version still fails CI. The high threshold audit runs without advisory exceptions. Runtime
exclusion remains enforced by the image smoke test.

The same release review pins three same-major transitive fixes. cross-spawn 7.1.1 resolves
[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m),
[GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) and
[GHSA-w3gc-668g-rf8f](https://github.com/advisories/GHSA-w3gc-668g-rf8f).
minimatch 11.0.7 resolves [GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw),
and DOMPurify 3.5.0 resolves [GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j).
The frozen install passed the release age and provenance rules. Audit returned zero high
or critical findings, six moderate and one low. No new advisory exceptions were added.

The native container scan also identified vulnerable Debian packages in the pinned base.
The runtime installs at least `1.5.2-6+deb12u3` for the four PAM packages,
`1.5.4+dfsg2-5+deb12u1` for libzstd1, and `1:1.2.13.dfsg-1+deb12u1` for zlib1g
from signed Bookworm repositories. The build checks each version, and both native image
scans remain required. [PAM](https://security-tracker.debian.org/tracker/DLA-4941-1) ·
[Zstandard](https://security-tracker.debian.org/tracker/DLA-4946-1) ·
[zlib](https://security-tracker.debian.org/tracker/DLA-4951-1)

Production images additionally remove picomatch from the pruned runtime tree. The common image
smoke check asserts no picomatch package remains before exercising migrations, account bootstrap,
backup and server readiness; native builds and scans must pass. No VMN request accepts a glob,
and no production functionality is added by this mitigation. Existing auth, roles, Map provider
boundaries and private data flows are unchanged. Local lint/build/typechecks/full tests and
exact-source CI and publication evidence are tracked in steps.md.

- [x] Use lockfile.
- [x] Pin/review security-critical dependencies. (All versions pinned exactly with a committed lockfile; installed versions compared with the latest releases on 2026-09-29.)
- [x] Automated vulnerability/dependency scanning enabled.
- [x] Avoid abandoned auth/crypto libraries. (Reviewed 2026-09-29: better-auth, @node-rs/argon2, otpauth, nodemailer, drizzle-orm, fastify and its security plugins all released within the last two months; re-check at every upgrade.)
- [x] Review dependency install scripts where relevant. (14.3: `sharp` 0.35.5, its `@img/*` libvips binaries, `yauzl` 3.4.0 and `yazl` 3.3.1 declare no install scripts and are not in `allowBuilds`; libvips is LGPL-3.0-or-later — server licence notices are generated from the runtime tree in the image.)
- [x] CI runs tests/typecheck/lint.
- [ ] Security-sensitive dependency upgrades receive explicit review. (Standing rule, not closable once: every Dependabot upgrade of better-auth, argon2, otpauth, nodemailer, drizzle, fastify security plugins or zod is reviewed — changelog and advisories — before merging.)

---

## 11. Deployment security

- [x] Container runs non-root where practical. (Also verified as `--user 99:100` with bind mounts, 12.2. A container started as root — Unraid's per-container Tailscale needs that — is dropped by the entrypoint to `PUID:PGID` via `setpriv` with empty inheritable/bounding capability sets before anything else runs; `0` and non-numeric ids are refused; tested: the application process has no effective or bounding capabilities. As root it first gives the data directory to PUID:PGID — only that directory, without Tailscale's state, never following or changing symbolic links.) (`node`, uid 1000; `cap_drop: ALL`, `no-new-privileges`, read-only root file system, tmpfs `/tmp`; CI asserts uid 1000.)
- [x] No secrets baked into image. (Runtime env/`*_FILE` Docker secrets only; `.dockerignore` excludes `.env*`, secrets and data; the image fails closed without configuration — CI check.)
- [x] Only required port exposed. (The app publishes no port; only Caddy's 80/443.)
- [x] Persistent writable paths are explicit. (Volume `/data` only.)
- [x] Reverse proxy trust configuration is explicit. (`TRUSTED_PROXIES` = Caddy's fixed address; dynamic addresses come from a separate range; `/0`, `*`, host names rejected.)
- [x] Do not trust spoofable forwarding headers unless proxy is trusted. (Without `TRUSTED_PROXIES` the socket address is used; tested that untrusted clients cannot change their rate-limit identity via `X-Forwarded-For`.)
- [x] HTTPS termination documented. (deployment.md "Reverse proxy, HTTPS and rate limits".)
- [x] Backups are protected and restorable. (§8.)
- [x] Production migrations are controlled. (Server never migrates itself; explicit `migrate` command with automatic pre-migration backup; readiness `503 migrations_pending` until done. Opt-in `VMN_MIGRATE_ON_START=true` runs the same `migrate` command, backup included, in the entrypoint before `serve` — for Unraid, 12.2.)
- [x] Private/Tailscale deployment does not replace app authentication. (Documented; no configuration disables authentication.)

---

- [x] Install scripts only run for allow-listed packages (`allowBuilds`); new entries require review. (`@node-rs/argon2` ships prebuilt binaries as optional dependencies and needs no install script.)
- [x] Newly published versions are not installed for 24 h (`minimumReleaseAge`).
- [x] Publish trust downgrades fail install (`trustPolicy: no-downgrade`); exceptions are exact versions with a written reason.
- [x] CI actions are pinned to commit SHAs and run with a read-only token. (Release workflow: `packages: write` / `id-token: write` only in its tag-triggered jobs; every newly pinned action checked to be a verified commit on its default branch, 10.4.)
- [x] Built images are scanned before release (Trivy, fixable HIGH/CRITICAL fail CI and the release), smoke-tested on amd64 and arm64, signed keyless (Sigstore) with an SBOM attestation (10.4).

---

## 12. Security review triggers

A dedicated security review and update to this file is mandatory before adding:

- password reset/account recovery;
- external OAuth/OIDC providers;
- provider account linking;
- anonymous Knot/bearer access (reviewed for read-only calendar subscription links in 39 — see "Security check: calendar subscription links"; any other bearer access needs its own review);
- file or image uploads (reviewed for instruction images in 14.3 — see "Security check: instruction images"; completion photos (14.5) and any other upload need their own review). **Document uploads (16.1) are a new review, not an extension of 14.3:** originals are kept unchanged with their metadata, formats include PDF and HEIC, files are up to 50 MB and are downloadable by guests — the planned rules are in §3, §5 and §8; the review is "Security check: document files" in 16.1;
- any new parser or renderer of hostile input: PDF, HEIC, OCR engines, MIME, vCard/CSV (16.1, 16.6, 16.9, 16.10 — each with a dependency review: install scripts, advisories, licences, SBOM);
- bulk export of Workspace content, and permanent deletion of user content (16.4);
- arbitrary rich text/HTML — **HTML mail (16.10)** is third-party HTML and needs the sanitiser, sandbox and CSP review of §5 before any message is rendered; no other rich text is accepted;
- stored third-party credentials — **Mailbox credentials (16.10)**: sealing, never returned or logged, deletion at disconnect, and who may administer them (P6) are reviewed before the first Mailbox can be connected;
- outbound connections to hosts configured through the application (Mailboxes, webhooks, ntfy, Gotify): §14 is the policy; each feature still needs its own review against it;
- sending mail on behalf of users, and changing a remote mailbox (16.10);
- text recognition and any AI-assisted processing (16.9): own infrastructure only; the AI part needs its own plan and review;
- webhooks;
- public APIs/API keys;
- email-based authentication;
- device trust / remembered MFA;
- encryption-at-rest schemes;
- admin impersonation/support tooling;
- multi-node deployments;
- third-party analytics;
- external notification services (reviewed for email reminders and Telegram in 13.5–13.7; ntfy, Gotify, Web Push and webhooks each need their own review — see "Security check: notification providers and Telegram").

---

## 35. Notes, personal Journal and shared attachments (2026-11-02)

**Security surface changed: YES.** Owner approved implementation after the architectural audit.
New sensitive flows are Markdown/editor rendering, private acknowledgement/drafts/history, scoped
image uploads/references, quota admission, regeneration and portable export/backup recovery.

- [x] Generic upload transport/application/store are separate from the consumer. Immutable policy keys
  and the Journal policy adapter enforce ACTIVE actor, current tool, membership/capability, owner and
  same-scope references. Provisional originals are uploader-only until bound. All variants/export/reuse
  use server authorization. There is no private-content admin override or public object route.
- [x] Exact originals are streamed with byte limits, SHA-256 and fsync, in private random-key storage.
  Original bytes/embedded metadata are immutable; independent bounded metadata-free derivatives can
  be repaired without changing originals. Tests cover byte equality after download, full server backup
  and Workspace recovery, and rejection of tampered backup objects. Clipboard bytes are those supplied
  by the browser. Shared original metadata is intentionally visible to authorized downloaders.
- [x] Existing sessions/CSRF/rate limits apply. Filename/path validation, actual JPEG/PNG inspection,
  markup/SVG/executable refusal, 50 MP processing bound, worker timeout/heap and serialized processing
  reuse the established local media primitives. Processor admission stays locked until worker termination
  completes. Upload failure removes allocated files and leases;
  crash residue has bounded leases and orphan sweeping. Documents policies/allowlist remain separate.
- [x] Durable admission reservations and IMMEDIATE transactions enforce actual retained originals and
  derivatives against per-file/person/Workspace/configured global limits, including concurrent work
  and policy changes before commit. Leases expire and cannot then commit. Lowered limits delete nothing;
  reads remain available. Managed legacy media also observes an explicitly configured global cap.
  This cap excludes DB/WAL, archives and backup copies: physical disk monitoring/headroom still applies.
- [x] Administration exposes usage/limits/overrides without private filenames, bodies, hashes or entry
  identifiers. Private API paths are log-redacted. Independent uploads never automatically deduplicate;
  hashes stay private integrity data, not an existence/search oracle.
- [x] Private writes (content, drafts, files) require per-account/version acknowledgement; migration does
  not consent for existing users. Shared Notes keeps existing USER+ write policy, guests read-only.
  Scope cannot change in place. Private data never enters Workspace backup, picker or shared search.
- [x] CommonMark/GFM rendering disables raw HTML, unsafe protocols and remote images. Code/unknown source
  is not executed. Unsupported syntax selects source mode instead of lossy conversion; old v1 stays
  literal until explicit conversion. No AI/math/remote plugin execution, external image fetch or private
  browser-content cache. Browser tests exercise mode round trips, tables/tasks/code and no external calls.
- [x] Revision guards and audit/reference writes are atomic. Immutable history retains images. Drafts
  are author-only, bounded, one per library; a different entry cannot replace that slot. Recovery is
  explicit. Canonical Save is distinguished from draft recovery and failed/conflicting saves retain
  editor text. Edits made while a save is in flight stay unsaved rather than being discarded.
- [x] Cleanup marks unreferenced objects before deletion; history and active draft references retain
  them. Unregistered future policies retain their files until their reviewed lifecycle adapter exists.
  Accounting is released only after files are removed. Backup snapshots keep their own protected
  copies. SQL scope guards reject cross-scope/reference corruption and new refs to deleting objects.
- [x] New tables/id/person columns are classified; private rows are excluded. Supported old packages
  default new fields/tables; newer schemas remain refused. Restore remaps parsed Markdown destinations,
  generates fresh ids/keys/derivatives and verifies originals. Historical uploaders retain attribution
  but no personal billing/ownership or rewards. Final Workspace/global admission is atomic; extraction
  uses existing hostile-archive, temporary storage and free-space limits, not a host disk reservation.
- [x] Portable Markdown/ZIP export contains authorized original files and safe relative names. Single
  and multi-entry exports preserve useful metadata; included Notes links resolve within the package.
  Existing Workspace backup hostility, atomic rollback and normalized round-trip tests apply.

**Evidence:** `attachments.test.ts`, `journal.test.ts`, `route-security.test.ts`, logging negatives,
`migration-0061.test.ts`, Workspace recovery/restore/allowlist tests and domain Markdown tests. Browser
Notes/Journal flow covers actual visual/source edits, privacy, upload/export/reload and draft recovery;
final suite results are recorded in ledger 35.1. No deployment-image, physical-device, assistive-tech or
whole-application security certification is claimed by those tests.

**Deferred gates:** portable import needs separate hostile ZIP/path/collision/bomb/confirmation tests;
physical deduplication needs independently reviewed ownership, reference counting, cleanup and privacy
oracle tests. New file categories/consumers need explicit policy/format/lifecycle review. A new derivative
recipe needs migration/regeneration design. None is enabled implicitly by the shared service.

## 36. Planned security gates — Recipes and MCP (2026-11-02)

Documentation-only assessment in [recipes-mcp-plan.md](recipes-mcp-plan.md), ledger 36.0. These are
**unchecked requirements for future implementation**, not newly implemented controls. Existing local-only
Document/OCR/AI and private-Journal rules remain normative until explicitly superseded by an owner decision.

- [ ] Recipes has independent server-side tool/capability and same-Workspace object/reference guards,
  transaction-time authorization/revision checks, audit rollback and guest/foreign/disabled negatives.
  Its attachment policy/lifecycle preserves exact originals, central quotas and historical references;
  unrelated/private files remain inaccessible, and supported old backups still restore.
- [ ] Recipe-to-List transfer is explicitly reviewed, same-Workspace, bounded, fully atomic and idempotent.
  Both tools and source-read/target-edit access are rechecked with source/target revisions at commit.
  No silent merge, unit conversion, partial batch, changed purchased item or replayed duplicate addition.
- [ ] MCP transport, maintained SDK/auth implementation, credential issuance/expiry/rotation/revocation,
  OAuth resource/audience/scope, Origin/DNS-rebinding and deployment rules receive review before exposure.
  No cookie-CSRF weakening, browser cookie forwarding, MFA bypass, raw DB/SQL/shell access or arbitrary proxy.
- [ ] Delegated permissions intersect current actor, selected Workspace, role, tool, explicit grant and
  any shared-data policy, including inside write transactions and resumed requests. Disabled/IMPORTED
  identities and revoked grants cannot use tools; private Journal/admin/security/credential fields are
  excluded by default. Portable backups contain no grant/token/client-secret or cleanup-plan state.
- [ ] Any external AI/voice processing has an explicit category/provider/privacy decision before content
  leaves VMN, including who authorizes shared data. A generic MCP connection does not grant permission
  to transmit Documents/OCR/originals or private Journal. No runtime outbound processing added by the plan.
- [ ] Bulk cleanup proposals are exact, expiring, scoped, revision-checked and at-most-once; independently
  authenticated VMN user review is required. A model-supplied confirmation flag is not approval. No initial
  permanent purge, physical deduplication or rewrite of historical Runs. Audit and mutations are atomic.
- [ ] Treat record/tool content as untrusted data, never authority. Test prompt injection, foreign ids,
  stale/replayed plans, concurrent revocation, JSON-RPC bounds, token redaction, unintended private data
  exposure and real chosen-client interoperability. Voice functionality needs actual client testing.

Owner clarification (36.3) selects ordinary user read/write tasks through clients such as Claude.
This narrowly permits designing delegated external-client Procedure/Run, Recipe and grocery interaction;
Documents/OCR/private Journal and administration remain excluded. No runtime flow exists yet.

- [ ] MCP Procedure edits require current procedure.edit capability and preserve stable Step ids and
  historical Runs. “Step X done” resolves an actual authorized active RunStep and invokes the existing
  execution/audit rules, never a Procedure mutation or silent whole-Run completion.
- [ ] Serving projection uses authoritative exact decimal/rational arithmetic, bounded base/target
  servings and explicit handling of nonnumeric/unrepresentable quantities; no silent unit conversion,
  base-recipe rewrite or truncation. Both UI and MCP use the same application command.
- [ ] Meal creation stages and validates genuine image bytes before atomic Recipe/reference/List/audit
  changes. Partial failure and missing images are explicit. Stable operation ids prevent duplicate
  Recipes, uploads/charges and shopping entries; mismatched payload reuse and stale targets are refused.
- [ ] Ordinary explicitly requested user writes remain usable without the bulk-cleanup review gate;
  ambiguity is resolved before writes, grants never widen from conversational text, and cleanup remains
  a separate permission/catalog. Test actual Claude-compatible client behavior and image capability;
  MCP support alone is not evidence of speech recognition or image generation.

Owner then selected OpenAI API for Recipe image generation with a dedicated project key and initial
roughly $10 budget. This is the sole newly selected server-side external image-processing category.

- [ ] Provider key is a protected deployment secret or sealed credential, never sent to the browser,
  Claude/MCP client, logs, source control or Workspace exports. Access to configuration is reviewed;
  fixed official provider endpoint, no arbitrary host/image-URL proxy. Send only the recipe image prompt.
- [ ] Model/size/quality/input/output/time/retry/concurrency and generation-spend admission are bounded;
  concurrent jobs reserve admission, stable jobs prevent duplicated generations and uncertain billing
  outcomes are reconciled. Quotas include actual retained images/derivatives. Generated provenance is
  visible; originals remain byte-identical through downloads/exports/backup restore.
- [x] Return fixed generation error messages only after the relevant authorization checks. Keep
  provider error details and job internals out of MCP results. Reject access outside the grant
  without revealing generator configuration. A retry after an uncertain provider call returns
  the recorded status without redispatching.
- [ ] Desktop tailnet access still requires a scoped authenticated actor; local processes get no SQL or
  browser cookie access. Remote Claude connector calls are cloud-originated; any desktop-mediated phone
  route is tested explicitly. No public exposure/tunnel is created merely by enabling MCP.

ChatGPT follow-up: evaluate official Secure MCP Tunnel as an outbound-only connector on the existing
always-on container host. A VPS/public inbound listener is not required for that candidate transport.

- [ ] Verify actual ChatGPT custom-plugin and Platform tunnel entitlements/association; keep tunnel
  runtime credentials separate and least-privileged. Relay discovery/session ids never replace VMN
  actor authentication, grant revocation or transaction-time authorization. Portable backups exclude
  transport credentials. Review OAuth authorization-server reachability separately from tunneled MCP.
- [ ] Test container-host private routing, outbound TLS, reconnect/replay/timeouts/revocation and mobile
  operation with no desktop running. No public listener, VPS, Tailscale route or IP allowlist is created
  automatically. Native voice-tool interoperability is verified independently of mobile text support.

Security surface changed by this assessment: **NO**. Implementing it will add new credentials,
permission boundaries and sensitive data flows and must update these gates with concrete evidence.

### MCP issuer consistency and released tunnel-client review (36.7, 2026-11-05)

**Security impact: LOW, protocol metadata correction.** The owner approved the minimal issuer fix,
targeted tests and deployment documentation after the [compatibility report](mcp-tunnel-oauth-review.md).
No new route, credential type, permission, resource alias, outbound call or tunnel is introduced.

- [x] PRMD `authorization_servers[0]` reuses the SDK-generated AS `issuer`, including its root slash.
  `PUBLIC_ORIGIN`, cookie Origin checks, browser authorization and stored `/mcp` resource are unchanged.
  Tests assert exact equality, endpoint URLs, scopes/grants/S256/`none`, challenge discovery and
  independence from hostile Host/forwarded headers. No Harpoon URI is advertised by VMN.
- [x] HTTP protocol negatives retain public-only DCR, safe callback registration, SDK redirect/PKCE
  checks, authenticated same-origin consent, MFA gating and exact resource binding. Foreign/tunnel/
  Harpoon audiences remain refused at authorization, exchange and refresh. Disabled MCP exposes none
  of its routes; unknown state-changing requests still encounter ordinary CSRF validation first.
- [x] Code/refresh replay revokes the grant; wrong verifier/client/callback/resource does not issue
  tokens. Tests cover token-issue rollback, refresh scope policy, rotation/concurrent replay and
  30-day refresh/90-day grant bounds. Logging/audit capture excludes code/verifier/access/refresh
  values. Existing scoped MCP role/tool/Workspace and transaction-time authorization tests remain.
- [x] Desktop and phone browser tests preserve a pending consent URL through password and TOTP,
  require explicit Workspace selection, support decline and renewed consent, and revoke the grant.
- [ ] Live integration remains a separate gate: pin/verify released v0.0.19, same-origin private HTTPS
  target, independent browser/container tailnet routing, tagged OAuth catalog, actual hosted DCR
  `none`, canonical resource/issuer round trip, refresh and revocation. No master-only forwarding
  allowlist, plaintext/TLS exception, static MCP bearer or broadened proxy/Origin trust is approved.
- [ ] Validate the documented Docker hardening/UID/file permissions against the selected image in
  an isolated, separately authorized test. No published port, public relay, production data or host
  software installation. Keep raw HTTP logging/payload capture off. OpenAI receives MCP and OAuth
  artifacts in that future flow; transport/runtime credentials remain separate from VMN OAuth and
  Recipe image billing. Cleanup must revoke both the test VMN grant and dedicated tunnel credential.

Evidence and exact test results are recorded in ledger 36.7. No live Unraid/container/credential
changes were made; the unchecked deployment gates are not claimed by local unit/browser tests.

Release verification (0.12.0, owner release 54, 2026-11-05): main CI `42088405901` and tagged Release
`42090068064` passed cleanly: 212 files/1,644 tests, 28 browser scenarios/2 intentional skips, audit/
lint/typechecks, both native build/smoke/scans, signing/CycloneDX and exact-image version/revision/
populated-upgrade checks from all three pinned predecessors (immediate predecessor 0.11.8).
Independently inspected index `sha256:0c288f171664aaab7d1871340ecb928ed23e866eeaded14b24bc580c4abc8168`
contains amd64/arm64; `0.12.0`, `0.12` and `latest` match. Signing evidence is the successful workflow,
not independent local cosign verification. GitHub Release is published stable; only repository version
pins/bookkeeping changed beyond the reviewed metadata work. No live deployment or new security surface.

### OAuth discovery routing (36.8, 0.12.1 preparation, 2026-11-05)

- [x] Exact authorization-server and `/mcp` protected-resource discovery paths and their single
  trailing-slash aliases return identical 200 JSON with unchanged issuer/endpoint/resource values.
  Regression tests run with a real static SPA fixture, HTML Accept headers and query strings.
- [x] Unknown `/.well-known/` paths return 404 JSON rather than successful SPA HTML; MCP-disabled
  discovery remains 404 for both spellings. Ordinary client-side routes still render the SPA.
- [x] Reviewed SDK DCR and VMN client store against RFC 7591 sections 2/3: 201 JSON client information,
  no public-client secret, 400 JSON metadata errors, explicit `none` required (omission defaults to
  unsupported `client_secret_basic` in the RFC), and returned server-selected grants/response types.
  Existing redirect validation, limits, PKCE, consent/MFA and authorization are unchanged.

Security impact LOW: discovery aliases and fail-closed fallback correction only; no new credential
kind, permission boundary, outbound flow, public exposure or authentication exemption. No registration
implementation or validation change. Test results and remaining release/live integration gates are in
ledger 36.8; preparation creates no publication/deployment and does not increment the owner count.

Release verification (0.12.1, owner release 55, 2026-11-05): main CI `42102541182` and tagged Release
`42105269169` passed all gates on source `a76c70d7410b171ace8f324ba524701e1111d092`: 212 files /
1,652 tests, 28 browser scenarios / two intentional skips, audit/lint/typecheck, native amd64/arm64
build/smoke/scans, keyless signing/CycloneDX and exact-image version/revision/smoke with all three
populated upgrades (immediate predecessor 0.12.0). Independently inspected both architectures in index
`sha256:240e2eb3e6ac20a5c2b7b4ffd528a6cfc418b88eb3e6362e714deae855f16519`; version/minor/latest
match. Signing evidence is the successful workflow, not an independent local cosign check. GitHub
Release is published stable, not draft. Final bookkeeping adds no security surface; no live deployment.

## Per-task security completion block

For security-sensitive tasks, add/update a section in this file:

### Security check: <feature>
**Threat surface:**  
**Controls added:**  
**Negative tests:**  
**Secrets/data involved:**  
**Logging review:**  
**Authorization review:**  
**Open risks:**  
**Reviewed:** YYYY-MM-DD


---

## 13. Locked V1 authentication policy

The following choices are mandatory V1 behavior:

- public registration is disabled;
- account creation begins with an ADMIN-created invitation to a required email address;
- invitation acceptance must prove/use that invited email;
- TOTP is optional and user-activated, but built in from V1 (not mandatory for now); the pre-MFA state holds no session at all (challenge token only);
- an account with TOTP enabled receives no normal application/Workspace access until the TOTP challenge succeeds;
- whether TOTP is required is decided by a central server-side policy, so mandatory enforcement can be introduced later without redesign;
- password recovery is admin-assisted only in V1;
- TOTP reset (lost device) is admin-assisted, audited, removes the TOTP credential and recovery codes, and invalidates existing sessions;
- there is no unauthenticated password-reset email flow in V1;
- there is no "remember this device" MFA bypass in V1 unless separately approved;
- Apple and GitHub login are planned but deferred (Microsoft possible later) and require a new account-linking/MFA security review before implementation.

### Security check: invite-only account bootstrap
**Threat surface:** invitation theft, token replay, account squatting, email mismatch, invitation enumeration.  
**Controls required:** CSPRNG token, expiry, single use, revocation, token hashing where practical, target-email binding, generic error handling, audit trail, no token logging.  
**Negative tests:** expired invite; replayed invite; revoked invite; wrong email; unauthorized invite creation.  
**Secrets/data involved:** invite token, email address.  
**Logging review:** invitation token must be redacted.  
**Authorization review:** only ADMIN capability can issue/revoke invitations.  
**Open risks:** email delivery channel security is external to the application.  
**Status (2026-09-26):** complete (steps.md 2.2/2.3).  
**Implemented controls:** 256-bit CSPRNG token, SHA-256 at rest, `/invite/{token}` path (redacted in logs), TTL (default 72 h, max 720 h), supersede-on-reissue, single-outcome DB constraint, generic resolve error, ACTIVE-server-admin check inside use-cases, token never returned to the inviter, atomic security events, append-only event table, bootstrap refused once an admin exists and limited to one live link; acceptance is POST-only, validates the link before hashing, and creates User + credential + acceptance + events in one `BEGIN IMMEDIATE` transaction (single use under concurrency); bootstrap links are rejected at resolve and accept time once any server admin exists; acceptance never creates a session; admin endpoints require a session and the ACTIVE-server-admin check in the use-case.  
**Negative tests (implemented):** replay, concurrency (3 parallel accepts → 1 user), expired/revoked/superseded, email taken in between, bootstrap after admin exists, unknown/malformed tokens, extra body fields, USER calling admin list/issue/revoke, unauthenticated admin calls, missing/foreign `Origin`.  
**Reviewed:** 2026-09-26

### Security check: optional user-activated TOTP
**Threat surface:** challenge bypass through API routes, SSE, Knot resolution, stale session, alternate login path; enrollment race; attacker with a stolen session enabling TOTP to lock the owner out; attacker disabling TOTP (downgrade); recovery-code brute force.  
**Controls required:** explicit restricted pre-MFA session state for TOTP-enabled accounts; centralized middleware/policy denies normal resources until the TOTP challenge is satisfied; re-authentication to enable TOTP or regenerate recovery codes; re-authentication plus OTP/recovery code to disable; rate limits; audit events for enable/disable/recovery-code use/regeneration/admin reset.  
**Negative tests:** pre-MFA session of a TOTP-enabled account cannot access Workspace API, subscribe SSE, resolve Knot target details, or call admin routes; cannot promote session via client flag; TOTP cannot be disabled without OTP/recovery code; TOTP cannot be enabled without re-authentication; used recovery code is rejected.  
**Secrets/data involved:** TOTP seed, OTP values, recovery codes.  
**Logging review:** seed, OTP and recovery codes never logged.  
**Authorization review:** MFA gate must be server-side and centralized.  
**Open risks:** accounts that have not enabled TOTP (including ADMIN accounts) are protected by password only — consider an enforcement policy for ADMIN later; future OAuth/OIDC login paths require explicit policy because provider flows may not automatically pass through credential 2FA hooks.  
**Status (2026-09-26):** implemented (steps.md 2.4), except admin reset (2.5).  
**Implemented controls:** own use-cases on reviewed primitives (Better Auth `twoFactor` plugin rejected: no replay protection, reversible non-atomic backup codes, password-only disable, trust-device feature); no session before the challenge — the password step yields only a 256-bit challenge token (hash at rest, 5 min, 5 attempts, single use, cookie `HttpOnly`/`Secure`/`Strict`, `Path=/api/auth/mfa`); full session issued by Better Auth only after a valid factor; replay protection via last accepted time step; account lock after 10 consecutive wrong codes (15 min doubling to 24 h) with recovery codes still usable; per-client and per-account rate limits; seed encrypted (AES-256-GCM, HKDF from `DATA_ENCRYPTION_KEY`, user id as AAD); 80-bit recovery codes hashed, atomic single use; password for enable/regenerate, password + factor for disable; all sessions replaced on enable/disable; security events for every step.  
**Negative tests (implemented):** `packages/database/src/mfa-use-cases.test.ts`, `apps/server/src/http/mfa.test.ts` — challenge cookie (also disguised as session cookie) rejected by session, account and admin routes; client `mfaVerified` flag rejected; forged/missing/expired/exhausted/used challenge; replay; disable without factor; enable without password; used recovery code; concurrent recovery-code use; disabled user after password step; no secrets in logs. SSE/Knot routes do not exist yet — their tests must include the challenge-only case.  
**Reviewed:** 2026-09-26

### Security check: admin-assisted recovery
**Threat surface:** malicious/compromised admin, stolen admin session, privilege abuse, stolen reset token, active-session persistence, downgrade of a user's TOTP, social engineering of admins.  
**Controls required:** explicit ADMIN capability, short-lived single-use recovery flow, audit trail, session invalidation, TOTP credential and recovery codes removed when TOTP is reset.  
**Controls implemented (2026-09-26, Step 2.5):** server-admin capability checked in the use-case; step-up (admin password + admin TOTP if enabled) per recovery; no self-recovery via the admin path; link emailed only to the account's own address and never shown to the admin; 256-bit token, SHA-256 at rest, 60 min, single use, superseded on re-issue; TOTP-only reset additionally needs the user's current password; completion atomically applies the reset, deletes TOTP + recovery codes, invalidates MFA challenges and deletes every session of the user; per-client and per-admin rate limits; security events for issue/supersede/complete/reset; operator CLI fallback attributed to `cli:admin-recover`; self-service password change revokes all sessions.  
**Negative tests:** non-admin, disabled admin, wrong admin password, missing admin TOTP, self-target, unknown/disabled/TOTP-less target; used/expired/superseded/malformed token; TOTP reset without or with wrong current password; old sessions rejected after completion; concurrent completion (`packages/database/src/recovery-use-cases.test.ts`, `apps/server/src/http/recovery.test.ts`).  
**Secrets/data involved:** recovery token (link), new password.  
**Logging review:** `/recover/{token}` and `/api/recoveries/{…}` redacted in request logs; tokens travel in JSON bodies for API calls; verified by log capture.  
**Authorization review:** separate server-admin capability, independent of Workspace roles; enforced in `issueAccountRecovery`.  
**Open risks:** an admin who also controls the user's mailbox (or an operator with shell access) can take over accounts — inherent to admin-assisted recovery, visible in the audit trail; users who lost mailbox access need an out-of-band operator process; no admin UI yet; administrative social engineering remains an operational risk (admins should verify the requester through a second channel before starting a recovery).  
**Reviewed:** 2026-09-26

### Security check: application skeleton (Step 1.1)
**Threat surface:** HTTP server baseline (headers, static file serving, SPA fallback), SQLite file handling, dependency supply chain, CI.  
**Controls added:** `@fastify/helmet` (CSP with `frame-ancestors 'none'`, `object-src 'none'`, `nosniff`, `Referrer-Policy: no-referrer`); `Cache-Control: no-store` on `/api/*`; unknown `/api/*` routes return JSON 404, never the SPA shell; `trustProxy: false`; default bind `127.0.0.1`; logger redacts `authorization`/`cookie`/`set-cookie`; SQLite `foreign_keys=ON`, WAL, DB dir 0700 / file 0600; layer boundaries enforced by pnpm isolation + ESLint; pnpm `allowBuilds`, `minimumReleaseAge`, `trustPolicy`; exact version pins + lockfile; CI with SHA-pinned actions, `permissions: contents: read`, `persist-credentials: false`, `pnpm audit --audit-level high`; Dependabot.  
**Negative tests:** unknown API route is not served the SPA shell; FK violation rejected; forbidden cross-layer imports fail lint (verified manually).  
**Secrets/data involved:** none yet (no auth, no secrets, empty schema).  
**Logging review:** request logs contain method/URL/host/remote address only; credential headers redacted. URL-path token redaction (Knot) must be added with Step 7.1 / 1.2.  
**Authorization review:** no protected resources exist yet; boundaries keep DB/auth code out of the web client.  
**Open risks:** HSTS off until HTTPS termination is configured (resolved in 10.3); moderate advisory GHSA-67mh-4wv8-2f99 in dev-only `drizzle-kit` dependency chain; CSP `style-src` allowed `'unsafe-inline'` (helmet default) — tightened to `'self'` in 8.3; validated configuration and fail-closed startup pending (1.2).  
**Reviewed:** 2026-09-26

### Security check: configuration and secret handling (Step 1.2)
**Threat surface:** misconfigured production running with development defaults, weak/placeholder secrets, secrets leaking through logs, error messages or serialized config objects, `.env` files switching modes, token-bearing URLs in request logs.  
**Controls added:** Zod env schema with frozen result; explicit `NODE_ENV`; production requires `AUTH_SECRET`/`PUBLIC_ORIGIN`/absolute `DATABASE_PATH` with no fallback; https-only public origin (loopback exception); min-length + placeholder rejection for `AUTH_SECRET`; `Secret` wrapper redacting `toString`/JSON/`inspect`; error messages list variable names only; production never loads `.env`; request log serializer with URL/token/query redaction and header redaction; debug/trace logging rejected in production.  
**Negative tests:** see `apps/server/src/config/config.test.ts` and `apps/server/src/logging.test.ts` (missing/unknown mode, each missing production variable, weak/placeholder secret, insecure origin, relative DB path, debug logging, no secret in errors/serialization/logs).  
**Secrets/data involved:** `AUTH_SECRET`; future SMTP credentials (9.1) must use the same wrapper.  
**Logging review:** request logs contain method, redacted URL, remote address; no headers except redacted paths. Error objects logged by Fastify must not carry credentials — review when auth errors are introduced.  
**Authorization review:** not applicable (no protected resources yet).  
**Open risks:** env-based secret injection is visible to processes that can read the app's environment — prefer Docker secrets / files when deploying (10.1); redaction pattern must be extended for every new token route; ephemeral development secrets are process-local by design.  
**Reviewed:** 2026-09-26

### Security check: internal User model (Step 2.1)
**Threat surface:** duplicate accounts via email case/Unicode variants, display-name spoofing in audit history, guessable/sequential user ids, identity tied to an external provider, invalid rows written around application validation.  
**Controls added:** server-generated UUIDv4 ids; normalized unique email; display-name character policy; DB CHECK constraints + unique index; status is application-owned (`input: false` required when Better Auth is configured); identity stays in `users.id`, credentials go to Better Auth `account` rows.  
**Negative tests:** duplicate normalized email rejected; malformed emails/ids rejected; bidi/control display names rejected; raw-SQL rows violating constraints rejected (`packages/domain/src/user.test.ts`, `packages/database/src/user-repository.test.ts`).  
**Secrets/data involved:** email addresses and display names (personal data). No credentials yet.  
**Logging review:** no logging added; emails must not be logged at info level in later auth flows.  
**Authorization review:** no endpoints yet. Future: only ADMIN may change `status`; users must not change their own status or email without a verified flow.  
**Open risks:** lower-casing the local part assumes case-insensitive mailboxes (true for mainstream providers); `image` column exists for Better Auth compatibility and must not be rendered as an arbitrary URL without review; DISABLED must also revoke active sessions once sessions exist (2.3).  
**Reviewed:** 2026-09-26

### Security check: transactional email (Step 9.1)
**Threat surface:** header/recipient injection, mail sent to unintended recipients, cleartext SMTP exposing invitation links and credentials, nodemailer file/URL content loading (SSRF/file read), secrets or tokens leaking via delivery errors.  
**Controls added:** text-only messages; recipient must be a single normalized address; subject CR/LF rejected; nodemailer `disableFileAccess`/`disableUrlAccess`, no raw messages; TLS ≥1.2 with certificate verification; STARTTLS required by default in production, cleartext only to loopback relays; SMTP password in `Secret`; `EmailDeliveryError` carries only a reason code; nodemailer logging disabled.  
**Negative tests:** `packages/email/src/smtp-email-sender.test.ts`; SMTP config cases in `apps/server/src/config/config.test.ts`.  
**Secrets/data involved:** SMTP password; recipient addresses; invitation links in message bodies (2.2).  
**Logging review:** adapter logs nothing; callers must not log recipients at info level or message bodies at any level.  
**Authorization review:** no endpoint sends arbitrary email; only application use-cases (invitations) call the port.  
**Open risks:** mailbox security and transport between mail servers are outside the app; link-scanning mail gateways may fetch invitation URLs (acceptance must require a POST, never act on GET — 2.2); nodemailer has a history of advisories — keep Dependabot/audit gating.  
**Reviewed:** 2026-09-26

### Security check: server-admin bootstrap CLI (Step 2.2)
**Threat surface:** creating an admin-granting link outside the app; link exposure in terminals/shell history; repeated bootstrap after setup.  
**Controls added:** refuses once any server admin exists; supersedes all pending bootstrap links; link written to stdout only (never logged/emailed); requires validated configuration (fails closed in production); security event attributed to `cli:admin-bootstrap`.  
**Negative tests:** bootstrap refused with existing admin; second bootstrap invalidates first link (`packages/database/src/invitation-use-cases.test.ts`).  
**Secrets/data involved:** invitation token (in printed link).  
**Logging review:** no logger in the CLI; token only in stdout.  
**Authorization review:** requires shell access with the production environment — equivalent to full server control already.  
**Open risks:** terminal scrollback/recording. (Acceptance rejects bootstrap invitations once an admin exists — implemented in 2.3.)  
**Reviewed:** 2026-09-26

### Security check: local password login and sessions (Step 2.3)
**Threat surface:** credential guessing (online, distributed), account enumeration, password hash theft/cracking, session theft/fixation, CSRF on login/logout/admin actions, open redirects, hidden endpoints of the authentication library (sign-up, profile/email change, password reset, account linking), spoofed client IPs defeating rate limits, disabled accounts keeping access, leaking tokens/passwords into logs or responses.  
**Controls added:** Better Auth 1.7.6 reviewed (advisories, defaults); its HTTP handler is not mounted — only `POST /api/auth/sign-in`, `POST /api/auth/sign-out`, `GET /api/auth/session` call `auth.api.*`; sign-up/email change/delete/linking disabled, `status`/`serverAdmin` not writable (`input: false`); Argon2id (m=64 MiB, t=3, p=1) replacing default scrypt; 15–128 character passwords; generic `401 invalid_credentials`; per-client (10/min) and per-account (10/15 min) sign-in limits plus global 300/min; client IP only from the socket via a server-set internal header (Better Auth never sees `X-Forwarded-For`); session token stripped from responses, `callbackURL` rejected; session rotation on login; `__Secure-` + `HttpOnly` + `Secure` + `SameSite=Strict` cookie; idle 7 d / absolute 30 d; per-request user status check; `Origin` guard on every state-changing request; JSON-only bodies; `cookieCache` off; telemetry off; LOGIN_SUCCEEDED/LOGIN_FAILED/LOGOUT security events (success event written before the cookie is issued).  
**Negative tests:** `apps/server/src/http/auth.test.ts` (identical failure responses, rate limits per IP and per account, tampered/unsigned cookies, DB token without signature, idle/absolute expiry, disabled user, rotation, origin variants, non-JSON body, unreachable Better Auth endpoints, no secrets in logs); `packages/auth/src/password-hashing.test.ts`; `packages/domain/src/password.test.ts`; e2e cookie attributes in Chromium.  
**Secrets/data involved:** passwords (transient), Argon2id hashes (`accounts.password`), session tokens (`sessions.token`, cookie), `AUTH_SECRET` (cookie HMAC), client IP and user agent in `sessions`.  
**Logging review:** request logs contain method, redacted URL, status; failed sign-ins log an event marker without email; Better Auth messages are forwarded without structured arguments ("User not found", "Invalid password"); unexpected errors logged as type + stack frames only. Verified by capturing all log output in the HTTP test suite.  
**Authorization review:** session → ACTIVE User resolution is centralized in `authenticate()`/`requireUser` (`apps/server/src/http/session.ts`), which is also the seam for the 2.4 TOTP gate; admin capabilities are checked in the use-cases.  
**Open risks:** behind a reverse proxy without `TRUSTED_PROXIES` (available since 10.3, preset in the Compose deployment) all clients share one address and per-client limits become global (DoS of sign-in by one attacker); per-account limit lets an attacker temporarily block a known account's sign-in (bounded to 15 min windows); session tokens are stored unhashed (a DB leak plus `AUTH_SECRET` allows session forgery — protect both; rotate `AUTH_SECRET` after suspected compromise); no breached-password blocklist; in-memory rate-limit state resets on restart (sensitive limits persisted since 2.9); password change and privilege-change session rotation not yet implemented; `BETTER_AUTH_TELEMETRY` env var would override the explicit telemetry opt-out — do not set it.  
**Reviewed:** 2026-09-26

### Security check: encryption at rest for TOTP secrets (Step 2.4)
**Threat surface:** database or backup theft yielding usable authenticator seeds; ciphertext swapped between users; key reuse across purposes; key loss.  
**Controls added:** `DATA_ENCRYPTION_KEY` (≥32 chars, production-required, distinct from `AUTH_SECRET`); HKDF-SHA256 with a purpose label derives the AES-256-GCM key; random 96-bit IV per seal; `totp-secret:<userId>` as associated data; versioned format `v1.<iv>.<ciphertext>.<tag>`; any failure to open is treated as a wrong code (no oracle); DB CHECK on the format.  
**Negative tests:** `packages/auth/src/secret-box.test.ts` (wrong context, wrong key, tampered IV/ciphertext/tag, malformed input); config tests (missing, short, placeholder, equal to `AUTH_SECRET`).  
**Secrets/data involved:** `DATA_ENCRYPTION_KEY`, TOTP seeds.  
**Logging review:** neither key nor seeds are logged; `Secret` wrapper redacts the key.  
**Authorization review:** only the MFA use-cases open sealed secrets, for the owning user.  
**Open risks:** key and database together (same host) defeat the encryption — it protects stolen DB files/backups, not a compromised server; losing or changing the key disables every enrolled authenticator (users fall back to recovery codes / admin reset in 2.5); no rotation tool yet; development without a configured key uses a per-process key.  
**Reviewed:** 2026-09-26

### Security check: Workspaces and Memberships (Step 3.1)
**Threat surface:** cross-Workspace data access, horizontal escalation (acting on another Workspace's members through one's own), vertical escalation (self-promotion, non-admins managing members), probing Workspace ids, leaking other members' contact data, account enumeration through "add member by email", orphaned Workspaces without an admin, TOCTOU between authorization check and write, removed/disabled members keeping access, unaudited role changes.  
**Controls added:** centralized role → capability table and `canCreateWorkspace` (`packages/permissions`); single authorization entry point `authorizeWorkspace` (ACTIVE actor + Membership + capability) used by every Workspace use-case; non-member and unknown id both `404 workspace_not_found`; membership mutations run in `BEGIN IMMEDIATE` transactions that re-read the actor's current role and ACTIVE status, verify the target belongs to the same Workspace, keep ≥1 ACTIVE ADMIN and write the security event atomically; emails/status of members only for members who manage the Workspace; unknown and DISABLED accounts both reported as `unknown_account`; add-member rate limit 30/15 min per client; strict Zod bodies (unknown fields rejected), lower-case UUIDv4 path ids, role enum; server admins get no implicit Workspace access; DB: composite PK (one Membership per user/Workspace), role CHECK, FKs without cascade (a Workspace with members cannot be deleted).  
**Negative tests:** `packages/database/src/workspace-use-cases.test.ts` (29: creation by non-admin/Workspace-ADMIN/disabled admin, cross-Workspace for every use-case, horizontal A→B, no implicit server-admin access, GUEST/USER/EDITOR vertical escalation, GUEST cannot list members, contact data hidden, in-transaction re-check after concurrent demotion, disabled actor, last-admin removal/demotion incl. disabled co-admin, duplicate/unknown/disabled targets, removal effective immediately, audit rollback atomicity, DB constraints); `packages/permissions/src/policy.test.ts` (exact matrix, monotonic roles, unknown role fails closed); `apps/server/src/http/workspace.test.ts` (12: 401 on every route, Origin guard, 403/404 mapping, identical 404 bodies, same-session revocation after removal, demotion, strict input validation, rate limit); e2e Workspace creation. Mutation checks: removing the capability check, the create check, the in-transaction actor guard, the last-admin check, the ACTIVE check or the contact-data filter each fails tests.  
**Secrets/data involved:** member emails and account status (personal data), Workspace names.  
**Logging review:** no new log statements; emails travel in JSON bodies, never in URLs; security event metadata holds user ids, roles and Workspace names only.  
**Authorization review:** HTTP handlers only authenticate (`requireUser`) and translate; all Workspace authorization is in `packages/application/src/workspaces/use-cases.ts` via `packages/permissions`.  
**Open risks:** "add member by email" tells a Workspace ADMIN whether an ACTIVE account exists for an address (accepted: invite-only system, admins are trusted, rate-limited and audited); Workspace names are stored in security-event metadata on rename (not secret, but personal wording persists); members cannot leave a Workspace on their own unless they are an admin; disabling the only ACTIVE admin of a Workspace is refused (2.7), so no Workspace is left without a manager; no Workspace deletion/archiving yet; SSE authorization and Procedure/Run capabilities still to come (3.2, 6.1).  
**Reviewed:** 2026-09-27

### Security check: Workspace role policy (Step 3.2)
**Threat surface:** over-broad default roles (GUEST executing or editing), scattered role checks drifting apart, members unable to withdraw from a Workspace, admins orphaning a Workspace by leaving.  
**Controls added:** full V1 capability matrix in `packages/permissions` (GUEST read-only: `workspace.view`, `procedure.view`, `run.view`; USER adds member list and Run start/execute/abort; EDITOR adds Procedure edit/restore; ADMIN adds member and settings management); tests pin the exact matrix, GUEST's read-only set and the author/execute role sets; `leaveWorkspace` removes only the caller, requires membership, keeps ≥1 ACTIVE admin and is audited.  
**Negative tests:** `packages/permissions/src/policy.test.ts`; leave cases in `packages/database/src/workspace-use-cases.test.ts` and `apps/server/src/http/workspace.test.ts` (non-member 404, missing Origin 403, unauthenticated 401, last admin 409).  
**Secrets/data involved:** none new.  
**Logging review:** no new log output.  
**Authorization review:** Procedure/Run capabilities are defined but not yet enforced anywhere because those features do not exist; Steps 4/5 must use `authorizeWorkspace` with them and add negative tests per capability.  
**Open risks:** matrix decided from the documented intent, pending product review (steps.md 3.2); SSE authorization not yet implemented (6.1); a Workspace can no longer lose its only ACTIVE admin through account disabling (refused since 2.7).  
**Reviewed:** 2026-09-27

### Security check: local test environment (`test-env/`, 2026-09-27)
**Threat surface:** a demo instance with known accounts reachable by others; generated secrets or the demo password committed or world-readable; cleanup killing unrelated processes or deleting outside its directory; demo data created through a privileged backdoor.  
**Controls added:** binds to `127.0.0.1` only; runs in production mode (same config validation, Secure cookies, Origin guard, rate limits); secrets from `openssl rand`, stored with the DB, log and credentials in `.var/test-env/` (git-ignored, dir `0700`, files `0600`); one random demo password per install (no fixed password in the repository); demo data is created only through the public HTTP API, the bootstrap CLI and real invitation emails — no seeding code with database access exists; `uninstall.sh` kills only a PID whose command line is this repository's server, stops Mailpit only if it started it, and deletes only the expected state path.  
**Negative tests:** manual — the GUEST demo account gets `403` on the member list, the outsider account gets `404` for the Household Workspace, and the demo password does not appear in the server log. Full install → stop → restart → uninstall cycle verified; the development database stays untouched.  
**Secrets/data involved:** throwaway `AUTH_SECRET`/`DATA_ENCRYPTION_KEY`, demo password (plaintext in `credentials.txt`, by design).  
**Logging review:** server log in `.var/test-env/server.log` at `info`; no passwords or tokens (verified).  
**Authorization review:** unchanged application rules; the environment adds no routes.  
**Open risks:** anyone with access to the local user account can read the demo credentials (acceptable for throwaway data); never reuse it for real data or expose the port.  
**Reviewed:** 2026-09-27

### Security check: Procedures (Steps 4.1, 3.3)
**Threat surface:** authoring by roles without `procedure.edit`, reading or changing Procedures of another Workspace by id (IDOR), stored XSS through title/description/tags/icon, spoofed text via bidi/control characters, lost updates between concurrent editors, unbounded content/number of Procedures, hard deletion destroying history, unaudited or partially audited changes.  
**Controls added:** `procedure.view` / `procedure.edit` via `authorizeWorkspace` plus in-transaction re-check (`ActorGuard`); every repository query scoped by Workspace id + Procedure id + not deleted; plain-text fields with control/bidi rejection and length bounds (domain + DB CHECKs); icons only from `PROCEDURE_ICONS` (domain + DB CHECK), web renders text via React escaping; optimistic concurrency (`expectedRevision`, conditional UPDATE); per-Workspace limit 1000; soft delete with actor/time, no cascading FKs; `audit_events` append-only (triggers), written in the same transaction; strict Zod bodies rejecting unknown fields such as `id`/`workspaceId`.  
**Negative tests:** `packages/domain/src/procedure.test.ts`; `packages/database/src/procedure-use-cases.test.ts` (17); `apps/server/src/http/procedure.test.ts` (8); mutation checks listed in steps.md 4.1.  
**Secrets/data involved:** user-authored Procedure text (may contain household/operational details — Workspace-confidential).  
**Logging review:** no new log statements; Procedure text only in request bodies, which are not logged; audit metadata holds title, field names and revision numbers only.  
**Authorization review:** HTTP layer only authenticates and parses; all authorization in `packages/application/src/procedures/use-cases.ts` using `packages/permissions`.  
**Open risks:** titles are copied into audit metadata on create/delete (Workspace-confidential text persists in the append-only log even after deletion — acceptable, readable only by future authorized history views); no audit history UI yet; restore (4.5) re-checks `procedure.restore` and the Workspace scope, counts against the limit and is audited (`PROCEDURE_RESTORED`) — implemented 2026-09-27; reading a deleted Procedure before restoring (8.9) needs the same `procedure.restore` capability, is Workspace-scoped and only finds soft-deleted rows.  
**Reviewed:** 2026-09-27

### Security check: Procedure Sections and Steps (Step 4.2)
**Threat surface:** IDOR through client-supplied Section/Step ids (moving or overwriting another Procedure's or Workspace's items), id confusion between Sections and Steps, client-chosen ids on create, a partial update body wiping the structure, oversized structures and bodies, invalid policy/flag values, stored XSS in Section/Step text.  
**Controls added:** ids validated syntactically (UUIDv4, unique across kinds) and, inside the `IMMEDIATE` transaction, against the Procedure's own current items; new ids only server-generated; composite FK keeps each Step inside its own Procedure's Sections; update requires the complete `sections` array; ≤50 Sections / ≤200 Steps, 1 MiB body limit on create/update only; enums and lengths enforced in domain and DB CHECKs; plain-text rendering in the web client; one audit event per save with a structural change summary (no text copies).  
**Negative tests:** `packages/domain/src/procedure-structure.test.ts`, `packages/database/src/procedure-structure-use-cases.test.ts`, structure cases in `apps/server/src/http/procedure.test.ts`; mutation checks listed in steps.md 4.2.  
**Secrets/data involved:** user-authored Section/Step text (Workspace-confidential).  
**Logging review:** no new log statements; bodies are not logged.  
**Authorization review:** unchanged capabilities (`procedure.view` / `procedure.edit`); structure writes go through the same guarded repository methods as Procedure content.  
**Open risks:** the 1 MiB body limit on two routes raises per-request parsing cost (bounded by the global rate limit and authentication); Section/Step rows are rewritten on every save, so nothing may reference them by foreign key (Run snapshots must copy — 5.1).  
**Reviewed:** 2026-09-27

### Security check: Procedure import/export and duplicate (Step 4.4)
**Threat surface:** malicious import files (prototype pollution, deep nesting, huge payloads, unknown fields, forged ids to overwrite other records, script-bearing icons/text, bidi spoofing, future/foreign formats), data leakage through exports (internal ids, users, emails, Workspace data), cross-Workspace copying without permission, download file-name/header injection.  
**Controls added:** versioned envelope checked first; strict Zod schema with coarse bounds; field-by-field mapping into the regular create use-case (domain rules, limits, `procedure.edit`, in-transaction re-check, new ids, one audited transaction with `origin`); Fastify's JSON parser rejects `__proto__`/`constructor` keys and malformed JSON; 1 MiB body limit and 30 imports / 15 min per client; exports contain only definition fields; duplicate restricted to the same Workspace (cross-Workspace = export + import with both permission checks); client-side download naming from a letters/digits/dashes slug, no server `Content-Disposition`.  
**Negative tests:** `packages/import-export/src/procedure-document.test.ts`, `packages/database/src/procedure-copy-use-cases.test.ts`, `apps/server/src/http/procedure-transfer.test.ts`, `apps/web/src/procedure-files.test.ts`, e2e future-version import.  
**Secrets/data involved:** Procedure definitions (Workspace-confidential) leave the server as files by design; they contain no personal data.  
**Logging review:** no new log statements; import bodies are not logged.  
**Authorization review:** export `procedure.view`, import/duplicate `procedure.edit`, all through `authorizeWorkspace`; Procedure ids resolved only within the route's Workspace.  
**Open risks:** exported files are outside the application's control once downloaded (anyone who can read a Procedure can already copy its content); the lockfile entries for the new workspace links were added by hand; verified 2026-09-27 with `pnpm install --frozen-lockfile` (no changes, supply-chain policies passed).  
**Reviewed:** 2026-09-27

### Security check: Run snapshots (Step 5.1)
**Threat surface:** falsifying history (editing a Run's copied definition or starter after the fact, deleting Runs), Runs changing when their Procedure changes, starting or reading Runs of another Workspace by id, GUESTs starting Runs, race between Procedure edit and snapshot, unbounded active Runs.  
**Controls added:** snapshot copied (not referenced) in one `IMMEDIATE` transaction together with the `RUN_STARTED` audit event (with `run_id`); DB triggers make snapshot columns and `run_sections` immutable and forbid deleting `runs`/`run_sections`/`run_steps`; `run.start` (USER+) / `run.view` (all roles) via `authorizeWorkspace` plus in-transaction re-check; every Run/Procedure lookup scoped by the route's Workspace id; ≤500 ACTIVE Runs per Workspace; responses expose the starter's display-name snapshot only.  
**Negative tests:** `packages/database/src/run-use-cases.test.ts` (12), `apps/server/src/http/run.test.ts` (3); mutation checks in steps.md 5.1.  
**Secrets/data involved:** Run snapshots of Workspace-confidential Procedure text; starter display names.  
**Logging review:** no new log statements.  
**Authorization review:** HTTP only authenticates/parses; authorization in `packages/application/src/runs/use-cases.ts` via `packages/permissions`.  
**Open risks:** state columns are intentionally writable for 5.2/5.4 — their transitions must go only through audited use-cases; completed-Run immutability (5.6) still to be enforced; an operator with direct DB file access can drop triggers (DB-level protections guard the application, not the host).  
**Reviewed:** 2026-09-27

### Security check: Step state changes (Step 5.2)
**Threat surface:** unauthorized execution (GUESTs, non-members, other Workspaces), IDOR by combining a Step id with another Run or Workspace, lost updates between collaborators, bypassing reason policies by calling the API directly, spoofed or oversized reasons, forged actor/time, changing finished Runs, state change without audit.  
**Controls added:** `run.execute` via `authorizeWorkspace` + in-transaction re-check; Step looked up within the Run within the Workspace; `expectedState` compare-and-set plus conditional UPDATE; transition and reason rules evaluated server-side against the Step's immutable snapshot; reasons plain text ≤500 code points without control/bidi characters; actor and time taken from the session and the server clock only (strict body rejects anything else); DB CHECKs for actor/time/reason consistency; trigger freezes execution state of non-ACTIVE Runs; state change, Run revision and `STEP_STATE_CHANGED` audit event (with `run_id`, from/to/undo/reason) in one transaction; responses expose display names only.  
**Negative tests:** `packages/domain/src/step-transition.test.ts`, `packages/database/src/step-state-use-cases.test.ts` (12), `apps/server/src/http/run.test.ts`; mutation checks in steps.md 5.2.  
**Secrets/data involved:** reasons (free text, Workspace-confidential), actor names.  
**Logging review:** no new log statements; reasons appear only in request bodies (not logged) and audit metadata.  
**Authorization review:** HTTP only authenticates/parses; authorization in `packages/application/src/runs/use-cases.ts`.  
**Open risks:** any member with `run.execute` can undo anyone's change (by design: "any authorized Workspace user may continue an active Run"; every undo is audited with the actor); reasons are stored in audit metadata permanently.  
**Reviewed:** 2026-09-27

### Security check: Run completion and abort (Step 5.4)
**Threat surface:** completing Runs with unresolved required Steps (also via a race with a concurrent undo), GUESTs or non-members ending Runs, ending Runs of another Workspace by id, reopening or editing finished Runs, rewriting who ended a Run, unaudited endings.  
**Controls added:** `run.execute` / `run.abort` via `authorizeWorkspace` + in-transaction re-check; completion rule evaluated on current Steps inside the `IMMEDIATE` transaction; Run resolved within the Workspace; conditional update from ACTIVE only; end data from session and server clock; DB CHECKs for end-data consistency; trigger `runs_finished_immutable` freezes every column of finished Runs (plus the 5.2 Step freeze and 5.1 no-delete triggers); `RUN_COMPLETED` / `RUN_ABORTED` audit events with `run_id` in the same transaction.  
**Negative tests:** `packages/database/src/run-lifecycle-use-cases.test.ts` (10), `packages/domain/src/run.test.ts`, lifecycle scenario in `apps/server/src/http/run.test.ts`; mutation checks in steps.md 5.4.  
**Secrets/data involved:** abort reasons (free text), actor names.  
**Logging review:** no new log statements.  
**Authorization review:** authorization only in `packages/application/src/runs/use-cases.ts`.  
**Open risks:** any member with `run.abort` can abort anyone's Run (by design, audited); there is no correction workflow for mistakes in finished Runs (V1 decision).  
**Reviewed:** 2026-09-27

### Security check: live Run updates (Step 6.1)
**Threat surface:** eavesdropping on Runs of other Workspaces by subscribing with guessed ids, removed/demoted/disabled members or signed-out sessions keeping a live feed, pre-MFA state reaching the stream, cross-site EventSource requests (CSRF-style reads), data leakage through event payloads, connection exhaustion (per user, per process), missed updates making the UI show stale state as current, intermediary caching or buffering of the stream.  
**Controls added:** session required (`requireUser`, no session exists before the TOTP challenge); authorization through `authorizeRunSubscription` (`run.view`, Run scoped by Workspace id), with the same 404/403 answers as reading the Run; session (same id, lifetimes, revocation, User ACTIVE — without refreshing it) and authorization re-checked before every delivered event and at every 20 s heartbeat, failures close the stream; `SameSite=Strict` session cookie (cross-site EventSource carries no session); events are announcements only (revision, kind, Step id, display name, time) and content is refetched over the authorized API; events emitted only after commit, never for rejected writes; hub limits (10/user, 1000/process), 30 connects/min per client, 15 min lifetime, `204` for finished Runs, `preClose` shutdown; `Cache-Control: no-store`, `X-Accel-Buffering: no`; the revision read after subscribing closes the subscribe/commit race.  
**Negative tests:** `apps/server/src/http/run-events.test.ts` (unauthenticated, forged session cookie, MFA-challenge cookie, non-member, cross-Workspace Run id, malformed id, removed member, sign-out, per-user limit, payload without ids/emails/content), `packages/realtime/src/run-change-hub.test.ts`, notification case in `packages/database/src/run-lifecycle-use-cases.test.ts`; mutation checks in steps.md 6.1.  
**Secrets/data involved:** actor display names and change times of Workspace Runs.  
**Logging review:** no new log statements; the stream URL contains only Workspace/Run ids.  
**Authorization review:** HTTP layer authenticates and streams; authorization in `packages/application/src/runs/use-cases.ts` (`authorizeRunSubscription`).  
**Open risks:** re-checks run every 20 s, so a revoked session or removed member may receive announcements (no content) for up to one heartbeat; per-client connect limits need `TRUSTED_PROXIES` behind a proxy (10.3); the hub is in-process (multi-node deployments require a reviewed shared pub/sub — §12 trigger "multi-node deployments").  
**Reviewed:** 2026-09-27

### Security check: Knot links (Step 7.1)
**Threat surface:** guessing or brute-forcing tokens; token leakage via logs, Referer, browser history, screenshots or chat; a leaked token granting access to outsiders; enumerating Workspaces/targets through error differences; linking targets of another Workspace (IDOR) or confusing Procedure and Run ids; creating Knots without permission; reviving revoked Knots or retargeting existing ones; unbounded Knot creation; pre-MFA or signed-out access.  
**Controls added:** 256-bit CSPRNG tokens, SHA-256 at rest, link shown once; resolution only with a full session (no session exists before the TOTP challenge), token only in the POST body (Origin guard, 1 KiB, 30/min per client), then expiry/revocation, `authorizeWorkspace` with the target's view capability and target availability — every failure the same `404 knot_not_found`; target resolved within the Knot's Workspace at creation, type-consistent DB CHECK; `knot.manage` (EDITOR, ADMIN) via `authorizeWorkspace` plus in-transaction re-check; create/revoke audited in the same transaction (metadata: label, target type/id, expiry — never token or hash); triggers keep Knots undeletable and allow only a one-time revocation; ≤500 active Knots per Workspace, 30 creations / 15 min per client; `/knot/…` and `/api/knots/…` redacted in request logs; `Referrer-Policy: no-referrer`; the web client replaces the history entry after opening.  
**Negative tests:** `packages/database/src/knot-use-cases.test.ts`, `apps/server/src/http/knot.test.ts`, `packages/domain/src/knot.test.ts`, `apps/server/src/logging.test.ts`, e2e revoke; mutation checks in steps.md 7.1.  
**Secrets/data involved:** Knot tokens (bearer-like pointers, not credentials), Knot labels (Workspace-confidential text), target ids.  
**Logging review:** no new log statements; tokens never in API URLs; the page path is redacted.  
**Authorization review:** HTTP authenticates and parses; all decisions in `packages/application/src/knots/use-cases.ts`; the target page re-authorizes every request on its own.  
**Open risks:** a leaked, unexpired Knot tells a member of the Workspace where it points (by design) but nothing to others; reverse-proxy access logs may record `/knot/{token}` unless the operator redacts them (document in 10.x); the token remains in the browser history entry until the app replaces it (and if opening fails); openings are not audited; anonymous Knot access would need a new review (§12).  
**Reviewed:** 2026-09-27

### Security check: deployment, hardening and backups (Steps 10.1–10.3)
**Threat surface:** container escape or tampering via root/capabilities/writable image; secrets in images, Compose files, environment dumps or build context; spoofed `X-Forwarded-For` defeating rate limits (or, without proxy trust, one attacker throttling everyone); downgrade to HTTP; slowloris-style connections; token leakage through proxy access logs; unprotected or unrestorable backups; restoring over a live database (silent data loss); inconsistent file copies; uncontrolled migrations; stale dependencies/base images.  
**Controls added:** image pinned by digest, multi-stage build, server-only production dependencies, runs as `node` with `cap_drop: ALL`, `no-new-privileges`, read-only root FS, tmpfs `/tmp`, `/data` 0700; HEALTHCHECK on readiness; `*_FILE` secrets (absolute path, both-set rejected, contents never echoed) with Docker secrets in Compose; `TRUSTED_PROXIES` explicit IP/CIDR list (no `/0`, no host names, no "trust all") with Caddy on a fixed address and dynamic addresses in a separate range; HSTS for https origins; `Permissions-Policy`; request/connection timeouts; Caddy without access log and without compression (BREACH, SSE); backups through SQLite's online backup API, verified (integrity, foreign keys, schema), `0600`, self-contained, never overwriting; restore verifies first, refuses while any connection holds the database (exclusive-lock probe), keeps the replaced database; `migrate` backs up before applying pending migrations, server reports `migrations_pending` as not ready; CI builds the image and asserts non-root + fail-closed startup; Dependabot for the Docker base image and the Compose proxy image.  
**Negative tests:** `apps/server/src/config/config.test.ts` (proxy entries incl. `/0`, `*`, host names; HSTS only for https; file secrets: both set, relative path, unreadable, short content not echoed), `apps/server/src/http/hardening.test.ts` (HSTS/Permissions-Policy, forwarded client identity only from the trusted proxy — spoofing from elsewhere does not escape the limit, readiness with pending migrations), `packages/database/src/backup.test.ts` (WAL content included, modes, refusal while open — also idle with empty WAL, garbage/foreign/missing/same-file rejected without changes); container drill (steps.md 10.2).  
**Secrets/data involved:** `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, SMTP password (Docker secrets); complete database backups.  
**Logging review:** no new application log output; proxy access logs deliberately absent (Knot tokens).  
**Authorization review:** no new endpoints except public `GET /api/health/ready` (status and reason code only) and `GET /api/about` (11.1).  
**Open risks:** backups are only as safe as where operators store them (encryption off-host is documented, not enforced); `restore --force` bypasses the in-use check; secrets readable by the container user (inherent); better-auth's optional peer dependencies (drizzle-kit, vitest, esbuild) are resolved into the production tree (unused at runtime, ~60 MB); image vulnerability scanning beyond Dependabot is not automated; a single host — no high availability.  
**Reviewed:** 2026-09-27

### Security check: account status (Step 2.7)
**Threat surface:** a stolen admin session disabling or re-enabling accounts; an admin locking everyone out (self-disable, last admin); disabled users keeping live sessions, sign-in challenges, recovery links or invitations they issued (e.g. a compromised admin's pending server-admin invitations); Workspaces left without a manager; TOCTOU between check and write; account enumeration.  
**Controls added:** ACTIVE-server-admin check in the use-case and again inside the `IMMEDIATE` transaction; step-up (password + TOTP if enabled); no self-change; sole-Workspace-manager rule evaluated inside the transaction (refused, Workspaces named); disabling deletes sessions, consumes MFA challenges, revokes pending recoveries and pending invitations issued by the user — all with security events in the same transaction; enabling restores nothing; strict body, UUIDv4 path, 20 changes / 15 min per admin.  
**Negative tests:** `packages/database/src/account-admin-use-cases.test.ts`, `apps/server/src/http/account-admin.test.ts`; mutation checks in steps.md 2.7.  
**Secrets/data involved:** account emails and status (only to server admins); admin password / TOTP (transient step-up).  
**Logging review:** no new log statements; passwords only in request bodies (not logged).  
**Authorization review:** `listAccounts` / `setAccountStatus` in `packages/application/src/accounts`; the HTTP layer only authenticates and parses.  
**Open risks:** server admins see every account's email (inherent to administration); an admin can disable any other admin (both actions audited); no server-admin grant/removal flow yet.  
**Reviewed:** 2026-09-28

### Security check: housekeeping and persistent rate limits (Steps 2.8/2.9)
**Threat surface:** deleting rows that are still usable (live sessions, pending links) or history (security/audit events); leftover expired token hashes and sessions accumulating; brute-force limits reset by restarting or crashing the server; personal data (emails, IPs) accumulating in a limiter table; write amplification by flooding a persisted limiter.  
**Controls added:** purge conditions only select expired, consumed, or finished-for-30-days rows, in one transaction; security events, audit events, Runs and Knots are never touched (append-only triggers would refuse anyway); counts-only logging. Sensitive limits in `rate_limits` keyed by SHA-256 of counter name + key; no writes after a key is over its limit; expired windows purged hourly.  
**Negative tests:** `packages/database/src/housekeeping.test.ts` (pending/recent/live rows kept, events untouched), `apps/server/src/http/rate-limit-persistence.test.ts` (limits survive a restart; no email/IP stored; ordinary routes do not write).  
**Secrets/data involved:** session rows, token hashes, hashed limiter keys.  
**Logging review:** only deletion counts and error types.  
**Authorization review:** no new endpoints; the CLI requires shell access with the production configuration.  
**Open risks:** hashed limiter keys of low-entropy inputs (emails, IPv4 addresses) could be brute-forced by someone with the database file — they exist only for the window length (≤15 min) plus up to one hour until purge; single-node only.  
**Reviewed:** 2026-09-28

### Security check: security log and paging (Step 5.7)
**Threat surface:** non-admins reading account activity (sign-ins, emails); using a cursor id from another Workspace/Run to learn about or position inside foreign data; malformed cursors; secrets leaking through event metadata.  
**Controls added:** `listSecurityEvents` requires an ACTIVE server admin; read-only (no write path exists, table append-only); cursors are resolved inside the same scope as the list (Workspace + Run/Procedure/state filter, account filter) and otherwise rejected with one `invalid_cursor`; strict UUIDv4 query schemas; the list is authorized before the cursor is looked at; event metadata never contains secrets (§6); only display-name snapshots/system labels and subject emails are returned.  
**Negative tests:** `packages/database/src/history-use-cases.test.ts` (foreign cursors), `packages/database/src/account-admin-use-cases.test.ts` (log authorization, filter-scoped cursors), `apps/server/src/http/run.test.ts` and `account-admin.test.ts` (401/403/404, invalid cursors).  
**Secrets/data involved:** account emails, session ids (not tokens) and client-independent event metadata.  
**Logging review:** no new log output.  
**Authorization review:** in `packages/application/src/accounts` and the history/run use-cases.  
**Open risks:** server admins see all accounts' sign-in activity (inherent to the role, documented).  
**Reviewed:** 2026-09-28

### Security check: offline Run execution (Step 8.5)
**Threat surface:** Workspace-confidential Run data at rest on phones/shared computers; queued changes sent under another account's session (misattribution); forged or wrong device clocks rewriting "when" in the history; replayed or duplicated writes; offline changes silently overwriting others' changes; stale client capabilities; a service worker caching private API responses or serving them to another user; changes to finished Runs through the new column.  
**Controls added:** server time stays authoritative; device time only in a separate labelled column/metadata, bounded to [Run start, server time + 2 min] and ≤7 days old, capped at the server time, frozen with the Run by trigger; every offline change is an ordinary authorized request (session, Origin, `run.execute` + in-transaction re-check, compare-and-set on the expected state, reason policies, Run ACTIVE); idempotency by a client UUIDv4 unique per actor, checked inside the write transaction (same Step only; duplicates write nothing and emit no event); refused changes are dropped with an explanation, never retried in another form; queue entries carry the user id and are only sent by that user's provider; sign-out deletes the IndexedDB database; another account signing in deletes the previous account's entries; only active Runs the user opened are stored, removed once finished; service worker caches only the same public shell for all users, never `/api`, same-origin GETs only; `Cache-Control: no-store` on the API unchanged; CSP unchanged (`default-src 'self'` covers the worker and manifest).  
**Negative tests:** `packages/database/src/offline-step-changes.test.ts`, `packages/domain/src/run.test.ts`, offline case in `apps/server/src/http/run.test.ts`, `apps/web/src/offline/queue.test.ts`, e2e offline/conflict/sign-out cleanup; mutation checks in steps.md 8.5.  
**Secrets/data involved:** Run snapshots and reasons (Workspace-confidential) and the user's display data on the device; no credentials (the session cookie stays HttpOnly and is never stored by the app).  
**Logging review:** no new log output.  
**Authorization review:** unchanged server-side authorization for every sent change; cached capabilities only adapt the offline UI.  
**Open risks:** a device that is never signed out keeps its last user's saved Runs readable to anyone who can use that browser profile (same as the open app itself; documented); a user can claim any plausible device time within the bounds (shown as device clock, next to the server time); browsers may evict storage (queued changes lost — the user sees them as not sent).  
**Addendum 13.1 (2026-09-29):** sign-out never reports a blocked database deletion as done: other tabs are told first (BroadcastChannel, no secrets; messages carry a random tab id so a tab ignores its own — found by the e2e flow: without it a tab re-checked its own sign-in) and drop the account; every store is emptied in one transaction; the deletion then waits for other tabs (connections close on `versionchange`); a failure is shown to the user. Device storage is suspended between accounts. Queued changes are sent only after checking that the session belongs to the account that queued them, and the server refuses an offline change whose `userId` is not the signed-in account (`409 offline_account_mismatch`, nothing written). Tests: `apps/web/src/offline/cleanup.test.ts`, `packages/database/src/offline-step-changes.test.ts`, `apps/server/src/http/run.test.ts`, e2e second tab.  
**Reviewed:** 2026-09-28

### Security check: image pipeline and releases (Step 10.4)
**Threat surface:** compromised CI actions (e.g. hijacked tags, as with trivy-action in March 2026) exfiltrating the registry token or altering images; publishing unscanned or broken images; tampered images between registry and host; unnecessary tooling (npm, compilers, dev packages) in the runtime image widening the attack surface; license obligations for bundled code.  
**Controls added:** every action pinned to a full commit SHA that was checked to be a verified commit on its default branch (tags are never trusted); scanner version pinned; release only on `vX.Y.Z` tags, after the full CI; per-architecture build → smoke test → Trivy scan → push; least-privilege job permissions (`packages: write`, `id-token: write` only where needed), `persist-credentials: false`; keyless Sigstore signature + CycloneDX SBOM attestation on the index digest, verification documented with an exact identity regexp; runtime image without dev packages, compilers, npm/yarn/corepack; smoke test in the hardened configuration (read-only, no capabilities); third-party notices generated from the actual bundle.  
**Negative tests:** smoke test fails if pruning removed a runtime dependency; Trivy fails on fixable HIGH/CRITICAL; fail-closed and non-root checks per architecture.  
**Secrets/data involved:** `GITHUB_TOKEN` (registry push), Sigstore OIDC token (short-lived) — neither leaves GitHub Actions; no application secrets in CI.  
**Logging review:** no new application logs; the scheduled backup logs its path and counts only.  
**Authorization review:** unchanged application authorization; the release workflow cannot be triggered by pull requests.  
**Open risks:** GitHub-hosted runners and GHCR are trusted infrastructure; `ignore-unfixed` hides vulnerabilities without a fix (tracked through Dependabot base-image updates); builds are not bit-for-bit reproducible.  
**Reviewed:** 2026-09-28

### Security check: branding and instance settings (Step 8.10)
**Threat surface:** non-admins changing server-wide presentation; hiding the AGPL source offer; rate limits that block ordinary page loads (self-inflicted denial of service) or, if widened, the API.  
**Controls added:** `updateInstanceSettings` requires an ACTIVE server admin, re-checked inside the `IMMEDIATE` transaction, audited (`INSTANCE_SETTINGS_CHANGED`); strict body; the setting is public (no secret) via `/api/about`; a hidden footer stays in the HTML and the source URL stays available in `/api/about`; the admin page explains the AGPL obligation for modified versions. The global per-client limit now covers `/api` only (static files never touch the database); every API limit is unchanged, tested.  
**Negative tests:** `apps/server/src/http/account-admin.test.ts` (non-admin 403, unauthenticated 401, missing Origin 403, invalid bodies, in-transaction re-check), `apps/server/src/http/hardening.test.ts` (API still limited).  
**Secrets/data involved:** none.  
**Logging review:** no new log output.  
**Authorization review:** `packages/application/src/settings`.  
**Open risks:** static file requests are no longer rate-limited by the app (a reverse proxy can limit them; they are cheap); operators of modified versions who hide the footer must offer the source elsewhere (documented).  
**Reviewed:** 2026-09-28

### Security check: scheduled Procedures and reminders (Steps 13.4, 13.5)
**Threat surface:** scheduling, reading or starting items of another Workspace (IDOR through schedule/Procedure ids); GUESTs scheduling or starting; history falsified by "automatic" execution; reminders leaking Workspace content (Procedure titles, Workspace names) to people who left the Workspace, were disabled or never had access; reminder links used as a login bypass; duplicate or endless reminders (restart, crash, overlapping runs, retries) — spam; stale reminders after downtime; unbounded items; time-zone confusion (reminders at the wrong time); delivery failures corrupting Procedure/Run truth.  
**Controls added:** `schedule.manage` (USER, EDITOR, ADMIN) via `authorizeWorkspace` plus an in-transaction re-check; reading needs `procedure.view`; starting needs `run.start`; every lookup scoped by Workspace id + item id (route-table test); the Procedure must be a non-deleted Procedure of the same Workspace; an item is never a Run — only Start creates one, in the same IMMEDIATE transaction that closes the item (no Run, audit or Step event is ever created by the passage of time); items are never deleted, identity immutable, closed items final (DB triggers); SCHEDULE_* audit events describe the intention only; strict bodies, calendar dates/24 h times/IANA zones validated in the domain, ≤5 reminders (0–30 days, 1–48 hours), ≤731 days ahead, ≤1000 open items per Workspace, 4 KiB bodies. Reminders go only to the person who scheduled the item, and only if — at send time — the account is ACTIVE, still a member with `procedure.view`, the item still open and the Procedure not deleted. Idempotent delivery: a unique (reminder, channel) row is claimed in a transaction before sending; a processed instant is never stored again when an item is moved back; claims have a 5-minute lease; ≤4 attempts per reminder and channel (1 min, 10 min, 1 h), permanent errors are not retried; reminders more than 24 h late are dropped; the dispatcher never overlaps itself and handles ≤50 reminders per minute. Reminder links are the plain Workspace URL: sign-in is still required, no token. Delivery state lives in its own tables — a failure never touches schedules, Runs or audit events.  
**Negative tests:** `packages/database/src/schedule-use-cases.test.ts` (GUEST, non-member, foreign Procedure/ids, in-transaction guard — mutation-checked, no Run when the date passes, deleted Procedure never started, audit rollback, triggers), `packages/database/src/reminder-dispatch.test.ts` (once per channel also after restart, concurrent dispatchers, interrupted claim only after the lease, bounded retries, permanent failure not retried and history untouched, removed member / deleted Procedure / cancelled item receive nothing, stale), `apps/server/src/reminder-schedule.test.ts` (no overlap, error logging without messages), `apps/server/src/http/schedule.test.ts`, `apps/server/src/http/route-security.test.ts`, `packages/domain/src/schedule.test.ts` (DST).  
**Secrets/data involved:** Procedure titles and Workspace names in reminders (Workspace-confidential, to the scheduler only); email addresses; schedule dates.  
**Logging review:** the scheduler logs counts and error type/code only — never recipients, titles, chat ids or tokens.  
**Authorization review:** HTTP only authenticates and parses; decisions in `packages/application/src/schedules` and `reminders/dispatch.ts` (`mayReceive`).  
**Open risks:** reminders travel through third parties (mail servers, Telegram) and reveal the Procedure title and Workspace name there — documented for users; an at-least-once edge remains: a crash between a provider accepting a message and recording it can repeat that one message (bounded by the attempt limit); any member with `schedule.manage` can cancel or move anyone's item (audited, like Runs).  
**Reviewed:** 2026-09-29

### Security check: notification providers and Telegram (Steps 13.6, 13.7, 13.8)
**Threat surface:** the Telegram bot token (full control of the bot) leaking through responses, logs, errors, backups or the security log; non-admins configuring providers; SSRF through provider URLs; abuse of test messages (spam, mail relay); a leaked pairing link attaching a stranger's chat to someone's account (their reminders then go to the stranger); guessing/replaying pairing tokens; one account confirming another's pairing; spoofed chat names; malicious bot updates (groups, floods, huge payloads); treating Telegram ids as identity.  
**Controls added:** bot token accepted only by an ACTIVE server admin (use-case check + in-transaction re-check), only in a JSON body, format-checked, verified with Telegram (`getMe`) before storing, stored sealed with AES-256-GCM (HKDF from `DATA_ENCRYPTION_KEY`, purpose-bound associated data `notification-provider:TELEGRAM`), never returned (responses show configured/enabled/bot name only), security event `NOTIFICATION_PROVIDER_CHANGED` records "replaced/removed", never the value; the adapter talks only to the fixed host `api.telegram.org` over HTTPS with redirects refused, 10 s timeout, 1 MiB response cap, and maps every failure to a stable code (the URL containing the token is never logged or passed on); plain-text messages only (no `parse_mode`). Test messages go only to the acting admin's own address/chat. Rate limits (persisted, per account): provider changes 20 / 15 min, tests 5 / 15 min, pairing 10 / 15 min. Pairing: 256-bit one-time token (SHA-256 stored), 10 minutes, one open pairing per account, claimed at most once (conditional update), only from private chats, and connected **only after the signed-in owner confirms it** in VMN (showing which chat asked) — a leaked link alone connects nothing, and the owner's own /start then fails visibly; confirmation is bound to the owner's own pairing; chat labels sanitized (no control/format characters, ≤64); Telegram chat ids are addresses, never credentials — no login or authorization uses them; connect/disconnect recorded as `TELEGRAM_CONNECTED/DISCONNECTED`. Polling instead of a webhook (works behind a VPN, no inbound endpoint, no webhook secret to manage); the server polls only while a pairing is open. Email reminders reuse the existing SMTP adapter (text-only, single recipient, no URL/file access). No generic webhook was added (see open risks).  
**Negative tests:** `packages/database/src/notification-use-cases.test.ts` (non-admin / disabled admin, malformed and rejected tokens stored nowhere, sealed at rest, security-log metadata without the token, test messages only to the actor, one-time / expired / group-chat / replaced / cancelled pairings, cross-account confirmation refused, no polling without a pairing, update offset, disconnect stops reminders), `packages/notifications/src/telegram-bot-api.test.ts` (fixed host, no redirects, plain text, error codes, token absent from errors, malformed token → no request), `apps/server/src/http/notification.test.ts` (401/403/Origin on every admin route, token absent from responses, security log and captured server log, rate limit on tests, strict bodies).; `apps/web/src/telegram-setup.test.tsx` (0.2.0-beta.2: every admin and account UI state renders without a chat-id field and without a token, pairing token or chat id — only the bot name and the chat's safe label; the one-time pairing link is not shown again after a reload).  
**Secrets/data involved:** Telegram bot token (sealed), pairing tokens (hashed), Telegram chat ids and labels, email addresses.  
**Logging review:** no request bodies are logged; the poller logs claim counts; errors are logged as type + code.  
**Authorization review:** `packages/application/src/notifications/use-cases.ts` (server-admin checks, own-account checks); HTTP only authenticates and parses.  
**Open risks:** whoever holds the database **and** `DATA_ENCRYPTION_KEY` can read the bot token (same trust as TOTP seeds); a user who confirms a chat they do not recognise sends their reminders there; Telegram sees reminder texts; if the bot has a webhook set elsewhere, polling fails (documented). **Generic webhooks / ntfy / Gotify / Web Push are not implemented**: before adding a webhook, design an SSRF policy (https only, DNS resolution checked against private/loopback/link-local ranges at connect time, no redirects, size/time limits, per-admin allow-list) and review it here — the general policy now exists as §14 (2026-10-01); a webhook still needs its own review against it.  
**Reviewed:** 2026-09-29

### Security check: Home, pins, Recent and the global API limit (Steps 13.9–13.18)
**Threat surface:** Home aggregating data of other Workspaces; pins or Recent revealing another person's activity; pinning Procedures of another Workspace by id; an admin setting changing history; UI-only warnings mistaken for rules; the configurable global API limit weakening protection.  
**Controls added:** every Home/card query is scoped by the route's Workspace id and needs `procedure.view`; pins are per user (primary key user + Procedure), only for a non-deleted Procedure of the same Workspace (else 404, also for unpin — found by the route-table test), never audited and never shown to others; Recent is derived only from the person's own started Runs of this Workspace; the Recent limit (0–20) changes only the query limit, is server-admin only, validated server-side and audited; the "already active" warning is guidance only (the server keeps allowing several active Runs); `API_RATE_LIMIT_PER_MINUTE` is bounded 60–10000 (default 300) and does not touch the persisted limits of sign-in, second factor, recovery, invitations, account security, Knot resolution or the notification routes.  
**Negative tests:** `packages/database/src/home-use-cases.test.ts`, `apps/server/src/http/route-security.test.ts` (home, pin/unpin, schedules), `apps/server/src/http/account-admin.test.ts` (Recent limit), `apps/server/src/config/config.test.ts` and `apps/server/src/http/hardening.test.ts` (API limit).  
**Secrets/data involved:** none new (display names, titles already visible to members).  
**Logging review:** no new log output.  
**Authorization review:** `packages/application/src/home/use-cases.ts`, `settings/use-cases.ts`.  
**Open risks:** raising the API limit makes request floods from one address cheaper (documented; prefer `TRUSTED_PROXIES`).  
**Reviewed:** 2026-09-29

### Security check: Schedules, Occurrences, assignment and outage catch-up (Steps 14.0–14.2)
**Threat surface:** reading, completing, skipping, moving, assigning or starting Occurrences of another Workspace (IDOR through schedule/occurrence/run ids); GUESTs acting through an assignment; assigning outsiders (who would then receive Workspace content in reminders); linking a Run of another Procedure or Workspace, or one Run to two Occurrences to fake completions; completing last year's Occurrence and thereby this year's; history rewritten by edits, pauses or migration; the passage of time creating Runs or "completions"; reminder floods after an outage or through duplicate workers; reminders to people who lost access; misleading reminder texts ("due in 1 month" when it is overdue); data loss or duplicate sending in the 0024 migration.
**Controls added:** capabilities per action (`run.execute` complete/reopen/skip/link, `run.start` start, `schedule.manage` create/edit/pause/resume/end/move/assign/bulk-skip, `procedure.view` read) with in-transaction re-checks; every query scoped by Workspace id + object id (route-table test covers all new routes, incl. a 404 — not an empty list — for linkable Runs of a foreign Occurrence); Assignees validated as ACTIVE members with `procedure.view`, and assignment grants nothing; Occurrences unique per (Schedule, due date), each with its own state/history — never completed through another; a Run links to at most one Occurrence and vice versa (partial unique indexes), links only for eligible Runs (same Procedure and Workspace, ACTIVE/COMPLETED, not linked, started since the previous due date); history protected by triggers (Schedules, Occurrences and Run links never deleted, identity immutable, ENDED/CANCELLED final), state change and audit event in one transaction; no Run or completion is ever created by time — the generator only creates OPEN Occurrences, idempotently and incrementally; strict bodies with coarse limits, domain validation of titles (control/bidi characters refused), dates, zones, rules and offsets; ≤1000 active Schedules per Workspace. Reminders: recipient = Assignee, else creator — never the Workspace; send-time re-checks (ACTIVE, member with `procedure.view`, still responsible, Occurrence OPEN, Schedule ACTIVE, Procedure not deleted) also for catch-up and summary retries; persistent delivery records with unique logical keys, atomic claims (IMMEDIATE transaction, conditional update, 5-minute lease), ≤4 attempts, success recorded only after the provider call returned; catch-up bounded (one per Occurrence and recipient, earlier ones superseded, none next to a normal reminder within 24 h, one summary per recipient and channel per run, ≤10 items listed), texts describe the current due status; emails carry a stable `Message-ID`. Migration 0024 keeps ids, dates, reminder rows and delivery rows and is verified by a test that sends nothing already sent.
**Negative tests:** `packages/database/src/schedule-use-cases.test.ts` (validation, GUEST/non-member/foreign Procedure, assignment grants nothing, in-transaction re-check after demotion, Workspace isolation, concurrent completion, independent history, bulk skip, pause/resume, audit rollback, DB triggers and unique keys, ineligible Run links), `packages/database/src/reminder-dispatch.test.ts` (concurrent workers on separate connections, restart after SENT, lease expiry, crash after the provider accepted — at most one repeat, bounded retries, send-time re-checks, catch-up cases a–g, summary members dropped when no longer eligible), `packages/database/src/migration-0024.test.ts`, `apps/server/src/http/schedule.test.ts`, `apps/server/src/http/route-security.test.ts`, `packages/domain/src/recurrence.test.ts`.
**Secrets/data involved:** Reminder and Procedure titles, due dates and Workspace names in reminders (to the responsible person only); Assignee ids and display names (visible to members); email addresses.
**Logging review:** the scheduler logs counts only (`occurrencesCreated`, dispatch counts incl. `superseded`/`summaries`) — never recipients, titles or ids.
**Authorization review:** HTTP only authenticates and parses (`apps/server/src/http/schedule-routes.ts`); decisions in `packages/application/src/schedules/use-cases.ts` and `reminders/dispatch.ts` (`mayReceive`); in-transaction guards in `packages/database/src/schedule-repository.ts`.
**Open risks:** best-effort delivery — a crash after a provider accepted a message but before success was recorded can repeat that one message; reminders more than 24 h late become a catch-up summary rather than individual messages; any member with `schedule.manage` can edit, pause or end anyone's Schedule (audited, like Runs); Occurrence actions rely on the global API rate limit (no per-action limit); Home refreshes by polling every 30 s (no push channel for Schedules).
**Reviewed:** 2026-09-30

### Security check: calendar and agenda (Step 14.4)
**Threat surface:** a date-range read that leaks Occurrences or Schedules of another Workspace; projected dates exposing series a member could not otherwise see; unbounded ranges or thousands of series used to make the server compute or return very large answers; date parameters used for injection; projected (not yet existing) dates being acted on; client-side filters mistaken for access control; remembered filters (`localStorage`) carrying sensitive data.  
**Controls added:** one read-only route, `GET /api/workspaces/{id}/calendar?from=&to=`, session required, `procedure.view` checked in the use-case (`occurrencesInRange`) before anything is read; both queries are scoped by the route's Workspace id; the answer contains exactly what Home and the Schedule list already show to the same member (the same `occurrenceView`/`scheduleView`: display names, Assignee ids — no email addresses); dates are validated as calendar dates (`parseLocalDate`) and used only as bound query parameters; the range is limited to 92 days, the answer to 2000 entries (`truncated`), the projected series to the 1000-Schedule limit, and the route is under the global API rate limit; a projection has no id and no state — every action still goes through the existing Occurrence routes with their own capability checks; filters only hide entries the server already authorised and sent; `localStorage` holds the view choice and filter values (status names, a type, optionally a member's user id — already visible to members), no titles or dates.  
**Negative tests:** `packages/database/src/home-use-cases.test.ts` (non-member → not found, other Workspace empty, invalid/oversized/injected ranges, cancelled Occurrences and paused/ended/deleted series left out, 1000 series bounded and fast), `apps/server/src/http/schedule.test.ts` (401 without session, 400 for missing/extra/invalid query, display names only, GUEST may read, POST not routed), `apps/server/src/http/route-security.test.ts` (non-member 404, malformed Workspace id), `apps/web/src/calendar-model.test.ts` (remembered filters parsed defensively).  
**Secrets/data involved:** none new — Reminder/Procedure titles, due dates, states, who completed or skipped, Assignee names and ids, all already visible to Workspace members.  
**Logging review:** no new log output; the query string holds only two dates.  
**Authorization review:** `packages/application/src/home/use-cases.ts` (`occurrencesInRange`); HTTP only authenticates and parses (`apps/server/src/http/home-routes.ts`).  
**Open risks:** like Home, the calendar refreshes by polling every 30 s (no push channel); beyond 2000 entries in one month the answer is cut and marked, not paged; relies on the global API rate limit.  
**Reviewed:** 2026-10-01

### Security check: calendar subscription links (39, 2026-11-12)
**Threat surface:** the first route that serves Workspace data without a session: calendar apps (Apple Calendar, Google Calendar — fetched from Google's servers — and others) cannot sign in, so a bearer token in the URL path names the person. Risks: guessed or leaked tokens; a token outliving the person's access (removed member, demoted role, disabled or recovered account, Calendar tool switched off); a token revealing more than the person sees in the app; tokens in logs, history, referrers or search indexes; token use for enumeration (different answers for unknown, revoked or unauthorised); injection into the iCalendar text (line breaks, `;`, `,`) to forge properties or events; heavy polling.  
**Controls added:** one link per person and Workspace (`calendar_feeds`, primary key user + Workspace; migration 0073); the token is 256 bits from the CSPRNG (the invitation token generator), shown once at creation and stored only as SHA-256 (CHECK 64 hex characters, unique); "New link" replaces the hash in one IMMEDIATE transaction (the old link fails at once); "Turn off" deletes the row. Creating or changing a link needs a session, the Origin check, `procedure.view` with the Calendar tool on and the transaction guard (`actorAllowed`), and is rate-limited (20 per 15 minutes); turning off needs only membership, so a person can always withdraw their own link. `GET /api/calendar-feed/{token}.ics` (`publicCalendarFeedRoutes`) accepts only the exact token shape; `openCalendarFeed` hashes it, loads the owner, requires an ACTIVE account and then reads through `occurrencesInRange` as that person — membership, `procedure.view` and the Calendar tool are re-checked on every fetch, so the feed never shows more than the person's own Calendar page. Every failure (malformed, unknown, replaced, turned off, no access) is the same plain `404 Not found`. The link is deleted with the membership (`removeMember`; re-joining does not revive it) and by `revokeAllAccess` (account disabled, admin-assisted recovery). Content is limited to title, date/time, kind, display name of who is responsible, completed mark and a link back to the app — never Reminder descriptions, notes, Steps, email addresses or user ids; skipped entries are left out; window 31 days back to 183 days ahead, read in bounded 92-day ranges (each capped at 2000 entries). Text is escaped per RFC 5545 (backslash, `;`, `,`, line breaks) with control characters removed and lines folded at 75 octets. Response headers: `text/calendar`, `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, the global `Referrer-Policy: no-referrer`. The path is redacted from request logs (`TOKEN_PATH_PATTERN` in `apps/server/src/logging.ts`); security events (`CALENDAR_FEED_CHANGED`: created, replaced, scope, removed) never carry the token or its hash; the table is excluded from Workspace backups. The fetch route has its own limit (30 per minute per client) under the global API limit; `last_used_at` is written at most every 5 minutes.  
**Negative tests:** `apps/server/src/http/calendar-feed.test.ts` (token not stored or listed again, token absent from logs and security events, replaced / turned off / unknown / malformed / NUL-path links all `404 Not found`, Calendar tool off → 404 until switched on again, disabled account → 404 and the link is gone after re-enabling, removed member → row deleted and not revived on re-joining, Mine excludes others' entries, links are per person and Workspace, 401 without session, 403 without Origin, 400 for an unknown scope, non-member 404, escaping and folding), `route-security.test.ts` (the public route is pinned in `PUBLIC_ROUTES`; every management route needs a session and answers non-members like an unknown Workspace), e2e (create, `webcal:` and Google links, feed served as iCalendar, turned off → 404, axe on the dialog).  
**Secrets/data involved:** the subscription token (bearer secret, in the URL the person copies into a calendar app); titles, dates and responsible members' display names of one Workspace's calendar.  
**Logging review:** request URLs redacted (`/api/calendar-feed/[REDACTED]`); no new log lines; security events carry only `change` and `scope`.  
**Authorization review:** `packages/application/src/calendar-feeds/use-cases.ts` (`createCalendarFeed`, `setCalendarFeedScope`, `deleteCalendarFeed`, `openCalendarFeed` → `occurrencesInRange`); repository guard in `packages/database/src/calendar-feed-repository.ts`. HTTP only parses and renders (`calendar-feed-routes.ts`, `calendar-feed-ics.ts`).  
**Open risks:** possession of the link is enough to read it — by design, as calendar apps cannot authenticate (Apple Calendar supports Basic auth on macOS only; Google not at all); the person is told so in the dialog and can replace or turn off the link. Google Calendar and iCloud fetch the link from their servers and may cache content for hours after a link is turned off. Reverse-proxy access logs must redact the path like Knot paths (operator, see deployment.md). The calendar reflects changes only when the app refreshes (often hours for Google).  
**Reviewed:** 2026-11-12

### Security check: instruction images (Step 14.3)
**Threat surface:** the first file-upload and file-download surface: hostile files (SVG with script, PDF/HTML polyglots, decompression bombs, huge pixel counts, animated/multi-page files, malformed data aimed at image decoders); metadata leaks (GPS, device, owner names in EXIF/XMP/comments); reading another Workspace's images by id or by content hash; images served as something a browser executes; uploads bypassing or racing the Workspace quota; disk exhaustion; deleting files still referenced by historical Runs; Run history silently changing when a template image is replaced; backups missing or corrupting images; hostile Procedure archives (path traversal, symlinks, duplicates, zip bombs, lying sizes, hash mismatches, unexpected entries); libvips memory-safety bugs; licence obligations of the native binaries.
**Controls added:** upload only with `procedure.edit` (in-transaction re-check), same-origin (`Origin` check), raw `application/octet-stream` bodies on this route only (form posts and declared image types are refused with 415), 10 MB body limit enforced while receiving, per-user rate limit (60 / 15 min; archives 10 / 15 min). Processing with sharp/libvips (`packages/media`): HEIC detected from the `ftyp` box and refused with a clear message, format identified from the content (JPEG/PNG/WebP only — SVG, GIF, PDF and everything else refused), header dimensions checked before decoding (≤50 MP; `limitInputPixels` as a second guard), animated/multi-page refused, `failOn: 'error'`, at most two images processed at once (libvips concurrency 1, cache off); EXIF orientation applied, then output without any metadata, flattened on white, sRGB, ≤1600 px without upscaling, JPEG 80→60 then ≤1024 px, ≤500 KB or refused. Only the processed JPEG is stored — never the upload. The browser additionally converts photos to a ≤1600 px JPEG before sending (so EXIF/GPS do not leave the phone and iPhone HEIC works where the browser decodes it); this is a convenience only. Files are content-addressed (`/data/media/<xx>/<sha256>.jpg`, `0700`/`0600`, atomic temp-file + fsync + rename, paths built only from a validated hash). Metadata rows are per Workspace (unique Workspace + hash; immutable, triggers); Steps reference images of their own Workspace only (checked in the save transaction; foreign or unknown ids → `invalid_item_reference`), with a required 1–200 character caption (domain rules + triggers keep image and caption together). Serving: `GET /api/workspaces/:ws/images/:id` requires `procedure.view` in that Workspace and resolves the id within it — a hash is never accepted and an id of another Workspace is "not found"; answers are `image/jpeg`, `nosniff`, `Content-Disposition: inline`, `Cache-Control: no-store` (stricter than the planned `private`), CSP `img-src 'self' data: blob:` (blob: for offline copies and the browser conversion). Run snapshots copy the reference and caption at start; `run_steps` image columns are immutable (trigger); images referenced by any Step or Run can never be deleted (foreign keys). Quota (D11a): usage = distinct images of the Workspace referenced by a Step (incl. restorable deleted Procedures) or a Run, plus uploads of the last 24 h not yet referenced; checked and inserted in one `IMMEDIATE` transaction (two parallel uploads that fit only one at a time: exactly one succeeds); an image that was left unused past the grace period can no longer be attached (it is no longer charged); `replacing` excludes the replaced image when no Run uses it; quota changes only by server admins, from the four fixed choices, audited as `WORKSPACE_IMAGE_QUOTA_CHANGED`, never deleting anything. Housekeeping (hourly) deletes unreferenced rows older than 24 h, then files no row uses, and orphan files older than 24 h. Archives (`packages/import-export`, yauzl): body ≤125 MB, ≤201 entries, read into memory only (never written to archive paths), yauzl name validation (no absolute paths, `..` or backslashes), no directories, symlinks, special files, encryption or duplicates, only `procedure.json` and manifest-listed `images/<n>.jpg`, per-entry and total size limits counted while streaming, compression-ratio limit, declared sizes validated, SHA-256 checked, one image per existing Step; read only after authorization; every image is processed again and charged to the target Workspace; all-or-nothing (images registered for a failed import are released). Export archives are deterministic (fixed timestamps; no ids, users or Workspace data). Backups: see §8. Licences: `third-party-notices-server.txt` in the image lists every runtime package incl. the libvips component licences.
**Negative tests:** `packages/media/src/image-processor.test.ts` (orientation 6 + GPS/EXIF removed, no upscaling, transparency, size floors, SVG, PDF, empty, HEIC, >10 MB, 20 000 × 20 000 PNG bomb, animated WebP, GIF, JPEG/HTML polyglot), `packages/media/src/file-media-store.test.ts` (permissions, atomic write, hash-only paths), `packages/database/src/image-use-cases.test.ts` (roles, cross-Workspace ids, captions, snapshot retention after replace/delete/housekeeping, DB-level immutability and FK protection, grace-period gap, quota full / concurrent / dedup across 30 Runs / lowering / replacement), `packages/database/src/backup-media.test.ts` (fresh-volume restore, missing and altered files, shared store pruning), `packages/import-export/src/procedure-archive.test.ts` (traversal, absolute, backslash, symlink, directory, duplicate, unlisted and non-image entries, missing image, hash mismatch, unknown Step, two images for one Step, zip bomb, ratio, lying sizes, not a ZIP, extra manifest fields, too many entries, oversize), `apps/server/src/http/image.test.ts` (401/403/404, origin, content types, 413/415/422, headers, metadata gone, archive round trip into another Workspace charged there, broken archive), `apps/server/src/http/route-security.test.ts` (all new routes), e2e (file-picker upload, caption, execution thumbnail, viewer with axe, archive export/import), container smoke test (processing in the read-only image).
**Secrets/data involved:** photos of people's homes and equipment (Workspace-confidential, like Procedure text), captions; no metadata is kept.
**Logging review:** nothing about images is logged except housekeeping counts (`imageFiles`); refusal reasons are stable codes, never file content or names.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/image-routes.ts`, archive routes in `procedure-routes.ts`); decisions in `packages/application/src/media/use-cases.ts` and `archive.ts`; in-transaction guards and Workspace scoping in `packages/database/src/image-repository.ts` and `procedure-repository.ts`.
**Open risks:** libvips parses hostile input natively (mitigated by format allow-list, pixel limits, bounded concurrency, the non-root read-only container and prompt sharp upgrades — track sharp/libvips advisories); HEIC is converted by the browser only (Safari/WebKit on iOS; must be confirmed on a real iPhone — T3), the server never decodes HEIC; `replacing` may exclude one image (≤500 KB) that other Procedures still use from a single quota check; image bytes are kept in memory while processing (≤10 MB each, ≤2 at once) and archives up to 125 MB are held in memory during import; offline copies of Run images stay in the browser's IndexedDB until sign-out (not pruned per Run); the Back button closes the viewer through a same-URL history entry.
**Changed by 16.4 (2026-10-02):** the separate image quota (D11a: 100 MB – 1 GB) is replaced by the Workspace's one combined storage limit (5 GB by default), enforced by the same in-transaction check for images and Document files; a full Workspace answers `storage_full` for both. Which images are charged is unchanged. See "Security check: storage, export and permanent deletion (Step 16.4)".  
**Reviewed:** 2026-09-30

### Security check: Lists — grocery lists (Step 15.3)
**Threat surface:** a new Workspace resource with its own routes: reading or changing Lists and items of another Workspace by id (IDOR), items reached through another List, GUESTs changing shared content, lost updates between people shopping at the same time, stored XSS or visual spoofing through names, items and units, unbounded Lists/items/bodies, an Undo (restore) that brings back content the actor may not touch, client-chosen ids or fields (`id`, `workspaceId`, `kind`, `checked`) smuggled into creation.
**Controls added:** capabilities `list.view` (all roles) and `list.edit` (USER, EDITOR, ADMIN) in the central policy with the exact-matrix test updated; every use-case calls `authorizeWorkspace` first and every write re-checks the actor's current role and ACTIVE status inside its `IMMEDIATE` transaction (`ActorGuard`); every query is scoped by Workspace id + List id (+ item id), and a composite foreign key (`list_id`, `workspace_id`) keeps an item inside its own Workspace's List at the database level; unknown, foreign, deleted and removed ids all answer `404 list_not_found` / `list_item_not_found`; ids are server-generated UUIDv4, bodies are strict Zod objects (unknown fields refused) with a 4 KiB limit; names, items and units are normalized plain text (control and bidi characters refused, length bounds in the domain and as DB CHECKs), the quantity is a validated decimal string; concurrency is deliberate — checking is idempotent (the state an item already has changes nothing and keeps the first person), editing an item is compare-and-set on its revision and renaming on the name the caller saw (`409 list_conflict`), and every change raises the List's revision so clients refetch canonical state and never apply an older answer; deletion of Lists and removal of items are soft and restore re-checks permission and limits; `LIST_CREATED` / `LIST_RENAMED` / `LIST_DELETED` / `LIST_RESTORED` are written to the append-only `audit_events` in the same transaction; responses carry display names only (no user ids, emails or Workspace ids).
**Negative tests:** `packages/domain/src/list.test.ts`; `packages/database/src/list-use-cases.test.ts` (GUEST refused on all nine writes, non-member → Workspace not found on reads and writes, Home's ids under Office's id → not found, an item through another List → not found, in-transaction re-check after demotion and after removal, conflicts, limits incl. restore, validation writes nothing, audit rollback atomicity, composite FK and CHECK constraints); `apps/server/src/http/list.test.ts` (401 without session and with only an MFA challenge cookie, 403 without `Origin`, 403 GUEST, 404 non-member and cross-Workspace on every write, strict bodies incl. smuggled `id`/`workspaceId`/`kind`/`checked`, 413 beyond the body limit, display names only); `apps/server/src/http/route-security.test.ts` covers all eleven routes (session, non-member, child ids under another Workspace, malformed ids) and asserts Home's List is unchanged afterwards; `packages/permissions/src/policy.test.ts`.
**Secrets/data involved:** shopping items and List names (Workspace-confidential, like Procedure text); display-name snapshots of who added and who purchased. No credentials.
**Logging review:** no new log output; List content travels in JSON bodies (not logged); List ids are path parameters like other resource ids; audit metadata holds the List's name and kind only.
**Authorization review:** HTTP only authenticates and parses (`apps/server/src/http/list-routes.ts`); decisions in `packages/application/src/lists/use-cases.ts`; in-transaction guards and Workspace scoping in `packages/database/src/list-repository.ts`.
**Open risks:** item changes are not audit events — who added and who purchased is on the item, an edit or removal leaves no trace beyond the List's revision (accepted for lightweight shopping content; List-level changes are audited); List names persist in audit metadata after deletion; soft-deleted Lists and removed items are never purged (bounded by the limits per live content, not in total) and a deleted List can only be restored by someone who still has its id (the Undo right after deleting); other members' changes arrive by polling every 10 s, not by push; no per-action rate limit (global API limit only).
**Reviewed:** 2026-10-01

### Security check: tool navigation, Settings and the Procedure builder (Steps 15.1, 15.2)
**Threat surface:** a UI reorganisation mistaken for (or weakening) access control — entries hidden by role treated as protection, settings sections or the builder reachable by address without permission; a client-side editor that silently overwrites newer server content or changes Run snapshots; a preview that creates Runs, sends notifications or writes history; markup injected through new text paths (pasted Steps, List content); new inline styles or scripts breaking the strict CSP.
**Controls added:** no server route, capability or data flow changed for 15.1/15.2 — the web client only decides what to *show* (Add chooser entries, Settings entries, section links, Edit buttons) from the capabilities the server reports, and every request stays independently authorized (the route-table test is unchanged for these routes); new addresses (`/w/{id}/settings`, `/account/{section}`, `/admin/{section}`, `/w/{id}/procedures/new|{id}/edit`, `/w/{id}/reminders`, `/w/{id}/lists…`, `/w/{id}/more`) carry no data of their own — opening one without permission shows the server's refusal or a plain "only editors…" note and no content; section names in addresses are matched against fixed lists; the builder saves through the unchanged create/update routes with `expectedRevision` (a newer server version is refused with `procedure_conflict`, never overwritten) and item ids of existing Sections and Steps (new and duplicated ones are sent without id; the server assigns ids); nothing is stored before Save (no autosave, no draft storage on the device — nothing new is written to `localStorage`/IndexedDB); the preview renders from the editor state in the browser and calls no API except the already authorized image route; pasted text becomes plain Step titles rendered as text (React escaping, `web-output-safety.test.ts` still passes); menu and chooser positions are set through the CSSOM, the CSP is unchanged and the e2e flow still fails on any CSP violation.
**Negative tests:** `apps/web/src/AddChooser.test.ts` and `SettingsMenu.test.ts` (entries per role; UI only), `router.test.ts` (unknown sections and addresses → not found; guard), `procedure-draft.test.ts` (ids kept on edit/move, none on duplicates, no save with unapplied Step changes, limits reported); server-side authorization tests unchanged and passing; e2e: preview leaves the Run list empty, ids equal before and after editing, CSP violations fail the run.
**Secrets/data involved:** none new.
**Logging review:** no change.
**Authorization review:** unchanged — server-side in the use-cases; the client's capability checks are presentation only.
**Open risks:** an unsaved draft lives only in the page (a reload or crash loses it — the browser asks before closing the tab); a photo uploaded in the Step editor and then cancelled stays unreferenced until housekeeping removes it after 24 h (as in 14.3).
**Reviewed:** 2026-10-01

### Security check: document files (Step 16.1)
**Threat surface:** the second file-upload surface and the first that **keeps what was uploaded**: hostile files of four formats aimed at their parsers (PDF, JPEG, PNG and the HEIC container — malformed structures, decompression and pixel bombs, pages of absurd size, endless content streams, thousands of pages); files that are something else (executables, HTML, SVG, archives, office documents) under an accepted name; polyglots that are an image and a web page at once; active content in PDFs (JavaScript, embedded files); stored files served back so that a browser runs them in the app's origin; embedded metadata (GPS, device, author) reaching every member, guests included; reading or downloading files of another Workspace by id or by content hash; uploads by roles that may not write; disk exhaustion (50 MB bodies, many uploads, previews of 500 pages, uploads abandoned half-way) and memory or CPU exhaustion by one request; uploads racing the storage limit; slow uploads holding connections; file names as path traversal, header injection or log content; a backup missing or silently holding altered originals; files deleted while a backup still needs them; a new large dependency (a PDF renderer) and its licence; the patent situation of HEVC, had a HEIC decoder been shipped.
**Controls added:** upload only with `document.manage` (USER, EDITOR, ADMIN; `authorizeWorkspace` **before the first byte is accepted**, re-checked inside the registering transaction), same-origin (`Origin` check), one streamed `application/octet-stream` body on this route only (other declared types → 415, never parsed), at most 300 uploads per 15 minutes and three at once per person. **Receiving:** the body is written to `/data/documents/.staging/<random>` while it is counted and hashed — never buffered in memory, never in `/tmp`; the size limit (instance setting, 1–100 MB, default 50 MB) ends the upload at the first byte beyond it; a refused upload gets its answer while at most 32 MB of the rest are read and thrown away, then the connection is closed; ordinary requests keep a 30-second deadline, an upload has 15 minutes and a connection silent for one minute is closed. **Validation** (`packages/media`, `createDocumentFileProcessor`): the format is the signature at offset 0 (`%PDF-`, JPEG, PNG, an ISO `ftyp` box with an HEVC image brand) — never the name or a declared type — followed by the format's own parser: images by sharp/libvips from the header (format must match, HEIF must be HEVC-coded — AVIF is refused —, animated PNG refused, ≤50 MP checked before anything is decoded); JPEG and PNG are then **decoded completely once** for the preview (`failOn: 'error'`; a file that cannot be decoded is refused); **HEIC is validated from its container alone and never decoded** — no HEVC decoder is shipped (HT1), so a HEIC has no preview (`preview.unavailable: "format"`) and is otherwise a normal file; an image containing `<script`, `<html`, `<!doctype html` or `<iframe` anywhere is refused as a polyglot; PDFs are opened by MuPDF (page count ≥ 1, password protection, JavaScript / embedded files / open or additional actions detected) and their first page is drawn (a PDF that cannot be drawn is refused). **Isolation of the PDF parser:** MuPDF runs as **WebAssembly** — a memory-safety bug stays inside the module's linear memory — in **one worker thread, one job at a time**; a job is ended by terminating the thread after 30 s, and the next job gets a new thread; the thread is stopped when idle; its console is silenced and MuPDF's warnings are dropped, so a file cannot write to the server log; ICC handling is off; nothing in it opens a network connection or writes a file. **Memory, stated exactly:** what always holds is the module's own maximum — its WebAssembly memory cannot grow beyond the 2 GiB it declares — plus a 256 MB cap on the thread's JavaScript heap and one in-memory copy of the file (≤100 MB); with one job at a time that is about 2.4 GB at worst. A **watchdog** additionally terminates the thread when the whole process has grown by more than 1.5 GB since the job began; it polls every 200 ms from the main thread and is therefore **best effort, not a limit**: a fast allocation between two polls, or a busy main thread, gets past it, and unrelated work in the process counts towards it. It does **not** by itself prevent a parser from exhausting the server's memory; a memory limit on the container does (`deployment.md`). **Originals are never changed and never rendered:** the staged file is renamed into the content-addressed store (`/data/documents/<xx>/<sha256>`, `0700`/`0600`, fsync, paths built only from a validated hash) and from then on only read; `GET …/original` answers with `Content-Disposition: attachment`, the content type of the *detected* format, `nosniff`, `no-store`, `Content-Security-Policy: sandbox; default-src 'none'`, and a download name **generated by the server** (path parts, quotes, reserved and control characters removed, Windows device names avoided, ≤120 characters, always ending in an extension of the detected format — `invoice.html` that is a JPEG downloads as `invoice.html.jpg`; RFC 5987 encoding). **Previews** are separate files: re-encoded JPEGs, upright, flattened, sRGB, ≤2400 px, **without any metadata**, PDF pages drawn at 200 dpi within 2400 px whatever size the page claims, without annotations or form widgets and without a JavaScript engine; at most 500 pages; made in the background one page at a time, resumable after a restart from the file's `PENDING` state, given up after three failed attempts; the CSP is unchanged (ordinary same-origin images). **File names** are data (`X-File-Name` header, percent-encoded; directory part dropped, NFC, 1–255 code points, control / invisible / bidi characters refused, DB CHECK) and never a path; they are not in the address, so no access log holds them. **Authorisation of every read:** session, `document.view` in the route's Workspace, lookup by Workspace id + file id — a foreign or unknown id and a missing preview answer one `404 file_not_found`, a non-member `404 workspace_not_found`; the hash is accepted nowhere and appears in no response; responses carry display names, not user ids. **Storage limit:** `workspaces.storage_quota_bytes` (default 5 000 000 000, a usage limit; since 16.4 the ceiling of the Workspace's combined storage, shared with instruction images — see the 16.4 check); usage = originals + derived files of the Workspace with identical content counted once, computed inside the `IMMEDIATE` transaction that inserts the row (two uploads that fit only one at a time: exactly one succeeds, also on separate connections); a full Workspace refuses new originals, lets previews stop (`PARTIAL`) and never affects reading; lowering deletes nothing. **Instance settings** `documentMaxFileBytes` and `documentFormats`: ACTIVE server admins only (re-checked in the transaction), validated by the domain and by database triggers, recorded in `INSTANCE_SETTINGS_CHANGED`; they apply to new uploads only. **Database:** `document_files` rows are immutable except the preview progress (trigger), derived rows immutable, no cascades, CHECKs for format, hash shape, sizes and names. **Housekeeping** (hourly): rows nothing references and older than 24 h are deleted with their derived rows, then files no row uses, orphan files and staged uploads older than 24 h. **Backups:** see §8. **Dependencies:** see below.
**Negative tests:** `packages/media/src/document-file-processor.test.ts` (signature at offset 0 only; `.exe` renamed `.pdf`, SVG, HTML, ZIP, shell script, GIF, WebP, AVIF, TIFF refused; JPEG+HTML, mixed-case `<ScRiPt>`, markup in a PNG text chunk, a token across the reader's chunk boundary refused while a photo with EXIF/GPS passes; 20 000 × 20 000 PNG refused from the header; a bomb within the pixel limit, a truncated JPEG, a bare signature, a fake PDF, an empty HEIC container; a 200-inch PDF page drawn at 2400 px; locked PDF not drawn; JavaScript and embedded-file PDFs flagged and drawn as images; a job stopped by the time limit and the watchdog's stop path (forced), the processor working again afterwards; a HEIC accepted from its container with damaged image data, refused with a broken container or an absurd size, and never given a preview; preview without EXIF/GPS and upright while the original keeps its bytes), `packages/media/src/document-file-store.test.ts` (cut off at the first chunk beyond the limit, nothing kept; broken upload leaves nothing; modes; hash-only paths; sweep of old staged files only), `packages/database/src/document-file-use-cases.test.ts` (GUEST and non-member refused on upload, every read under another Workspace or with the hash or an unknown id; demotion between check and write; disabled actor; refused files leave no row, no file, nothing staged; limits and formats changed by non-admins or to invalid values; database triggers for settings, immutability and the delete guard; storage full, lowering, exactly-one-of-two on separate connections, previews stopping when full; 500-page cap; restart and three-attempt cap; three uploads at once per person; housekeeping keeps what is fresh or still used), `apps/server/src/http/document-file.test.ts` (401 without session, 403 without or with a foreign `Origin`, 403 GUEST upload, 404 for non-members / foreign ids / guessed ids on metadata, original, thumbnail and page alike, 400 for the hash and malformed page numbers; 415 for declared types; refusals with their reasons storing nothing; 51 MB refused over a real connection with its reason and a 400 MB body not read to its end; limit and formats via the admin API; response headers of originals and previews; byte-identical downloads incl. GPS; no file name, header or hash in the captured server log), `apps/server/src/http/route-security.test.ts` (all six routes: session, non-member, Home's file id under Office, malformed ids and page numbers), `packages/database/src/backup-documents.test.ts` (altered or missing file refuses backup, verify and restore), `packages/domain/src/document-file.test.ts`, `packages/permissions/src/policy.test.ts`; container smoke test (a PDF processed, a HEIC recognised, staged and read back byte-identical without a preview, in the read-only image; no HEVC decoder in the notices).
**Secrets/data involved:** the most sensitive Workspace content so far — bills, contracts, tax notices, identity documents, with whatever their files embed (GPS position, device, author, software); file names; uploader display names. No credentials.
**Logging review:** nothing about a file is logged: no name, hash, size or reason. Request logs hold the route with ids; the name travels in a header (headers are not logged), never in the address. Preview failures log the error type only; housekeeping logs counts. The parser thread cannot write to the log. Refusal reasons are stable codes.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/document-file-routes.ts`); decisions in `packages/application/src/documents/files.ts` (`document.view` / `document.manage` from `packages/permissions`); in-transaction guard, Workspace scoping and the storage limit in `packages/database/src/document-file-repository.ts`. Background work (`previews.ts`) reads files by id without a user — it only writes derived files and never answers a request.
**Dependency review (2026-10-01):** `mupdf` 1.28.1 — Artifex's own npm package (published with SLSA provenance), AGPL-3.0-or-later (compatible with this project's AGPL-3.0-only), no dependencies, no install script, WebAssembly only; `sharp` unchanged. Pinned exactly; `pnpm install` passed `minimumReleaseAge`, `trustPolicy` and `strictDepBuilds` (it is not in `allowBuilds`); `pnpm audit --audit-level high` clean; its licence text is in `third-party-notices-server.txt` (test and smoke test); the release SBOM is generated from the image and will list it at the next release. **`libheif-js` (libheif + libde265) was evaluated, added and removed again the same day** (owner's decision): no HEVC decoder is shipped; a test and the smoke test assert its absence. The libheif inside sharp's libvips binaries is unchanged since 14.3 and contains no HEVC decoder.
**Open risks:** (1) **HEIC files have no preview.** Decoding HEIC requires an HEVC decoder; HEVC is patent-encumbered and no licensing or patent review has been done, so none is shipped (decision of the owner, 2026-10-01; HT1). HEIC originals are accepted, validated from their container, stored and downloaded unchanged; previews are deferred until that review. A consequence for validation: a HEIC's coded image data is never checked — a file with a valid container and damaged image data is stored as it is. (2) **Parser memory is bounded by the WebAssembly module (2 GiB), not by the watchdog** — see "Memory, stated exactly" above. The deployment therefore limits the container to **4 GiB** (Compose `mem_limit` / `memswap_limit`, Unraid template `--memory=4g --memory-swap=4g`; owner's decision 2026-10-01). Measured with `deploy/memory-check.sh` on the development machine: bitmaps expanding to 0.4, 1.2 and 2.1 GB, progressive JPEGs of 196 and 400 megapixels, a 30-page PDF of 430 MB bitmaps, a 47 MB scan, a 500-page PDF and 48-megapixel photos, uploaded three at a time beside about 7 400 ordinary requests — peak 2.9 GB (68 % of the limit, page cache included), no process killed, no restart, no failed request, 99 % of ordinary requests within 9 ms. What remains: the measurement is of these files on one machine, not a proof for every PDF; reaching the limit ends the server process, and Docker starts the container again (`restart: unless-stopped` in Compose; `--restart=unless-stopped` in the Unraid template since 2026-10-01, owner's decision) — checked with `deploy/restart-check.sh` for a killed server process and for a real out-of-memory kill at a limit lowered to 1 GiB, not at 4 GiB and not on Unraid; a file that reliably exhausts the limit could therefore restart the server each time it is uploaded (USER and above only, three uploads at a time, every restart visible in the container log; none of the test files does so at 4 GiB); containers installed before this change have neither limit nor restart policy until the operator adds them; and neither check has been run on the Unraid host. (3) libvips still parses JPEG and PNG natively (as in 14.3). (4) A stored original can be malicious for whatever opens the download (a PDF reader, an image viewer): VMN does not scan (HT6) and says so. (5) **Embedded metadata reaches guests by decision (H6)**; people are told on the Add document screen and in the user guide (16.2). (6) Resolved in 16.2: the routes exist only where a Workspace admin switched Documents on, and a file becomes permanent as a page of a Document. (7) A PDF is read into the parser's memory (up to the file limit, 100 MB at most). (8) Uploads are not audit events; the audited change is adding a file to a Document (16.2). (9) Reads (a page per request) rely on the global API rate limit; a viewer loading many pages at once can reach it — to be handled with the viewer in 16.2. (10) Real-iPhone uploads (Safari and Chrome, *High Efficiency* and *Most Compatible*) are not tested; only a `heif-enc` file was — in particular that libvips reads the container of real iPhone HEICs (tiled images) must be confirmed on a device. (11) Hard-linked backups share their data with the live file: a failing disk or a write into the file by something outside VMN damages both — off-host copies remain necessary (documented).
**Reviewed:** 2026-10-01

### Security check: Folders, Documents and the tool switch (Step 16.2)
**Threat surface:** a new set of Workspace resources over the most sensitive content so far: reading, changing, moving, deleting or restoring Folders and Documents of another Workspace by id (IDOR), also indirectly — a Folder of Workspace A as parent or target in Workspace B, a file of A as a page in B, a type of A on a Document of B; a file attached to two Documents; GUESTs changing content; roles below ADMIN switching tools; a tool that is "off" still answering somewhere, or switching it off destroying data; a Folder moved into its own subtree (a cycle that detaches or loops the tree), also by two concurrent moves; lost updates between people editing the same Document; restore bringing back more than was deleted, overwriting or merging with what exists now, or resurrecting content under a parent that no longer exists; "uploaded by / at" rewritten after the fact; history that does not match the change; deleted content silently lost — or silently still present; stored XSS or visual spoofing through names, titles, notes, tags and type names; unbounded Folders, Documents, pages, types or bodies; client-chosen ids or fields smuggled into creation; the uploader's hidden metadata reaching other members without anyone having been told.
**Controls added:** **Tool switch:** `workspace_tools`; `workspace.tools.manage` (ADMIN only) in the central policy; `authorizeTool` in every document, folder, type, trash and document-file use-case — membership first (non-member → `404 workspace_not_found`), then the switch (`404 tool_not_enabled` for every role, ADMIN included), then the capability; the switch is read again inside every write transaction; switching writes one row and an audit event and touches no content; there is no per-user setting. **Capabilities:** reads `document.view` (all roles), writes and the Trash list `document.manage` (USER, EDITOR, ADMIN), each write re-checking the actor's current role and ACTIVE status inside its `IMMEDIATE` transaction. **Scoping:** every lookup is by Workspace id + id; unknown, foreign and trashed ids answer one `404 folder_not_found` / `document_not_found` / `document_type_not_found` / `file_not_found`; and the database itself refuses cross-Workspace references through composite foreign keys (Folder → parent, Document → Folder, Document → type, page → Document, page → file — each together with the Workspace id). A file is a page of at most one Document (unique index); attaching a file of another Document is refused (`file_in_use`). **Tree integrity:** the rules are pure functions (`packages/domain/src/document.ts`: placement, depth ≤ 10, sibling names compared NFKC + case-insensitively, restore target and name) applied to the whole tree read inside the transaction, so two concurrent moves cannot form a cycle; a trigger refuses any `parent_id` that leads back to the Folder, a CHECK refuses self-parenting, a partial unique index refuses duplicate live sibling names. **Concurrency:** `revision` on Folder and Document; rename, move, edit and page changes are compare-and-set (`409 document_conflict`), never last-writer-wins. **Trash:** deleting sets `deleted_*`; a Folder's deletion marks exactly what was live below it with that deletion's id, so restore brings back that set and nothing deleted separately; a restored Folder is renamed "(restored)" rather than merged when its name is taken, and goes to the nearest existing ancestor when its parent is gone — and the answer says so; the database refuses `DELETE` on Documents and Folders outright (no code path, and no expiry, removes them — permanent deletion is 16.4). Files of trashed Documents are kept and stay charged. **Facts that cannot change:** who uploaded a Document and when (trigger); a Folder's creator; ids and Workspace of every record. **Audit:** every change writes its event (`FOLDER_*`, `DOCUMENT_*`, `DOCUMENT_TYPE_*`, `WORKSPACE_TOOL_*`) in the same transaction — a failing audit insert rolls the change back; metadata holds titles, names, counts, ids and the *names* of changed fields, never notes or file content; previews and downloads are not events. **Input:** strict Zod bodies (unknown fields such as `id`, `workspaceId`, `uploadedBy` refused), 64 KiB limit, lower-case UUIDv4 ids; domain normalisation with length bounds and control / bidi refusal for names, titles, type names and tags, notes as plain multi-line text, calendar-date and year validation, built-in type keys from a fixed list; DB CHECKs repeat the bounds. Limits: 1000 Folders, 50 000 Documents, 50 files per Document, 100 own types, 200 Documents per move, 200 Documents listed per Folder (replaced in 16.3 by pages of fifty). **Output:** responses carry display names — no user ids, emails or storage names; the web client renders everything as text (React escaping; `web-output-safety.test.ts` still passes); the CSP is unchanged. **Metadata notice:** the Add document screen states, before any file is chosen, that files are kept exactly as uploaded, may contain location or author data, and can be downloaded by everyone in the Workspace including guests; the user guide says the same.
**Negative tests:** `packages/domain/src/document.test.ts` (field rules; tree rules; a seeded random walk of 4800 creates, moves, deletes and restores asserting after every step: no cycle, no live Folder under Trash, no duplicate sibling name), `packages/database/src/document-use-cases.test.ts` (tool off for every role incl. ADMIN, only ADMIN switches, switch re-checked in the write, data kept; GUEST refused on all fifteen write and Trash operations; a non-member and Home's ids under Office on every operation; cross-Workspace parent, target, file and type; DB-level refusal of cross-Workspace references, of a cycle, of deleting, of changing upload facts; stale revisions; `file_in_use`; restore outcomes incl. rename and nearest ancestor; no expiry after 400 days; files of trashed Documents survive housekeeping while a removed page's file does not; demotion between check and write; audit failure rolls back; two concurrent cycle-forming moves on separate connections — exactly one succeeds), `apps/server/src/http/document.test.ts` (404 `tool_not_enabled` on every route for every role before enabling and after disabling; 401 / 403 without `Origin` / 403 GUEST / 404 outsider on all fourteen writes; Home's ids under Office → 404; strict bodies and stable codes; nothing created by refused requests; no ids, emails or hashes in responses; nothing of a Document in the captured log), `apps/server/src/http/route-security.test.ts` (all 21 new routes: session, non-member, child ids under another Workspace with the tool on in both, malformed ids; Home unchanged afterwards), `packages/permissions/src/policy.test.ts`, e2e (tool absent → page not found; switch on / off; the metadata notice; upload with one refused file; keyboard reordering; byte-identical downloads; HEIC without preview; Trash and restore with rename; axe at 1280, 390 and 320 px in Light and Dark; no CSP violation).
**Secrets/data involved:** titles, notes, tags, dates and types of household documents; Folder names; display-name snapshots of who uploaded, modified and deleted. No credentials.
**Logging review:** no new log output. Request logs hold routes with ids; titles, names and notes travel in JSON bodies, which are not logged (asserted on the captured log). Audit metadata: titles and names, never notes or content.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/document-routes.ts`); decisions in `packages/application/src/documents/documents.ts` and `tools.ts` (`authorizeTool`); in-transaction guard, tool re-check, Workspace scoping and tree rules in `packages/database/src/document-repository.ts`.
**Open risks:** (1) **No permanent deletion yet (16.4):** what is in Trash stays, stays charged and cannot be removed by anyone through the app — a document uploaded by mistake (or one that must be erased) can only be hidden until then. (2) A page removed from a Document is deleted by housekeeping within the hour and cannot be brought back; the confirmation says the file is deleted. (3) Titles, Folder and type names persist in audit metadata after deletion (as Procedure titles do). (4) Trash is visible to USER and above only; a GUEST cannot see what was deleted. (5) A Workspace admin switching Documents off hides content from everyone, themselves included, until it is switched on again — audited, reversible. (6) Reads rely on the global API rate limit; a Folder view requests one thumbnail per Document (up to 200 — since 16.3 a page of fifty). (7) The tree rules read every Folder of the Workspace per write (bounded by the 1000-Folder limit). (8) Other members' changes arrive by polling (30 s), not by push. (9) The read-only presentation for a GUEST is covered by server tests and by the capability-driven rendering, not by an end-to-end run with a guest account (the e2e flow has one account).
**Reviewed:** 2026-10-01

### Security check: finding Documents (Step 16.3)
**Threat surface:** search, filters and sorting as a read surface over the most sensitive Workspace content: a query returning — or counting, or offering as a filter value — Documents of another Workspace or in Trash; a Folder, type or cursor of another Workspace used as a filter; SQL injection through the search text, tags, the uploader name, the sort or the direction; `LIKE` wildcards turning a search into a pattern oracle; a forged or replayed cursor reaching rows outside the listing; response time that depends on other Workspaces' content (a timing side channel); expensive queries as a way to exhaust the server (long search texts, many terms, deep paging, the filter-value scan); search words — themselves sensitive ("diagnosis", a name) — leaking through logs, addresses or referrers; the filter list of uploaders disclosing member identities to guests; derived columns that drift from the text they index, so that edited or deleted wording is still found.
**Controls added:** **No new capability and no new write path:** `findDocuments` and `documentFilterValues` are reads behind the same `authorizeTool(…, 'document.view')` as every Documents read (membership → tool switch → capability; non-member `404 workspace_not_found`, tool off `404 tool_not_enabled`). **Scope first:** the repository builds every listing, count and filter-value query from `workspace_id = ?` and `deleted_at IS NULL`, then adds the filters; a Folder filter is resolved among the live Folders of that Workspace (unknown, foreign or trashed → one `404 folder_not_found`), a type id or uploader name of another Workspace simply matches nothing. **Injection:** all values are bound parameters through Drizzle; search words become `LIKE ? ESCAPE '\'` patterns with `%`, `_` and `\` escaped, so everything typed is literal text; `sort` and `dir` are validated against fixed lists in the domain and then choose between fixed column references — no request text is ever part of a statement (the `sql-safety` test still holds: no `sql.raw`, no interpolated statement strings). **Bounds:** search ≤ 100 characters and ≤ 8 words (refused beyond, not cut), ≤ 10 tags, year 1900–2200, uploader ≤ 200 characters without control or bidi characters, a strict query schema that refuses unknown parameters, a fixed page size of 50 (no client-chosen limit), cursor ≤ 8 KiB of base64url; the global API rate limit applies. **Cursor:** the last row's sort value and id, base64url JSON; only its *shape* is validated against the order in use (`400 invalid_cursor` otherwise) — it is a position inside a query that is already scoped, so a forged one can skip rows of the caller's own listing and nothing else; it carries no authority and reveals nothing the page before did not show. **Counts:** the total is the count of the same scoped query; filter values (years, tags, uploader names) are read from live Documents of the Workspace only. **No cross-Workspace work (HT7):** search is a scan of the asking Workspace's own rows — FTS5 was measured and rejected partly because its shared index made one Workspace's response time depend on another's content. **Derived columns:** `title_key`, `tag_keys` and `search_text` are written in the same statement as the content they derive from (create and edit), required by a trigger on insert, and filled by `migrate` for older rows; they contain nothing the Document does not. **Output:** results are the 16.2 summaries — display names, no user ids, emails or storage names; the uploader filter works on the recorded display name precisely so that no member id is handed to a guest. **Search words in transit:** they travel in the query string of a same-origin `GET`; the request log redacts query strings (asserted on the captured log), `Referrer-Policy: no-referrer` keeps the address from other sites, and the Compose proxy writes no access log.
**Negative tests:** `packages/database/src/document-search-use-cases.test.ts` (Trash and the other Workspace never found by search, tag, uploader or any order, and not counted; filter values free of both; a Folder in Trash, of another Workspace or unknown → not found, with and without sub-folders; hostile search texts, tags and uploader names — `' OR 1=1 --`, `UNION SELECT`, `DROP TABLE` — find nothing and harm nothing; `%`, `_` and `\` are literal; unknown sorts and directions incl. `title; DROP TABLE documents` refused; too long, too many words, bad type, year, folder, tags refused; malformed cursors of twelve shapes and a cursor of another order refused; another Workspace's cursor shows only the caller's own rows; an outsider and a switched-off tool; a Document without search columns refused by the database; old wording not found after an edit; 10 000 Documents paged under four orders with uploads in between, a second Workspace of 2 000 beside it — each Document once, slowest request 14 ms), `packages/domain/src/document-search.test.ts` (folding, terms, wildcard escaping, query and cursor validation incl. prototype names such as `toString`), `apps/server/src/http/document.test.ts` (401 without session and `404 workspace_not_found` for an outsider on both routes; Home's Folder and type ids under Office; strict parameters with stable codes; injection strings in `q`, `sort` and `cursor`; no ids, emails or hashes in the body; paging with a Document added in between; nothing searched for in the captured log), `apps/server/src/http/route-security.test.ts` (the new route in the session and non-member sweeps), `apps/web/src/document-model.test.ts` (an address with unknown or malformed filter values is ignored, not passed on), e2e. Mutation checks in steps.md 16.3.
**Secrets/data involved:** titles, notes and tags of Documents (searched, never returned beyond the existing summaries); search words; years, tags and uploader display names as filter values. No credentials.
**Logging review:** no new log output. Search words, tags and uploader names are in the query string, which the request serializer redacts; the test captures the log and finds none of them.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/document-routes.ts`); the decision is `authorizeTool` in `packages/application/src/documents/documents.ts`; Workspace scoping, the Trash exclusion and every filter in `packages/database/src/document-repository.ts`.
**Open risks:** (1) **Search words appear in the browser's address** (`…/documents?q=…`), so that Back and reload keep the list: they are in the browser history of that device, and a reverse proxy other than the shipped one may log query strings — operators who add an access log should exclude or redact them. (2) Every member, guests included, can search and filter everything in the Workspace's Documents — consistent with the decision that guests read all Documents (H4); search adds speed, not access. (3) A search reads all searched text of the Workspace: bounded by 50 000 Documents and 4 000 characters of notes (139 ms measured in that worst case), by the page size and by the global rate limit — there is no separate limit for searches. (4) The uploader filter lists display names of people who uploaded Documents that still exist, also of members who have left — the same names the Documents themselves show. (5) Response time still reflects the *own* Workspace's size (inherent). (6) Titles, tags and notes exist a second time in folded form in the database and therefore in backups; they follow the Document (edited with it, in Trash with it, deleted with it in 16.4). (7) Recognised text (16.9) will need its own review: an index shared between Workspaces must not reintroduce the timing dependence rejected here.
**Reviewed:** 2026-10-02

### Security check: storage, export and permanent deletion (Step 16.4)
**Threat surface:** *Storage:* one limit now covers two upload paths — exceeding it through the other path, or through two uploads at once; a Workspace admin raising their own limit above what the server admin allows, or a member below admin changing it; a server-admin action reachable by a Workspace admin; a limit that silently deletes when lowered; the change of model reducing what a Workspace could store before; usage figures disclosing another Workspace's content or size. *Export:* a bulk copy of the most sensitive content, open to guests by decision — Documents of another Workspace or in Trash in the archive; ids of another Workspace as scope; an export as a way to exhaust disk reads, memory, file handles or bandwidth (huge selections, many at once, repeated); zip-slip and friends through titles, Folder names and file names (`../`, absolute paths, `CON`, control or bidi characters, names that collide or differ only by case, names that hide the real type); stored XSS in the HTML index when it is opened from disk (a `file:` origin), links that leave the archive or load remote content; a state-changing `GET` triggered from another site; the archive kept somewhere on the server; a truncated archive passing as complete. *Permanent deletion:* the first destruction of user content — by a role that may only restore, by a member of another Workspace, of things that are not in Trash, of more than the confirmation named; by a request forged from another site; by the passing of time; deletion without a trace; files still referenced being removed from disk; a person believing that a purge also erased backups.
**Controls added:** **Storage.** `storageUsageIn` is the single source of "used" and "limit": instruction images (14.3's own rule), Document originals, previews and Trash, grouped by content hash. It runs inside the `IMMEDIATE` transaction of `ImageRepository.register`, `DocumentFileRepository.register` and `addDerivative`, so no combination of concurrent uploads can pass the limit together; reads are never limited. The ceiling is written only by `setCeiling` — ACTIVE server admin, re-checked in the transaction, 100 MB – 1000 GB, `WORKSPACE_STORAGE_CEILING_CHANGED` in the security log, 30 changes per 15 minutes; the Workspace's own limit only by `setLimit` — `workspace.settings.manage` (ADMIN) through `authorizeWorkspace` and again in the transaction, refused above the ceiling by the use-case and by a database trigger, `WORKSPACE_STORAGE_LIMIT_CHANGED` in the audit trail. The limit in force is `min(ceiling, own limit)`. Neither write touches content. The breakdown is returned to Workspace admins (their Workspace) and server admins (all Workspaces: names and byte counts, nothing else); other members get used and limit. **Export.** `document.view` via `authorizeTool`, re-checked with the tool switch inside the transaction that resolves the scope, counts it, reads the plan and writes the audit event; the scope is resolved among **live** Folders and Documents of the route's Workspace — a foreign, unknown or trashed Folder is `404 folder_not_found`, a selection containing any such Document `404 document_not_found` (all or nothing). Bounds before anything is read from disk: 2 GB and 5 000 files (`413 export_too_large`, with the numbers), ≤ 200 selected Documents, one running export per person (`429 export_running`), ten export requests per 15 minutes per person; strict query schema. The archive is **streamed**: nothing is written to the server's disk or held in memory beyond the plan; files are opened lazily, one at a time, from paths built from stored hashes; a file that cannot be read aborts the stream. **Paths:** every segment is produced by `exportSegment` (NFC; white space collapsed; `\ / : * ? " < > |`, control and format characters → `_`; leading and trailing dots and spaces removed, so `.` and `..` cannot occur; Windows device names prefixed; ≤ 80 code points; never empty), files are prefixed with their page number and end in an extension of the **detected** format, and names in one directory are made unique without regard to case; `index.html` and `metadata.json` are reserved at the root; yazl additionally refuses absolute and parent paths. **HTML index:** generated from a fixed skeleton; every value passes `escapeHtml`; links are `./` + percent-encoded segments; no script, form, image, frame or remote reference exists in the generator, and the page carries `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'` and `referrer: no-referrer` for when it is opened from disk. The response is `application/zip`, `attachment`, `nosniff`, `no-store`, with a server-generated file name. `GET` is safe here because the session cookie is `SameSite=Strict` (no cross-site request carries it) and the only effects are an audit entry and bounded work. **Permanent deletion.** New capability `document.purge`, ADMIN only (matrix test), checked by `authorizeTool` and again — with the tool switch — inside the deleting transaction; `POST` with the `Origin` check, a strict body that names 1–200 items or says `all`, never both. Only rows that **are in Trash** in the route's Workspace can be named: anything else is "not found" and the whole request changes nothing. A Folder takes exactly what went to Trash with it; other Trash entries inside it are re-parented, not deleted. The delete statements themselves carry `deleted_at IS NOT NULL`, and the triggers `documents_delete_only_from_trash` / `document_folders_delete_only_from_trash` refuse anything else at the database. One audit event per item in the same transaction (subject id, title or name, counts — no notes, no file names, no content). Files are not deleted by the request: housekeeping removes a file only when no row references it and its upload is older than the grace period — the rule that already protected backups. There is no timer, schedule or expiry anywhere that purges. The confirmation dialog states the counts, that it cannot be undone, what the history keeps, and that backups are not affected.
**Negative tests:** `packages/database/src/storage-use-cases.test.ts` (an image refused because of Documents and a Document because of images; exactly one of an image and a file upload on two connections; a ceiling far below usage: nothing deleted, everything readable, nothing accepted; Trash counted and released only after purge **and** housekeeping; EDITOR, USER, GUEST and an outsider on the storage view and limit; a Workspace admin on the ceiling and on the list of Workspaces; limits out of range, fractional, above the ceiling — also by raw SQL; ceiling lowered below the own limit; purge by USER, EDITOR, GUEST, an outsider, with a live Document, a live Folder, another Workspace's ids, duplicates, an empty or unknown-kind selection — nothing deleted each time; raw `DELETE` of live rows refused; separately trashed items inside a purged Folder survive and restore; "Empty Trash" leaves the other Workspace's Trash and all live content; 400 days without a purge; export of another Workspace's Folder or Document, of Trash, of mixed selections; hostile titles and file names; too large; a second export while one runs; the slot freed after a failed delivery; no audit event for a refused export), `packages/domain/src/document-export.test.ts` (segments for `..`, absolute and Windows paths, device names, control, bidi and zero-width characters, over-long names; type-hiding file names; collisions; a broken Folder chain), `packages/import-export/src/documents-archive.test.ts` (the archive read back with a strict ZIP reader: originals byte-identical and stored; the index's tags, attributes and links enumerated against an allow-list with script-, image- and attribute-injection attempts in titles, Folder names, type names, notes, tags, uploader and file names; unsafe paths refused by the writer; an unreadable file ends the stream with an error), `apps/server/src/http/storage.test.ts` (401 / 403 / 404 on every new route for guest, user, outsider and no session; `Origin` required on writes; strict bodies; a Workspace admin on the server-admin routes; `storage_full` for both upload paths; export headers and content, Trash and the other Workspace absent from the bytes; the rate limit; purge refusals with nothing deleted; nothing of a Document in the captured log), `apps/server/src/http/route-security.test.ts` (all new routes in the session, non-member, child-id and malformed-id sweeps), `packages/permissions/src/policy.test.ts`, e2e (storage card, export download compared byte for byte, the deletion dialog's wording, server storage page; axe on each).
**Secrets/data involved:** everything a Workspace's Documents hold leaves the server in an export — originals with their embedded metadata, titles, notes, tags, names of uploaders, SHA-256 checksums of the files. Storage figures (bytes per tool). No credentials.
**Logging review:** no new log output. Export and purge requests appear in the request log as route and ids; query strings are redacted; audit metadata holds counts, a Folder name or a Document title — never notes, file names or content. A stream error is logged by type.
**Authorization review:** HTTP authenticates and parses (`storage-routes.ts`, `document-routes.ts`); decisions in `packages/application/src/storage/use-cases.ts`, `documents/export.ts` and `documents/documents.ts` (`purgeDocumentTrash`); in-transaction guards, scoping and the Trash condition in `packages/database/src/storage-usage.ts` and `document-repository.ts`.
**Open risks:** (1) **An export is a complete copy outside the application's control, and guests can make one** (decision P2): once downloaded, VMN's permissions, Trash and deletion no longer apply to it; the audit trail shows who exported what and when. (2) **Permanent deletion is not erasure from backups:** existing backups (hard links in `backups/documents`) keep the file until they rotate, and off-host copies for as long as the operator keeps them — said in the dialog and the documentation. (3) A purged file stays on disk until housekeeping runs and its upload is a day old; it is unreachable through the application meanwhile (no row), but an operator with shell access can still read it. (4) Titles of purged Documents and names of purged Folders remain in the append-only audit trail, by design; a title that is itself the secret cannot be removed. (5) A Workspace admin can empty Trash for everyone — irreversible, audited, and only what members had already deleted. (6) The export rate limit and the one-at-a-time rule are per server process; ten exports of 2 GB per person per quarter of an hour are still possible — a deliberate bulk feature on a self-hosted server, bounded but not cheap. (7) The export reads its plan (up to 5 000 files' worth of rows) into memory; the files themselves are streamed. (8) `index.html` relies on escaping and on containing no active element; its own CSP is defence in depth and is ignored by browsers for some `file:` cases. (9) SHA-256 values of files are disclosed in `metadata.json` to people who receive the files themselves anyway; storage names remain unusable as addresses. (10) The storage breakdown tells a Workspace admin how much Trash holds — content deleted by members they could list in Trash anyway. (11) Links (16.5) and Mail (16.11) will add relationships to exports: they must be filtered by what the exporter may read — the check in §3 stays the gate.
**Reviewed:** 2026-10-02

### Security check: links and Document versions kept for Runs (Step 16.5)
**Threat surface:** a Link as a side door: reaching, naming or counting a record the viewer may not read (another Workspace's Procedure, Schedule, Run or Document; a Document in Trash for a guest; anything of a switched-off tool); creating a Link across Workspaces by combining ids, also below the application; a guest creating or removing Links; a Link changing or deleting the records it connects; reminder messages carrying Document content through a linked Reminder; "Remind me…" creating a Schedule or taking dates from a Document without the person's review; a retained version as a way to rewrite history — changing a finished Run, its snapshot or its audit trail, or silently following later edits of the Document; retained files lost to housekeeping, to permanent deletion of the source or to a backup that no longer holds them; a wrong or sensitive Document kept with a finished Run for ever; retained files escaping the storage limit; a purged Document still named through its Links; unbounded Links.
**Controls added:** **A Link is two ids and nothing else.** No route returns a linked record's content: a Link's view carries kind, id, title and a state, and opening the record goes through that record's own routes with their own authorisation. Reading Links needs the Documents tool switched on, `document.view` and the view capability of the other kind (`procedure.view` / `run.view`); adding or removing needs `document.manage` and read access to the other end, checked by the use-case and again — with the tool switch — inside the `IMMEDIATE` transaction. Every lookup is by Workspace id + id: a Document, Procedure, Schedule, Run or Link of another Workspace is `404 document_not_found` / `link_target_not_found` / `run_not_found` / `link_not_found`, and a list asked from the wrong Workspace is empty. **In the database:** `links_ends_exist` refuses a Link unless both ends exist in the Link's own Workspace (and the type is a known one), `links_identity_immutable` freezes the ends, `run_documents_same_workspace` and `run_document_files_same_workspace` do the same for kept versions, and the composite foreign key ties each kept file to its Workspace. **Disclosure:** a Document in Trash is named to `document.manage` only (those who can open Trash); a Document deleted for good is never named — its end holds only when and by whom; deleted Procedures are shown as deleted by title, as their Runs and audit history already do. Targets that are deleted, in Trash or gone cannot be linked. **Reminders:** a linked Reminder is an ordinary Schedule created through the existing use-case (`schedule.manage`, existing limits and recipients); its messages are unchanged and contain nothing of a Document. "Remind me…" proposes only a title and creates nothing before the person confirms the schedule dialog. **Kept versions:** linking writes only to `run_documents` / `run_document_files` and one audit event with the Run's id — no statement touches `runs`, `run_sections`, `run_steps` or earlier events (tested by comparing the rows before and after); the rows are immutable by triggers and deletable only while the Run is ACTIVE (use-case check and trigger — P4 interim rule). The version copies the Document's details and references its files, which are immutable and content-addressed; the reference is part of the single rule that decides what housekeeping may delete and what a backup must hold, and the files are charged to the Workspace's storage ("kept for executions" once no Document holds them). Files are served by the existing document-file routes: `document.view`, Workspace + file id. **Purge:** marks the Document's end of every Link as gone in the same transaction (a trigger refuses the deletion otherwise) and leaves kept versions untouched. **Bounds:** 50 Links per Document, 20 Documents per Run, strict bodies and query (exactly one of `procedure` / `schedule`).
**Negative tests:** `packages/database/src/link-use-cases.test.ts` (guest cannot link, unlink or keep; outsider gets nothing; every cross-Workspace combination for Document, Procedure, Schedule, related Document and Run, in both directions; the same by raw `INSERT`, plus an unknown type and a non-existent Document; ends cannot be updated; role lost between check and write; tool switched off; targets deleted or in Trash refused; Trash title withheld from a guest and shown to a manager; purged Document unnamed, with when and by whom; a Link with both ends purged removed; the Run's row, Steps, detail and earlier events byte-equal before and after linking; the kept version unchanged through retitle, replaced page, Trash, purge and two housekeeping runs past the grace period, files compared by SHA-256; removal from a finished Run refused for USER and ADMIN and by raw SQL; kept rows cannot be updated; storage line and total), `apps/server/src/http/link.test.ts` (401 / 403 / 404 with stable codes on every route for guest, outsider, no session and missing `Origin`; strict bodies and queries; no ids, emails or hashes in responses; kept file served byte-identical to a guest and 404 to another Workspace; the Run's history gains one entry; nothing of a Document in the captured log), `apps/server/src/http/route-security.test.ts` (seven new routes in the session, non-member, child-id and malformed-id sweeps, with a real Link and a real kept version), e2e.
**Secrets/data involved:** titles of Documents, Procedures and Reminders as Link labels; a copy of a Document's details (title, type, dates, notes, tags) and references to its files, kept with a Run beyond the Document's own life. No credentials.
**Logging review:** no new log output. Audit metadata: the Document's title, the linked record's kind, id and title; for a kept version the Document's id, title and number of files — never notes or content.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/link-routes.ts`); decisions in `packages/application/src/links/use-cases.ts`; in-transaction guard, tool re-check, scoping and the lifecycle rules in `packages/database/src/link-repository.ts`; database triggers in migration 0031.
**Open risks:** (1) ~~P4 is undecided~~ — decided and implemented on 2026-10-02: see "Security check: removing a kept Document version from a finished Run (P4)" below. (2) **A kept version defeats permanent deletion of its content by design** (H10): purging the Document does not remove what a Run keeps, and the purge confirmation does not yet say so per item. (3) Notes and tags are copied into the kept version and stay readable to every member through the Run. (4) Titles of linked records persist in audit metadata. (5) With the Documents tool switched off, kept versions are hidden with the tool; the Run's history entry "linked the document …" stays visible with the title. (6) "Remind me…" is two requests: if linking fails after the Schedule was created, the Schedule exists without the Link. (7) A deleted Procedure remains named on Documents it was linked to — as in its Runs. (8) Future record types (Contacts, Maintenance, Equipment, Mail) extend the triggers; Mail and anything guests may not read need per-viewer filtering of Link lists — not built, because every current target is readable by every member.
**Reviewed:** 2026-10-02

### Security check: removing a kept Document version from a finished Run (P4, Step 16.5)
**Threat surface:** the one way to take something out of a finished Run's record — and therefore the one place where "history is immutable" has an exception: removal by someone who is not a Workspace admin, by an admin of another Workspace, or through a request forged from another site; removal without a deliberate decision (a stray click, a replayed request); removal that leaves no trace, or a trace that can later be edited away; a removal note that itself keeps the sensitive content it was meant to remove (title, notes, file names, ids that lead back to the files); the removed files still reachable by their ids; a removal that damages more than it names — the original Document, versions other Runs keep, the Run's Steps or its earlier history; files deleted from disk while something still needs them; storage figures that no longer match what is stored; the belief that backups were cleaned as well.
**Controls added:** **Who:** new capability `run.document.remove`, ADMIN only in the central table; the use-case checks membership, the Documents tool switch and the capability, and the repository re-checks the actor's current role and the tool inside the `IMMEDIATE` transaction. Server admins who are not Workspace admins have no such right. **Deliberate:** `POST` with the `Origin` check; a strict body whose `confirm` must be the literal `true` and whose `reason` is required — 1–500 code points of plain text, control and bidi characters refused; the dialog disables its button until a reason is typed and "I understand that this cannot be undone" is ticked. **Scope:** the version is looked up by Workspace id + Run id + version id; a version of another Workspace or another Run, an unknown or already removed one is `404 link_not_found`; an ACTIVE Run is `409 run_still_active` (the ordinary removal applies there, unchanged). **Trace:** the removal writes, in the same transaction, a row in `run_document_removals` (who, when, why; when and by whom the version had been linked; number of files) and the audit event `RUN_DOCUMENT_REMOVED` with the Run's id. Notes can never be updated or deleted (triggers), audit events are append-only as always. **No content in the trace:** neither the note nor the event holds the title, type, dates, notes, tags, the source Document's id, file names or file ids — asserted by a test that searches the stored rows and the API answer for each of them. **The database enforces the rule:** a kept version of a finished Run can only be deleted when its removal note exists (`run_documents_delete_needs_note`, `run_document_files_delete_needs_note`), and a note can only be written for an existing version of a finished Run of the same Workspace. **Access ends at once:** the version disappears from the Run's listing, from the Document's Linked section and from exports; for each of its files that nothing else references (no Document page, no other Run's version) the file row and its preview rows are deleted in the same transaction, so the document-file routes answer 404 for it immediately. **Nothing else is touched:** files still referenced elsewhere keep their rows; the transaction issues no statement against `runs`, `run_sections`, `run_steps`, `documents`, `document_pages`, other `run_documents` or earlier `audit_events`. **Storage** is computed from the rows, so it drops exactly by what was released and not at all while another reference remains; the bytes are removed from disk by housekeeping under the unchanged rule (no row uses the hash, grace period passed).
**Negative tests:** `packages/database/src/link-use-cases.test.ts` (USER, guest, an outsider, and another Workspace's admin with these ids; a role lost between the use-case's check and the transaction; missing confirmation; empty, blank, over-long and bidi reasons; a version of another Run; an ACTIVE Run; raw `DELETE` of a finished Run's version without a note; raw `UPDATE` / `DELETE` of a note; the trace searched for title, notes, tags, file name, Document id and file id; Run row, Steps, detail and earlier events compared before and after; the other Run's version compared by SHA-256; the Document's title, pages and revision; storage unchanged while another Run needs the files and reduced when the last reference goes; the released file refused at once, the Document's own page still served; bytes gone only after housekeeping), `apps/server/src/http/link.test.ts` (401, 403 for USER and guest, 403 without `Origin`, 404 for an outsider and for the ids under another Workspace; `{}`, missing `confirm`, `confirm: false`, `confirm: "yes"`, missing reason and an extra field → `400 invalid_request`; reason rules with stable codes; nothing removed by refused requests; the listing and the history afterwards), `apps/server/src/http/route-security.test.ts` (session, non-member, child-id and malformed-id sweeps), `packages/permissions/src/policy.test.ts` (ADMIN only), e2e (dialog wording, disabled button, note, no download links). Mutation checks in steps.md.
**Secrets/data involved:** the reason (free text, kept permanently, readable by everyone who can see the Run); display names of who linked and who removed. The removed version's details and files are what the operation takes away.
**Logging review:** no new log output; the reason travels in the JSON body, which is not logged.
**Authorization review:** HTTP authenticates and parses (`link-routes.ts`); decision in `removeRunDocumentFromFinishedRun` (`packages/application/src/links/use-cases.ts`); in-transaction guard, scoping, the note and the release of files in `removeFromFinishedRun` (`packages/database/src/link-repository.ts`); triggers in migration 0032.
**Open risks:** (1) **The earlier history entry keeps the Document's title:** `RUN_DOCUMENT_LINKED` was recorded with the title when the Document was linked, and audit history is never rewritten — a title that is itself sensitive stays readable in the Run's history. The dialog says so. Removing that would mean rewriting an audit event, which this project does not do; it would need its own decision. (2) **Backups are not cleaned:** existing backups keep the files and the removed rows until they rotate, and off-host copies as long as the operator keeps them — stated in the dialog and in `deployment.md`. (3) A released file's bytes stay on disk until housekeeping has run and the grace period has passed: unreachable through the application, readable with shell access. (4) The reason is whatever the admin writes; the field asks not to describe the document. (5) A Workspace admin can remove evidence from finished Runs: by decision; every removal leaves a permanent, visible note and a history entry, and cannot be done silently. (6) Files that are still pages of the Document remain available through the Document — the removal concerns the Run's copy, not the Document. (7) With the Documents tool switched off, notes are hidden with the rest of the tool (the history entry stays), and removal is not possible until it is switched on.
**Reviewed:** 2026-10-02

### Security check: Contacts (Step 16.6)
**Threat surface:** personal data of people who are not users and never agreed to anything (names, numbers, addresses), visible to every member of a Workspace; a new permission boundary and tool switch; reading or changing Contacts of another Workspace through an id, a search, a cursor, a duplicate hint, a link or an import; a guest changing or bulk-exporting them; **two parsers of files from anywhere** (CSV, vCard) — oversized or deeply quoted input, wrong encodings, folded and quoted-printable lines, embedded photos, text that pretends to be a second card; an import that saves before it is confirmed, or saves something other than what was shown; **exports opened by other programs** — spreadsheet formulas in CSV, values that break out of a vCard property; **stored values that become links** — `javascript:` or `data:` websites, `tel:` / `mailto:` with injected parameters; names that reorder text; data that outlives a permanent deletion in history, links, logs or duplicate keys.
**Controls added:** **Permissions:** `contact.view` (all roles), `contact.manage` and `contact.export` (USER and above), `contact.purge` (ADMIN) in the central table (exact-matrix test). Every use-case goes through `authorizeTool` (membership → tool switch → capability); every write runs in an `IMMEDIATE` transaction that re-checks the actor's current role and the switch. A switched-off tool is `404 tool_not_enabled` on every route for every role, and Contact links disappear from Documents. **Isolation:** every query starts with the route's Workspace id; ids of another Workspace, of Trash (for live routes) and unknown ids are the same `404`; duplicate lookups are scoped twice (keys and Contacts); a cursor is only a position inside the Workspace's own listing; the Link trigger refuses a Contact, Procedure or Document of another Workspace whatever code asks. **Validation** (domain, and again as CHECKs for the bounds and the website): names and labels without control or bidi characters; phone numbers of digits and formatting characters only; email addresses by the account rule; websites only absolute `http` / `https` without credentials. **Links:** `tel:` is built from digits and `+` only, `mailto:` from a percent-encoded checked address, both on the server; the client renders a link only when it matches the expected scheme and shape, and websites open with `noopener noreferrer`. All values are rendered as text by React; nothing is HTML. **Import:** the body is not inspected and the file not parsed until the actor is authorised (test with a counting parser); 1 MiB (enforced by the body limit and again by the decoder), 1000 contacts, 10 000 characters per value, 300 columns, at most 5000 rows read; strict structure (unclosed quotes, text outside a card, unclosed or nested cards refuse the whole file with a stable code and line — never content); unknown or binary properties are skipped without decoding; quoted-printable is decoded as text only; the preview writes nothing; the second request carries the confirmed entries and every one is normalised again — all or nothing, bounded by the Workspace limit of 10 000. Preview requests are rate-limited per person. **Export:** `contact.export` re-checked in the transaction that reads the Contacts and writes the audit event; always a download (`attachment`, `nosniff`); CSV neutralises leading `= + - @`, tab, CR and `'`, doubles quotes; vCard escapes `\ , ;` and line breaks and folds by bytes — a value cannot start a property or a card. Rate-limited. **Privacy of history:** Contact audit events hold ids and counts only; Document-link events omit a Contact's name; a Contact in Trash or deleted for good is "a deleted contact" on linked records. Permanent deletion removes the row and its keys and marks its Links in one transaction; a test then searches every table for each of the person's values. **No Contact value is logged** (test over the captured server log).
**Negative tests:** `packages/database/src/contact-use-cases.test.ts`, `apps/server/src/http/contact.test.ts`, `apps/server/src/http/route-security.test.ts`, `packages/import-export/src/contacts.test.ts`, `packages/domain/src/contact.test.ts`, `apps/web/src/contact-model.test.ts`, `packages/permissions/src/policy.test.ts`, e2e — listed with the mutation checks in steps.md 16.6.
**Secrets/data involved:** names, organisations, phone numbers, email and postal addresses, websites and free-text notes of third parties. No credentials.
**Logging review:** no new log output. Import files travel as request bodies and export files as response bodies, neither of which is logged; search words are in the query string of `GET …/contacts?q=` and therefore in the access log like every query string (as for Documents, 16.3) — a searched name or number can appear there.
**Authorization review:** HTTP authenticates and parses (`contact-routes.ts`); decisions in `packages/application/src/contacts/use-cases.ts` (and `links/use-cases.ts` for Document ↔ Contact); in-transaction guards, scoping and audit in `packages/database/src/contact-repository.ts`; database triggers in migration 0033.
**Open risks:** (1) **Every member, guests included, sees every Contact** — by decision; there are no private Contacts. (2) **An export is a complete copy outside the application** (USER and above); it is audited, not prevented. (3) **Search words reach the access log** (see Logging review). (4) Backups keep deleted Contacts until they rotate. (5) Formula neutralisation protects spreadsheet programs that honour a leading apostrophe; a program that strips it and evaluates the rest is outside VMN's control. (6) A `tel:` or `mailto:` link hands a value to another program on the person's device; VMN restricts what the value can contain, not what that program does. (7) The website of a Contact is whatever `http(s)` address a member entered — it may be a malicious site; it opens in a new tab without access to VMN. (8) Duplicate detection is a hint with known blind spots (misspelled names, national vs. international numbers) — nothing relies on it. (9) vCard and CSV are read by parsers written for this project (no dependency was added): small, bounded, strict and fuzzed, but not battle-tested like a library; they only ever produce plain strings that then pass the same validation as typed input.
**Reviewed:** 2026-10-02

### Security check: Maintenance (Step 16.7)
**Threat surface:** a new permission boundary that must not be inferred from another tool's (Documents and Contacts are readable by guests by their own decisions; Maintenance by its own — P3); records with costs read by guests; a status that others rely on ("is the boiler serviced?") changed by someone who may not, changed silently, overwritten by a stale screen, or **changed automatically** by a Run, an Occurrence or a Reminder; a Cancelled record passing as Completed; reading or changing records of another Workspace through an id, a filter, a cursor, a Contact id or a link; links revealing a Document, Run or Contact the viewer cannot read, or naming something of a tool that is switched off; a cost field that is evaluated somewhere (floating point, spreadsheet formulas, sums across currencies); a second, unaudited source of notifications.
**Controls added:** **Permissions:** `maintenance.view` (all roles — decided), `maintenance.manage` (USER and above), `maintenance.purge` (ADMIN) in the central table (exact-matrix test); every use-case passes one gate (`enter`: membership → the Maintenance switch → the capability) and every write re-checks role and switch inside its `IMMEDIATE` transaction. **Nothing is inferred:** what of Contacts and Documents appears with a record is decided per request from *their* switches and *their* view capabilities (`MaintenanceScope`); with a tool off its names, links and filter are absent, not merely hidden in the browser. **Status:** one route changes it, with the revision the person saw; stale → `409`; every change audited with actor, from and to. The body of that route accepts a status, a revision and a day — nothing else; the edit route refuses a status. **Never automatic:** no repository other than Maintenance's writes `maintenance_records`, and Maintenance's writes only its own table, `links` and `audit_events` — asserted by comparing every other table before and after a full life cycle, and the record's row before and after its linked Run is completed or aborted. **Completed is unmistakable:** a completion date exists exactly while the status is Completed (CHECK), and the four statuses are the only ones (CHECK). **Isolation:** every query starts with the route's Workspace id; ids of another Workspace, of Trash and unknown ids are one `404`; the responsible Contact must be a live Contact of the same Workspace (use-case and trigger); the Link trigger refuses a Document, Procedure, Run or Schedule of another Workspace; a cursor is only a position. **Links:** adding needs `maintenance.manage` plus the other end's view capability (and the Documents tool for a Document), re-checked in the transaction; listing drops ends the viewer may not read; a record in Trash is unnamed on a Document; each tool removes only its own Links. **Cost:** validated decimal text and a currency code from a fixed list; stored as text (CHECK on its shape), compared with nothing, added to nothing; rendered as text. No route, field or screen holds a sum. **Notifications:** none originate here; "Remind me…" creates an ordinary Schedule through the existing use-case.
**Negative tests:** `packages/database/src/maintenance-use-cases.test.ts`, `apps/server/src/http/maintenance.test.ts`, `apps/server/src/http/route-security.test.ts`, `packages/domain/src/maintenance.test.ts`, `packages/permissions/src/policy.test.ts`, e2e — listed with the mutation checks in steps.md 16.7.
**Secrets/data involved:** what work was done on a home, when, by whom (a Contact) and at what cost. No credentials.
**Logging review:** no new log output. Search words and filters of `GET …/maintenance` are in the query string and therefore in the access log, as for Documents and Contacts.
**Authorization review:** HTTP authenticates and parses (`maintenance-routes.ts`); decisions in `packages/application/src/maintenance/use-cases.ts`; in-transaction guards, scoping and audit in `packages/database/src/maintenance-repository.ts`; triggers and CHECKs in migration 0034.
**Open risks:** (1) **Guests read costs and who did the work** — by decision (P3, Maintenance). (2) A status is only as true as the person who set it; the history says who and when. (3) Titles of records, and search words, reach history and the access log respectively. (4) Other members see a change on the board after up to 15 seconds; a change made on an outdated card is refused, not merged. (5) Backups keep deleted records until they rotate. (6) The repository's Documents-tool check when linking evidence is covered by the use-case's check in tests, not by a test of its own.
**Reviewed:** 2026-10-02

---

## 14. Outbound connections to configurable hosts (SSRF policy)

### Security check: lookup tables, Settings theme and tool manifests (45.3–45.9, 2026-11-21)

**Published in 0.17.0 (owner release 77, 2026-11-21).**

- [x] Theme and tool ids stay validated by the database: `theme_ids` and `tool_ids` (migration 0085) replace the CHECK lists with foreign keys, so an unknown theme or tool is still refused past the API (`FOREIGN KEY constraint failed`); the navigation-order triggers read `tool_ids WHERE navigable = 1`. Both lookups are server-wide, never part of a Workspace backup, and restore copies their ids unchanged (the foreign key refuses an unknown one). A test keeps both tables equal to the domain lists.
- [x] The Settings theme (45.6) and surface roles (45.5) are presentation only: no route, capability, schema or data flow.
- [x] `toolForCapability` (permissions) now reads the tool manifests; a test keeps every capability group owned by at most one tool, and the tool-off sweep reads the same manifests, so a capability and its routes cannot be gated by different switches. Equipment's routes move to `apps/server/src/modules/equipment/` unchanged and are registered from `SERVER_TOOL_MODULES`; the route security sweep (authentication, isolation, tool off) covers them like before. Nothing is loaded at runtime.

### Security check: "AI assistants allowed" per Workspace (45.11, 2026-11-20)

A Workspace admin (`workspace.settings.manage`, re-checked inside the `IMMEDIATE` write, audited
`AI_ASSISTANTS_ALLOWED` / `_BLOCKED`) can switch AI assistants off for the whole Workspace; on by
default (migration 0084). Off is enforced on the server at every MCP entry: `McpRepository.authorize`
refuses a call naming the Workspace (`AiAssistantsBlockedError` → `ai_not_allowed`, nothing changed),
returns the grant with that Workspace removed for Workspace-less tools (`list_workspaces`, Map tool
listing), `approve` refuses it for a new connection, and `delegationAllows` refuses every delegated
write inside its transaction. Grants are not modified (they stay immutable), so switching back on
restores access without reconnecting. Negative tests: `apps/server/src/http/mcp-errors.test.ts`.

### Security check: one outbound HTTP client (45.10, 2026-11-20)

Every request the server makes to another host goes through `@vergissmeinnicht/outbound`
(`outboundFetch` + `readBounded`, or `readBoundedChunks` for SSE): HTTPS only on the default port, no credentials or fragment in
the URL, an allowlist per caller (exact host names, or a predicate for fixed paths), `redirect:
'error'`, `credentials: 'omit'`, a timeout combined with the caller's abort signal, a declared
`content-length` checked before reading and the body streamed with a byte cap; errors carry only a
stable reason (`blocked`, `unreachable`, `too_large`, `bad_response`), never the URL (it may hold
an API key, a bot token or a signature) or the network error. Callers: the weather adapters and
Daily Planet sources (`WEATHER_HOSTS` in `packages/weather/src/http.ts`; adding a host there was
previously not needed because any HTTPS URL passed), Telegram (`api.telegram.org`; its answer is now
streamed with the 1 MiB cap instead of read whole first) and the map download (`mapPath` in
`apps/server/src/map-data/remote.ts`). ESLint (`no-restricted-globals: fetch`) refuses a direct
`fetch` in server code outside the client and tests. The one exception is the ChatGPT file download
(`apps/server/src/integrations/chatgpt-files.ts`): it must connect to a DNS-resolved, verified public
address with `node:https`, and applies the same rules (allow-listed hosts, HTTPS/TLS 1.2+, no
redirects, timeout, size cap, URL-free errors) itself.

**Negative tests:** `packages/outbound/src/outbound.test.ts` (scheme, port, credentials, fragment,
look-alike host, predicate; blocked URL never reaches fetch; redirect/credentials options; network
error without the URL; timeout; declared and streamed size caps, malformed length); existing weather,
Telegram and map-data tests unchanged and passing.
**Security impact:** MEDIUM (hardening): weather requests are now limited to the listed hosts;
Telegram reads are capped while streaming. No new route, credential or capability.

### Address lookup review (44.3, owner request 2026-11-17)

Only a current Map editor (EDITOR/ADMIN) may deliberately send reviewed address/search text
to the fixed HTTPS Photon endpoint `photon.komoot.io/api/`. The screen names the provider,
explains transmission and requires an explicit lookup action; ordinary Save never sends an
address. This narrowly extends the earlier no-geocoding design. No arbitrary endpoint, redirect,
API key, browser geolocation, bulk/background lookup, remote image or MCP operation is added.
JSON-body input is bounded and control characters refused. Normal cookie/CSRF, enabled-Map,
Workspace and current role checks run before lookup and again before returning results.
Provider replies are capped, typed and rendered as text; OSM source links are generated from
bounded typed identifiers. One process admits at most one request at a time and one start per
second, with a ten-second deadline and a persisted per-account request limit. A bounded,
one-hour memory cache is keyed by Workspace and a query hash, never backed up or logged.
No query appears in VMN request URLs/logs, and no saved point changes until explicit Save through
the existing revisioned, audited place mutation. Keep uncertainty and manual pin entry available.
**Verified:** negative tests cover role/tool/Workspace denial before network, CSRF/consent,
provider failure/redirect/oversize/malformed input, cache isolation, single-flight admission,
the per-account 20/hour limit across restart, query-free logs and tool/role/membership/account
revocation before returning results. Browser tests cover deliberate lookup, candidate selection,
approximate precision and explicit Save. No new credential, upload, database column or backup
content is added. See ledger 44.3 for regression and responsive UI evidence.


### Security check: managed regional basemaps (44.2, 2026-11-17)

The owner approved in-app area selection, server-side regional map downloads and explicit
updates. Only ACTIVE server admins may search, start, cancel or inspect download jobs.
Provider hosts and paths are fixed in code: Protomaps build metadata and dated PMTiles
archives, Protomaps Noto glyphs and Open-Meteo locality search. No submitted URL, credential,
shell command, uploaded archive or device geolocation is accepted. HTTPS requests refuse
redirects, send no cookies/credentials, validate response/range sizes, and have deadlines.
Untrusted build keys are constrained to dated archive names and never become arbitrary URLs.

One bounded worker handles extraction at a time, outside the HTTP thread, with a fixed
memory budget, total deadline, tile/request/download/storage bounds and cancellation.
Only public map data is downloaded; the selected area is disclosed to the tile source and
search words to the locality provider, explained before download. Private saved places and
visits are never sent. The old map remains available until complete validated output is
published through an atomic manifest; versioned URLs prevent mixed reads during replacement.
Interrupted/staged files are cleaned on startup and failure. Managed data lives beside the
database on its existing persistent volume, outside Workspace backups; legacy operator mounts
continue to work. Explicit updates only; no scheduled downloads or automatic paid service.

**Implemented controls:** one worker with a 192 MiB old-generation / 32 MiB young-generation
JS heap budget, 20-minute deadline and termination on cancellation/shutdown. Buffers and
decompression have separate bounds (8 MiB expansion per directory/metadata/tile). An area is
10–200 km at supported latitudes, at most 400,000 candidate tiles, 2,048 directories / depth 3,
4,096 upstream requests, 1 GB of selected tile payload and 128 MB additional transfer budget.
Individual HTTP reads have a 30-second deadline and response caps; archive reads require exact
206 ranges and a stable strong ETag. A download requires at least 3.2 GB free first. Download
requests are persisted at three per admin per 15 minutes, locality searches at 30. No credentials,
provider cookies, arbitrary URL or redirect is accepted. Directory/metadata formats, MVT type,
source layers, compression, glyph signature/size and archive offsets are checked. Validation is
bounded format checking, not a claim of full semantic verification of every vector feature.
Generated TileJSON metadata contains only fixed plain-text attribution and allowlisted layer
names; upstream attribution HTML, URLs and other metadata are not forwarded to the browser.

Output is streamed to staging; tile bytes, glyph files and directories are flushed before an
atomic active-manifest rename. The generated version UUID, actor UUID, timestamp, area and
source build are retained in an immutable install manifest. The admin's current ACTIVE/admin
status is rechecked before publication. Cancellation after publication cannot undo that install.
At most the active and previous payloads are kept; older install manifests remain. The public
static allowlist exposes only versioned PMTiles, font PBFs and their OFL license, never install
manifests. The browser's manifest names only generated local asset paths and adds no private
Workspace content. Existing operator mounts remain the fallback until the first managed install.

**Verification:** negative HTTP tests cover anonymous/non-admin/CSRF refusal and invalid area
bodies; the exhaustive route-security sweep covers the new admin endpoints. Codec/download
tests exercise malformed/oversized directory input, decompression limits, fixed-host rejection,
redirect refusal, response caps, exact ranges, changed ETags, malformed fonts, complete fixed
provider fixtures, removal of upstream attribution HTML and regional output readable through
the existing PMTiles library. Manager
tests cover overlapping starts, cancellation, source failure, restart cleanup and admin revocation
before publication. HTTP tests verify versioned 206 reads, stale replacement refusal and private
manifest exclusion. Automated tests use provider fixtures exclusively. Separate manual verification
downloaded the real Triora 100 km region through the worker; the official PMTiles CLI accepted
the generated archive, and the production-CSP browser rendered it. Full suite: 1,890 passed;
final focused cases after the last changes: 13 passed. Browser checks cover Light/Dark at
320/390/1440 px, task completion, axe, keyboard/touch, overflow and reduced motion.

**Limits:** fixed providers see requested public region ranges/search text and must be reachable.
An interrupted job must be explicitly restarted. Existing map views should be reopened after
replacement; payloads older than the retained previous version are removed. The JS heap budget
does not cap the entire process RSS; bounded buffers and the operator's existing container memory
limit remain relevant. One VMN process owns this data directory; multi-process shared-volume
installation coordination is not added. Release verification is recorded in steps.md; live deployment remains separate.

**0.16.1 release audit blocker (2026-11-17):** the unchanged `pnpm audit --audit-level high`
gate rejects picomatch 4.0.7 under
[GHSA-fc5q-39xc-vjpf](https://github.com/advisories/GHSA-fc5q-39xc-vjpf) (single-branch repeated
extglob ReDoS). The advisory was reviewed/updated November 17 and lists affected versions
through 4.0.7 with no patched version. npm's newest published version is 4.0.7. Dependency
paths include build/test glob tooling; a source search finds no direct VMN picomatch calls,
but this does not establish whole-tree runtime non-reachability. No exception, suppression,
replacement package or audit gate change has been introduced. Publication requires a reviewed
security resolution; the owner count is unchanged. CodeQL's separate URL-matching findings
were in provider fixtures and were fixed by exact parsed-host comparisons, matching the
production allowlist. Release status is tracked at the top of steps.md. Candidate `74ab897` passed CodeQL, both browser suites and native amd64/arm64 smoke/scans; at that checkpoint the audit and aggregate gates were failed. The reviewed §10 mitigation resolved this hold; final publication is recorded in steps.md.

*Not covered by this policy:* hosts fixed in code with no configurable part — `api.telegram.org` (13.7) and the weather providers of 19.4 (`api.open-meteo.com`, `geocoding-api.open-meteo.com`, `api.met.no`; see "Weather providers and provider credentials") and of The Daily Planet's weather (43.7: `api.brightsky.dev`, `feeds.meteoalarm.org`, `allertaliguria.regione.liguria.it`; see "Daily Planet workspace weather").

_Policy defined 2026-10-01 (steps.md 16.0); no code uses it yet. It is a prerequisite: no feature may open a connection to a host supplied through the application before it follows this section and has its own "Security check". First planned user: Mailboxes (16.10, IMAP/SMTP — its threat model is written there, task 2). Webhooks, ntfy and Gotify would fall under it as well._

### Scope
- **Covered:** every connection the server opens to a host name or address that a user or admin entered through the UI or API (any role, including server admins) or that arrives in content (a URL in a file, a message, an import).
- **Not covered:** hosts fixed in the code (`api.telegram.org`, 13.7) and hosts set by the operator in the server's own configuration (the SMTP relay of 9.1, which may be a loopback or private relay by design). They keep their own controls. A setting that moves from operator configuration into the UI becomes covered.
- **Content never causes a connection:** no URL found in a Document, extracted text, mail or import is fetched by the server. Remote images in mail are loaded — if at all — by the viewer's browser after an explicit action, never by the server (§5).

### Rules
- [ ] **Public addresses only** (H20). The server resolves the host itself and classifies **every** returned address, A and AAAA. A connection is allowed only if all of them are public global unicast addresses; if any is not, the host is refused as a whole. Classification is an allow-list of "public", not a deny-list. Refused in particular: unspecified (`0.0.0.0/8`, `::`), loopback (`127.0.0.0/8`, `::1`), private (`10/8`, `172.16/12`, `192.168/16`), CGNAT (`100.64/10` — also Tailscale), link-local incl. cloud metadata (`169.254/16`, `fe80::/10`), unique-local and site-local (`fc00::/7`, `fec0::/10`), multicast and broadcast, reserved, benchmarking and documentation ranges, and every IPv6 form that embeds an IPv4 address — IPv4-mapped (`::ffff:0:0/96`), NAT64 (`64:ff9b::/96`), 6to4 (`2002::/16`), Teredo (`2001::/32`) — which is judged by the embedded address or refused.
- [ ] **No second resolution (DNS rebinding):** the connection is opened to the exact address that was validated, with the original host name used only for TLS (SNI and certificate verification). Every new connection — reconnects and retries too — resolves and validates again; a result is never cached as "safe".
- [ ] **Host input is strict:** a syntactically valid DNS name (IDNA-normalised) or a canonical IP literal, classified by the same rules; other numeric forms (decimal, octal, hexadecimal, shortened IPv4), names without a dot, trailing garbage, embedded credentials, paths and control characters are refused before any lookup. `localhost` and single-label names are refused.
- [ ] **Ports are an allow-list per feature**, fixed in that feature's Security check (Mail: the standard IMAP and mail-submission ports only). No free port choice — it would turn the server into a port scanner.
- [ ] **TLS is mandatory:** implicit TLS or STARTTLS, TLS ≥ 1.2, certificate verification against the host name; cleartext and STARTTLS downgrade are refused; there are no certificate exceptions.
- [ ] **No redirects or referrals** are followed, in any protocol. An HTTP-based feature treats a redirect as a failure.
- [ ] **Bounded:** connect, handshake and idle timeouts; response and message size caps; a limit on connections per target and per Workspace; reconnects with backoff and a bounded number of attempts.
- [ ] **Not an oracle:** refusals and failures are reported with a small set of stable codes that do not tell whether an internal host exists, which address a name resolved to, or whether a port is open; resolved addresses are neither returned nor logged. "Test connection" and every action that causes a connection are rate-limited per user and per Workspace (persisted limits).
- [ ] **Who may configure a target** is an explicit capability reviewed per feature and re-checked in the write transaction; a target is accepted only in a JSON body. The instance admin can switch each outbound feature off for the whole server.
- [ ] **One implementation:** a single module resolves, classifies and connects; features use it through a port and never open sockets or call a mail or HTTP library with a raw host themselves. A test guards this as `sql-safety.test.ts` guards SQL.
- [ ] **Credentials for a target** follow §9: sealed at rest, bound to their record, never returned, logged or placed in errors or audit metadata; a library error that could embed them is mapped to a stable code (as the Telegram adapter does).

### Required negative tests (with the first feature)
A host resolving to `127.0.0.1`, `10.0.0.5`, `192.168.1.10`, `100.64.0.1`, `169.254.169.254`, `[::1]`, `[fe80::1]`, `[fc00::1]` or `[::ffff:10.0.0.5]` is refused; a name with one public and one private address is refused; a name that answers public at validation and private at connection never reaches the private address; non-canonical IP forms and `localhost` are refused; a port outside the allow-list is refused; an invalid, expired or mismatching certificate and a stripped STARTTLS fail closed; a redirect or referral is not followed; refusals for "internal", "unresolvable" and "closed port" are indistinguishable to the caller where the policy says so; nothing about the target's credentials or resolved address appears in responses, logs or audit events; the rate limit on connection tests holds.

### Limits of this policy
- It protects the server's network position (internal services, the Docker network, the host, a VPN, cloud metadata). It does not make the remote server trustworthy: everything received from it is hostile input (§5).
- **Mail servers on a LAN, reachable only through a VPN, or on private addresses cannot be connected** (H20). The same applies to a self-hosted ntfy or Gotify on a private address. Allowing private targets would be a new product decision and a new review — not a configuration switch added while implementing.
- Egress filtering by the operator (firewall, container network) is useful defence in depth and is documented in `deployment.md` when the first feature ships; the application must be safe without it.
- A public host can still be an unintended target (another customer of the same provider, a public service used as a relay). The port allow-list, mandatory TLS with verification and rate limits bound this; it is not eliminated.

**Reviewed:** 2026-10-01 (policy only; to be re-reviewed with its first implementation in 16.10)

## 15. All-tool switches and Today aggregates (steps 17.1–17.2)

### Independent review: Document upload during tool disable (2026-10-03)

**Verified finding:** `uploadDocumentFile` checked Documents before staging/processing, but `DocumentFileRepository.register` only re-checked membership/role and quota. A member could start an upload, then have it accepted and charged after an admin disabled Documents. The regression disables Documents inside the processor, before registration; before the fix it returned a READY file and increased usage by 1277 bytes.

**Fix:** registration checks the Documents switch in its IMMEDIATE transaction, before quota or insertion; a disabled switch returns `tool_disabled`, translated to the existing unknown-resource error. No file metadata or derivatives are registered and usage stays unchanged. Staged content already committed to the immutable store can remain orphaned until ordinary housekeeping; it is unreachable through the API.

**Validation:** `packages/database/src/document-file-use-cases.test.ts` (20 tests), including the failing-before/passing-after regression and existing demotion, cross-Workspace, guest, byte-identity, quota and housekeeping checks. This finding does not establish the security of other routes or workers; that review remains ongoing.

### Independent review: trashed Document title in Maintenance links (2026-10-03)

**Verified finding:** `listMaintenanceLinks` filtered the other end's view capability but returned its Trash title and deleting actor to guests, unlike `listDocumentLinks`. A guest could call `GET …/maintenance/{id}/links` after linked evidence went to Trash and receive its title despite having no permission to open Document Trash.

**Fix:** the application strips the title and deleting display name of a trashed Document unless the current membership has `document.manage`. The link's existence and Trash state follow the existing Document-link policy; stored links and audit events are unchanged, and authorized managers still see the title.

**Negative test:** `packages/database/src/maintenance-use-cases.test.ts` reproduces guest disclosure before the fix and asserts null title/actor afterward, alongside a positive admin assertion. The existing HTTP Maintenance suite exercises the same use-case. No credential, parser, role or storage policy was added.

### Independent review: previews while Documents is disabled (2026-10-03)

**Verified finding:** the preview queue and derivative-writing transaction did not consult the Documents switch. A queued PDF continued to READY after disable, consuming additional quota and a retry attempt. The regression disables Documents during rendering of the second page; before the fix all three pages were stored.

**Controls:** enabled-tool checks before processing each page and inside the IMMEDIATE derivative transaction; resume queries select enabled Workspaces only. A disable pauses the file in PENDING without using a retry attempt; re-enable followed by the existing resume scan continues the same file. A parser job already in flight may finish, but its output cannot be registered or charged while disabled. The upload also re-authorizes before returning metadata after asynchronous preview work. A partial first-page/thumbnail pair is resumable.

**Negative test:** `packages/database/src/document-file-use-cases.test.ts` asserts unchanged quota, PENDING/zero attempts, no resume while disabled, and READY with three previews after re-enable. Orphan derivative bytes remain unreachable and follow ordinary housekeeping. This is an in-process queue; no new worker or infrastructure was introduced.

### Versioned Workspace tool settings (2026-10-04)

**Controls:** migration 0035 adds `tools_revision` without rewriting flags or history. HTTP changes require a nonnegative safe integer `expectedRevision`. The IMMEDIATE settings transaction checks current membership/capability and revision, then changes flag, increments revision and records the audit event atomically. Stale writes (including an off/on ABA) return 409; a current no-op changes nothing. GET returns flags and revision from one read transaction.

**Validation:** missing version rejected, concurrent same-version requests yield one success and one conflict, ABA refused, no-op stable, audit failure rolls everything back, upgrade preserves flags/history and initializes revisions. Full suite: 139 files / 1125 tests, typecheck and lint passed. Core-tool boundaries and aggregate rules are implemented below.

**Implemented 2026-10-04.** Extends the existing house-tool boundary to Procedures/Runs, Reminders, Lists, Calendar and every later functional tool. A Workspace admin changes flags with the existing authenticated, CSRF-protected, in-transaction permission checks and an atomic audit entry. New Workspace flags default off; upgrade preserves currently available core tools and existing flags. Disabling preserves data and quota.

Required regression checks:

- Non-admin and cross-Workspace requests cannot change flags; stale writes cannot overwrite another admin's change.
- Every disabled tool's read/write/file/export/stream/Knot/offline-replay route resolves as unknown; enabled tools cannot reveal its titles, linked data or counts. Role permissions still apply after enabling.
- Scheduled notifications for disabled source tools cannot send, even from queued work; re-enable obeys existing catch-up and deduplication limits. Calendar disable does not stop notifications. Disabled Mail cannot sync or mutate the provider; saved copies retain their own source-tool permissions.
- Aggregate statistics and recent activity use the same Workspace, role, enabled-tool and selected-filter scope as their source records, including at query time; unauthorised and disabled records are absent from totals. No cross-Workspace caches or revealing counts.
- Tool disable/re-enable keeps stored records, immutable history, retained versions and quota accounting unchanged.

### Implemented boundary and aggregate controls

Capability-to-tool mapping protects application reads; actor guards recheck active membership, capability and switches inside writes. Schedule source kind chooses PROCEDURES or REMINDERS independently; SQL filters sources before limits/generation. Calendar has its own view flag. Link mutations recheck both endpoints transactionally; reads/exports omit disabled endpoints. A file retained only by Runs requires Procedures as well as Documents. Storage usage retains all disabled-tool data. Knots cannot bypass switches; Run SSE reauthorises and closes after disable. Offline 404 `tool_not_enabled` retains the device queue and explains the blocked sync.

Reminder selection/claims and canonical pre-send rereads enforce source flags and current recipient eligibility. Mixed catch-up summaries discard ineligible grouped members without revealing their titles/counts or pausing enabled sources. Normal queued reminders remain pending while disabled; reenable atomically marks those older than 24 hours superseded, preserving their rows and all Occurrence/history state. Recent reminders retain delivery deduplication. A switch after the final check cannot recall a provider request already in flight. Documents processing checks before pages and derivative registration; an in-flight parser may finish but cannot register/charge while off.

Today counts and activity execute within a transaction that rechecks active membership, role and switches, filtered to the Workspace and selected assignment scope before limits. Only COMPLETED records count; linked Run/Occurrence activity is deduplicated. Schedule-zone local dates handle DST; Run weeks are explicitly UTC Monday–Sunday. The API merges at most five recent entries completed since the requested window start (19.1: default 3 days; the server holds a client-sent `recentSince` between now and 8 days back, so it can neither widen the window nor fail on a skewed device clock). No private cross-Workspace cache, costs or member rankings. Read-only Occurrence history uses the existing authorised source-aware Schedule endpoint.

**Regression coverage:** settings non-admin/cross-Workspace/stale/concurrent/ABA/no-op/audit rollback; upgrade/fresh defaults; exhaustive disabled core route sweep and live stream close; retained-only originals; preview pause/resume; source delivery disable races and mixed-summary retries; canonical progress/undo/filter/role/Workspace/DST/week boundaries. Equipment is now implemented and selectable (16.8 checks below); Mail remains planned and its future workers require dedicated checks.

**Review limits:** automated checks and fictional-demo inspection are not whole-app security certification. No physical-device/screen-reader or real production-database upgrade was performed. Dependency audit found one moderate transitive esbuild advisory and zero high/critical advisories (2026-10-04). [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99) concerns esbuild's development serving feature; the installed 0.18.20 copy comes through drizzle-kit tooling. VMN builds with Vite and does not invoke that esbuild serving feature. The dependency finding remains open; no unvalidated transitive override was applied.

### Security check: Today as cards (19.1, 2026-10-08)

**Security surface changed: LOW.** Presentation of Today plus one new read-only route and one bounded query parameter; no write, credential, file, outbound connection or new capability.

- **`GET …/maintenance/due-soon?today=YYYY-MM-DD`** (Maintenance due soon card, T5): the same gate as every Maintenance route — session, membership, Maintenance switch on (else 404 `tool_not_enabled` for every role) and `maintenance.view` (all roles, P3). Returns at most three live records (Planned or In progress dated today…+14 days, and overdue Planned) as id, title, date, status and a linked Equipment name — **no cost, Contact, description or sum**. The Equipment name appears only while Equipment is on and the viewer has `equipment.view`, from a live Equipment over a Link that is not gone. Trash, Cancelled and Completed records and other Workspaces never appear. `today` is the viewer's local date and must lie within a day of the server's UTC date (400 otherwise), so the window cannot be moved arbitrarily. Covered by the route-security sweep (non-member → 404) and `apps/server/src/http/maintenance.test.ts`.
- **`recentSince` on `GET …/home`**: an ISO instant, clamped server-side (see the paragraph above); invalid → 400. Only narrows what the existing, already authorised Today activity query returns. Covered by `packages/database/src/today-progress.test.ts`.
- **Visibility rule:** the browser asks for a card's data only when the card is shown (person's choice AND tool on); this is not a boundary — the server answers a switched-off tool's route with 404 regardless. Today cards are presentation, not tool hiding (AGENTS.md).
- Untrusted titles (Reminders, Lists, Maintenance, Equipment) are rendered as React text; no HTML, no links built from record content.

### Security check: personal Today layout (19.2, 2026-10-08)

**Security surface changed: LOW.** A per-user presentation preference, owner-only; no Workspace data, no capability, no outbound connection.

- **Storage:** `user_today_layouts` (migration 0041), one row per user, `json_valid` and ≤ 4096 bytes enforced by CHECK constraints as well as by the application. Never part of a Workspace, never shown to other members; not to be included in the Workspace backup (18).
- **Routes:** `GET/POST /api/account/today` act only on the signed-in user (no user id accepted — an extra field is refused by the strict body schema); session required (401), Origin/CSRF check as for every state-changing cookie request (403), body limit 8 KiB.
- **Strict write validation** (`parseTodayLayout`): exact keys, known version, density and size enums, card ids from a fixed list each at most once, per-card option schema (integer 1–10, retention enum, Clock & date `hour24` boolean — 19.3), no free text; anything else → 400 and nothing stored. Reads are tolerant only in the browser (unknown ids ignored), so a layout from another version never causes an error.
- **Not a security boundary:** the layout only selects which cards the browser renders and asks for; every card's data comes from routes that check membership, capability and tool switches themselves. A layout naming a card of a switched-off tool shows nothing (tested in `today-cards.test.ts`; server gates covered by the existing tool-switch sweeps).
- **Device copy:** kept in the IndexedDB context store keyed by user and removed with all device data on sign-out or when another account signs in (8.5 cleanup).
- Negative tests: `apps/server/src/http/today-layout.test.ts`.

### Weather providers and provider credentials (19.4; 19.4a implemented 2026-10-08)

**Security surface changed: MEDIUM** (19.4a: fixed outbound provider connections and stored personal location data; 19.4b will add sealed credentials — HIGH-sensitivity data, reviewed with that step).

- **Fixed provider hosts, not user-chosen hosts.** Endpoints are constants in `packages/weather`: `https://api.open-meteo.com/v1/forecast`, `https://geocoding-api.open-meteo.com/v1/search`, `https://api.met.no/weatherapi/locationforecast/2.0/compact`. No setting, request or stored value can change a host, path or scheme, so §14's user-chosen-host policy does not apply (like `api.telegram.org`). Every request: HTTPS only, `redirect: 'error'`, 8 s timeout, response streamed and refused above 512 KiB, JSON only, strict parsing of the few fields used (numbers must be finite; provider text is cut to length and dropped when it has invisible, control or direction-changing characters); every failure becomes a stable reason (`unavailable`, `rate_limited`, `bad_response`, `not_covered`, `not_allowed`) — the provider's own text and the URL never reach a response or a log.
- **Only the server connects** (MET's terms also forbid browser calls). Requests are caused only by a person viewing Today or the Weather page, searching, or asking which models cover a place — no background polling. Per-account persisted rate limits: search 30 / 15 min, model coverage 30 / 15 min. In-process cache keyed by provider, model, rounded place, elevation, time zone and credential scope (only `none` in 19.4a), bounded to 500 entries, one in-flight request per key; MET's `Expires` / `If-Modified-Since` honoured; a stale copy only with its time and never older than 6 h.
- **Personal data:** `user_weather_settings` (migration 0042) holds one row per person: place name (normalised single-line text ≤ 120), latitude/longitude **rounded to 2 decimals before storage**, IANA time zone, optional elevation, provider, model, display options; CHECK constraints on completeness and ranges. Read and written only for the signed-in person (`/api/account/weather*` take no user id; strict bodies). Never part of a Workspace, never shown to anyone else (server admins included), excluded from the Workspace backup (18). The last forecast is kept in the device's context store for offline display and deleted with all device data on sign-out.
- **Server control (W1):** `server_weather_settings` — master switch (default on) and allowed providers; changed only by an ACTIVE server admin, re-checked in the IMMEDIATE transaction, recorded as `WEATHER_SETTINGS_CHANGED` (the MET contact address itself is not logged, only whether one is set). Switched off: every `/api/account/weather*` route answers 404 `weather_off` and **no outbound request is possible**; personal settings are kept. There is no Workspace switch: weather is personal and appears only on the person's own Today.
- **What providers learn:** the server's IP address, rounded coordinates, an optional elevation, typed search text; MET Norway also the User-Agent `VergissMeinNicht (+project URL[; admin contact])`. Documented for users and admins.
- **Negative tests:** `packages/weather/src/weather-adapters.test.ts` (fixed hosts, no redirects, size cap, failures as stable reasons, missing values stay missing, hostile geocoding text dropped, MET User-Agent and revalidation, ≤ 2 decimals); `packages/application/src/weather/weather-service.test.ts` (one request for concurrent viewers, stale only ≤ 6 h, no unlabelled fallback from an explicit provider, disallowed providers and the switched-off server make no request); `apps/server/src/http/weather.test.ts` (own settings only, 9 malformed settings refused, extra fields refused, 401/403, admin-only server settings, audit without the contact, switched off → 404 on every route and zero outbound requests, settings kept). **No automated test reaches a provider**: the server test harness replaces the weather `fetch` with one that fails like a blocked network unless a test supplies recorded fixtures, and the e2e flow disallows all providers before supplying the forecast to the browser.
- **19.4b (credentials) — implemented 2026-10-08. Security surface: HIGH-sensitivity data (third-party secrets), reviewed with this step.**
  - **Optional by design:** weather works fully with the keyless providers; installing or enabling Weather never asks for a commercial account; Automatic never uses a credential provider, so nothing paid is ever used without an explicit choice of a person (their provider) or an admin (sharing server credentials).
  - **Storage:** `weather_credentials` (migration 0043): one row per server-wide credential and provider, or per person and provider (partial unique indexes); the secret only as the secret box's sealed value (AES-256-GCM, HKDF from `DATA_ENCRYPTION_KEY` — the box used for TOTP seeds and the Telegram token), associated data `weather-credential:server:<provider>` / `weather-credential:user:<userId>:<provider>`: a value copied to another owner or provider does not open (tested). CHECKs on scope/owner consistency, provider, sealed format and length, budget range. A value that no longer opens (key changed, restored on another server) is shown as "needs to be entered again" and never sent.
  - **Write-only:** responses carry status only (readable, budget, used today, last test, available to users); the secret is never returned, logged, put into an error, an audit or security event (`WEATHER_CREDENTIAL_CHANGED` records scope, provider, action SET/REPLACED/SETTINGS/REMOVED, budget, availability), a URL other than OpenWeather's own request URL (its only way — the URL is never logged), or the cache key. Tests search responses, the credentials table, the security events and the server log for the plaintext.
  - **Authorization:** personal routes (`/api/account/weather/credentials*`) act only on the signed-in person — no user id accepted, scope derived from the session, owner re-checked (ACTIVE) in the IMMEDIATE transaction; nobody else (Workspace admins, server admins) can read, use, replace or remove a personal credential. Server-wide routes (`/api/admin/weather/credentials*`) need an ACTIVE server admin, re-checked in the transaction. Removal always works for the owner, even while weather or the provider is switched off.
  - **Precedence and sharing (W3):** a person's own credential first; otherwise a server-wide one only when its admin set **available to users**. A personal credential that cannot be opened is reported ("needs to be entered again") — VMN does not silently spend the server's quota instead.
  - **Testing before storing:** saving a new or replaced secret makes one real request to a fixed place (0° N 0° E — nothing personal) first; a failing secret is not stored; the reason is a stable code (`invalid_credentials`, `quota_exhausted`, `unavailable`), never the provider's text (which may repeat the key).
  - **No surprise charges (W5):** per credential a daily budget (UTC day), default 500 (OpenWeather) / 250 (Meteomatics), **at most the provider's free allowance** (1 000 / 500) — VMN alone can never cause paid OpenWeather calls. The budget is consumed atomically (one UPDATE with the limit in its WHERE) **before** an outbound request, counting the provider's queries (Meteomatics 2 per forecast); cache hits are free; tests count. Budget reached → `budget_reached`, no request.
  - **Cache isolation:** cache key scope `server` or `user:<id>`: a forecast fetched with a person's own credential is served only to that person (tested with two people); server-credential results are shared like keyless ones. Cache keys and metadata never contain a credential.
  - **Endpoints fixed in code:** `https://api.openweathermap.org/data/3.0/onecall` (One Call 3.0 — one billed call for current + 8 days; 4.0 is recommended by OpenWeather for new integrations but splits current and daily into separately billed and paginated calls, and 3.0 "remains available"), `https://api.meteomatics.com` (HTTP Basic — nothing secret in the URL). Same bounded HTTP helper (HTTPS, no redirects, 8 s, 512 KiB).
  - **Backups:** full-server database backups contain only sealed values (useless without the separately stored key, like TOTP seeds); the Workspace backup (18) must exclude `user_weather_settings` and `weather_credentials` (already in 18.1's "never included" list). Key rotation: no tool yet; after a key change every weather credential must be entered again (documented).
  - **Negative tests:** `apps/server/src/http/weather-credentials.test.ts` (works without credentials; invalid key stores nothing; key absent from responses, DB, events, logs; another person cannot see, use, overwrite or remove; only server admins manage server credentials; availability gate; personal precedence; cache isolation between people; budget stops before the call and is capped at the free allowance; Meteomatics password never in a URL; a broken commercial provider does not affect MET Norway; a sealed value moved to another owner does not open; disallowed providers refused but own credential removable); `packages/weather/src/weather-keyed-adapters.test.ts` (fixed URLs, Basic auth, status mapping without provider text, missing values stay missing, Meteomatics `-999` = missing).
  - **Limits:** the OpenWeather and Meteomatics adapters are verified against the providers' documented formats only (no project account): their first real use should be checked by an admin with **Test connection**. Meteomatics' Basic parameter list is not published; VMN asks only for widely available parameters and leaves rain probability out.
- **19.4c (forecast comparison) — implemented 2026-10-08. Security surface: LOW** (a read-only use of the existing sources).
  - `POST /api/account/weather/compare` acts only for the signed-in person; sources are validated (known provider, known model, Open-Meteo only for models, no duplicates, at most 8); credential providers only through the same resolution as Today (own credential, else the server's when shared) and the same cache scope — a person never receives another person's credential-scoped result (tested). Per-account rate limit 20 / 15 min; 404 while weather is off.
  - **No unnoticed paid use:** paid sources are answered from the cache unless the request carries `fetchPaid` (sent only by an explicit button that states the number of paid requests); budgets are consumed before any request and count every query; refusals never bypass the budget. No polling.
  - Each source is fetched independently; a provider failure becomes a stable reason in that source's entry.


### Weather history: 14 days of temperature per place (unreleased, 2026-11-04)

**Security surface changed: LOW** — one new personal table; no route, request body, permission, provider connection, credential or cache entry was added. The existing forecast response gains a `history` array, answered only for the signed-in person.

- **Storage:** `weather_history` (migration 0068): primary key `(user_id, location_key, local_date)`, `min` and `max` of the current-temperature readings taken that local day, `samples`, `updated_at`. `location_key` is the place's coordinates rounded to 2 decimals (the precision `user_weather_settings` stores). Foreign key to `users` with `ON DELETE cascade`; CHECKs on the date length, `min <= max` and `samples >= 1`.
- **Written only on a fresh upstream fetch:** cache hits and stale copies record nothing, so reloads cannot inflate a day. A failed write is ignored: the forecast is still answered and that day's sample is missing.
- **Read only for the signed-in person:** `myForecast` reads the 14 local days ending today for the person's own user id and place. No user id comes from a request. Another person's history is never returned (tested).
- **Retention:** the window is 14 local days; recording drops days that left it. Account deletion cascades. No delete path exists today; disabling an account deletes only its sessions.
- **Backups:** private in the Workspace backup, like `user_weather_settings` (`workspace-backup-tables.ts`, tested). Full-server database backups hold the rows, as they hold every personal table; no sealed values are involved.
- **Negative tests:** `packages/application/src/weather/weather-service.test.ts` (fresh fetch records a day, repeated reads do not add to it, another person's history is never shown, a failed write still answers the forecast); `packages/database` backup-table classification test.

### Workspace backup and restore (section 18; checklist written 2026-10-08 before 18a)

**Security surface: HIGH** — a complete, portable copy of a Workspace's most sensitive data, and (18b) an import path writing many record types from an uploaded, hostile file.

Checklist (ticked as the stages implement it):
- [x] **Export permission:** Workspace ADMIN only (`workspace.backup`), re-checked when the job starts and on every download; GUEST, USER, EDITOR refused; another Workspace's id → not found.
- [x] **Explicit allowlist:** every table of the schema is classified as exported (with its row filter and transformed columns) or excluded with a reason; a test fails on any unclassified table. Never exported: password hashes, sessions, accounts, verification values, TOTP seeds, recovery codes, MFA challenges, account recoveries, invitations, Knots and their tokens, security events, rate limits, notification settings/providers/deliveries, Telegram links and pairings, Procedure pins, Today layouts, weather settings and credentials, instance and server weather settings, offline-sync bookkeeping, `AUTH_SECRET`, `DATA_ENCRYPTION_KEY`, any sealed value, other Workspaces.
- [x] **No server-specific identities:** user ids are replaced by package-local person references; members appear as display name, role and email only (B3); the Workspace's own id is replaced by `@workspace` everywhere (also inside audit metadata). Tested by searching the whole package for every user id and the Workspace id.
- [x] **Consistency:** records from one read transaction; files hard-linked (or copied) into a private staging folder inside that snapshot, so a permanent deletion during a long export cannot break it; every file re-hashed while it is written into the package.
- [x] **Integrity, not authenticity:** SHA-256 per entry and over the entry list — detects corruption and truncation, proves nothing about origin; every package is validated as hostile input on restore (18b).
- [x] **Temporary files:** `0700` directory / `0600` files in the data volume, never served statically; deleted 24 h after completion, on cancel, on failure and after an interrupted job (server restart).
- [x] **Download:** only through the signed-in route (session + ADMIN re-check), `Cache-Control: no-store`, `Content-Disposition: attachment`, no standalone link or token; audited (`WORKSPACE_BACKUP_EXPORTED`, `WORKSPACE_BACKUP_DOWNLOADED` — who, when, size, counts; never content).
- [x] **Resources:** streaming in both directions, ZIP64, bounded memory, free-space check before writing, one running export per Workspace, per-account rate limit.
*18a implemented 2026-10-08 — evidence: `apps/server/src/http/workspace-backup.test.ts`, `packages/database/src/workspace-backup-tables.test.ts`, e2e Backup step.*
- [x] **Restore permission (18b):** server admins only (`isActiveServerAdmin`), re-checked in the transaction that creates the job and again in the restore transaction; Workspace ADMINs, other users and anonymous requests refused (403/401), nothing stored. Upload, list, read, confirm and cancel all under `/api/admin/workspace-restores`.
- [x] **Upload:** the raw body streamed into `<data>/workspace-backups/<job id>/upload.vmnbackup` (`0700`/`0600`), never buffered; refused above the instance limit (`workspace_restore_max_bytes`, 20 GB by default, D4: 413) or when the volume keeps less than its margin (507); nothing kept after a refusal. 20 uploads per hour per account (persisted). Only this route has the server's 6-hour request ceiling; document uploads keep 15 minutes (now measured until their body has arrived), everything else 30 seconds; idle connections close after 60 s.
- [x] **Archive checks before extracting anything:** entry names from a fixed pattern (`manifest.json`, `data/<record type>.ndjson`, `files/{documents,images}/<sha256>`; no directories, `..`, absolute paths or backslashes — also yauzl's strict mode), regular files only (no links by mode), no duplicates, no encryption, stored/deflate only; entry count (500 000), entry size, total size and deflate ratio (200:1 above 1 MB) limited; the manifest's entry list must equal the archive's entries exactly, with equal sizes, and its hash over the list must match; format, format version and database level supported (known, from 0044 up to this server's — newer refused); disk space for extraction and stores checked first.
- [x] **Extraction:** each entry streamed to a fresh private folder with its size enforced and its SHA-256 compared; a file's name must be its content hash.
- [x] **Records:** strict UTF-8 NDJSON with a bounded line length; exactly the columns this server exports per table; only strings, finite numbers and null; JSON columns of the expected shape (tags, contact points, reminders, weekdays, audit metadata); then every database CHECK, foreign key and trigger. Derived search fields and Contact keys recalculated (D8). File facts (format, pages, size, encryption, active content) from inspecting the bytes, never from the package.
- [x] **Files:** every original and instruction image passes the 16.1/14.3 inspection again (signature, no web markup, header and container, PDF in the worker); instruction images must be JPEG; a renamed executable or HTML file is refused; every original of the package must be referenced and every reference present. Originals are written to the content-addressed stores (hash verified while written) before the transaction; nothing is ever deleted by a restore, so a file another Workspace uses is never touched — unreferenced files after a failure are removed by housekeeping.
- [x] **New ids, never a merge:** every record gets a new id; references must resolve to a record of the right table **in the package** (`broken_reference` otherwise); an id the package mentions but does not contain (an end deleted for good, a Step of a since-edited Procedure, ids in audit metadata) becomes a fresh id that points nowhere — never an id of this server. A column ending in `_id` that is not classified stops the restore (guards future columns).
- [x] **One transaction:** the Workspace, its historical identities, every record, the derived keys, the storage check and the job's completion (with `WORKSPACE_RESTORED`) commit together in one IMMEDIATE transaction, or nothing does; a failure, an interrupted job or a restart leaves no Workspace. Validation performs the same restore and rolls it back, so the preview shows exactly what a confirmation creates.
- [x] **Confirmation exactly once:** READY/`validated` → QUEUED/`restore` in one conditional update; a repeated or concurrent confirmation is refused (409); the job's completion requires the confirmed, still-running job; a completed restore cannot be cancelled or turned into a failure afterwards.
- [x] **Historical identities (D1):** one `users` row per person of the package with status `IMPORTED`, `<new id>@imported.invalid`, never verified, never server admin — enforced by the CHECK `users_imported_identity` and triggers (migration 0045): no membership, session, sign-in account, TOTP, recovery codes, account recovery, Telegram link/pairing, weather credential, reminder or notification summary can reference one; an identity never becomes an account and no account becomes one. In the application: invitations to the reserved domain refused, recovery and admin status changes answer "unknown account", the admin account list omits them, adding a member requires an account that can authenticate, reminder planning skips them. Never matched to accounts by id or email — also on the original server.
- [x] **Nothing sends:** no memberships but the restoring admin's (ADMIN); previous members only listed for re-inviting by hand; every active Schedule PAUSED, every assignment cleared, no reminder planned — also after resuming (the creator is a historical identity).
- [x] **Relaxed history triggers, narrowly:** `workspace_restore_marks` lets the four insert triggers on link ends, a Run's source Document, removal notes and maintenance contacts accept the restored history (ends deleted for good, records in Trash) — only for a Workspace without members (trigger), only inside the restore's own transaction (inserted and deleted there; tested empty after success and failure); the restore checks exactly those references itself.
- [x] **Audit:** `WORKSPACE_RESTORE_UPLOADED` (who, size) and `WORKSPACE_RESTORED` (who, new Workspace, counts) — never names, addresses or content. The preview (with previous members' names and addresses) is visible to server admins only and is cleared when the job expires (24 h).
*18b implemented 2026-10-08 — evidence below.*

### Security check: Workspace restore (18b, 2026-10-08)
**Threat surface:** an uploaded file of unlimited origin written into many tables of a new Workspace — archive attacks (traversal, links, bombs, duplicates, hidden entries), forged records (references into other Workspaces or other record types, extra columns, values that break later reads), forged files (an executable or a web page named as an original, a file that is not what its row claims), identity attacks (a package naming real accounts by email or id to gain their history, memberships or sign-in; a historical identity activated later through invitation, registration, recovery or the admin screen), notifications to people who never agreed (reminders, assignments), partial or duplicated Workspaces (crash, restart, repeated or concurrent confirmation), deleting files another Workspace uses, exhausting disk, memory or time, and a server that stops when the jobs table cannot be read.
**Controls:** as listed in the checklist above.
**Negative tests:** `packages/import-export/src/workspace-backup-read.test.ts` (not a zip, truncated, wrong format, newer format version, newer level, extra manifest field, missing manifest; traversal, absolute, backslash, directory, unknown and upper-case names; a link by mode; duplicate entry; unlisted and missing entries; unknown record type; changed content, wrong size, wrong list hash, file not named by its content; 30 MB of zeros (ratio); entry, total, entry-size and manifest limits; refusal before extraction; cancellation), `apps/server/src/http/workspace-restore.test.ts` (15: server admins only; preview without side effects; round trip with new ids everywhere and no source id in the restored records, foreign keys, tools on and off, Trash, a link to an end deleted for good, a removal note, a Run keeping a version of a Document deleted for good, a maintenance record with a Contact in Trash, a correction, Contact keys, paused Schedules, cleared assignments, no reminders also after resume, byte-identical originals, equal storage accounting, audit without content, job files removed; historical identities cannot sign in, be activated, disabled, recovered, invited or added, and are not listed; restore twice → two independent Workspaces; concurrent confirmations → one; tools all off; not a package, a flipped byte, newer and pre-backup levels, extra column, dangling reference, unknown person, an id used twice, a live link to nothing, a bad reminder unit, missing records, an HTML file as an original, a missing and an unused file, storage limit, the upload limit; a database failure mid-restore leaves nothing and the source's files intact; an interrupted job after a restart, and a validated one still confirmable; the runner never takes the server down; 5 000 records), `packages/database/src/migration-0045.test.ts` (populated upgrade unchanged with indexes, foreign keys and integrity; the identity rules in the database; marks refused for a Workspace with members and relaxing only the marked one; a failing upgrade rolls back completely with foreign keys still enforced), plus the existing route-security sweep (new routes: 401 without session).
**Logging review:** the runner logs an error's type and code only (`workspace backup job failed`); job error codes are fixed words (never paths, names or content); package content never reaches a log or an audit entry.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/workspace-restore-routes.ts`); decisions in `packages/application/src/workspace-backup/use-cases.ts`; job state and admin re-checks in `packages/database/src/workspace-backup-repository.ts`; the restore in `packages/database/src/workspace-restore.ts`; archive checks in `packages/import-export/src/workspace-backup-read.ts`; files in `apps/server/src/workspace-backup/workspace-backup-store.ts`.
**Open risks:** (1) The package is unencrypted and unauthenticated (D10, B4): anyone who can change a package can change history before it is restored — the restore keeps it consistent, not true. (2) The preview shows previous members' email addresses to every server admin for 24 h. (3) A restore holds the database's write lock for its transaction (seconds for large Workspaces; 5 000 rows well under a second in tests); other writes wait. (4) Restoring needs about three times the package's size on the volume for a short time (upload, extraction, stored originals). (5) Historical identities accumulate (one per person per restore) and are never shown or managed yet. (6) The restore upload limit is adjustable only in the database until the 18c administration screen. (7) No UI yet (18c): restores are made through the API by server admins.
**Reviewed:** 2026-10-08 (implementation review by the agent; no independent review yet)

### Security check: restore administration and integration review (18c, 2026-10-08)
**Threat surface added:** a browser screen that uploads multi-GB files and shows previous members' addresses; a server setting that bounds uploads; a read-only list of historical identities; a new server-local table (`historical_identity_origins`).
**Controls (owner decisions D12–D14):**
- [x] **Server admins only, everywhere:** upload, list, read (incl. the preview with addresses), confirm, cancel, the restore limit and the historical-identity list are checked in the use case (and job creation and settings again in their transactions); Workspace ADMINs, other users get 403, anonymous requests 401 — tested per route; the route-security sweep covers the new route.
- [x] **Restore limit (D4):** 100 MB–1 TB, validated by the domain, the route schema and two triggers (insert/update, migration 0046); audited (`INSTANCE_SETTINGS_CHANGED` with the new value). Enforced on the declared size before storing and by counting while streaming.
- [x] **D13:** only the restore upload has the 6-hour ceiling; document uploads keep 15 minutes until their body has arrived; every other route 30 seconds; a connection idle for 60 seconds is closed (also mid-upload) and the job's lease then lapses → `interrupted`, files removed.
- [x] **D14:** 20 uploads per hour per account (persisted); at most 3 restores holding files at once, server-wide (checked in the creating transaction); free space for three times the declared size plus the margin before storing.
- [x] **Temporary files and previews:** removed/cleared on failure, discard, interruption, expiry (24 h) and success — each tested. Preview addresses never reach logs (job errors are codes; the recovery test captures the server log during a restore and finds no address or name).
- [x] **D12 marks:** not reachable through any API; refused for a Workspace with members (so also for a restored Workspace afterwards); none remains after success or failure; live validation intact in a restored Workspace (a link to its trashed Document is refused) — tested.
- [x] **Historical identities shown, never usable:** list without addresses; no action offered; the 18b backend refusals unchanged; origins only for IMPORTED users and immutable (triggers).
- [x] **Warnings in the UI:** backup files are neither encrypted nor signed; restore only trusted files; a restore never overwrites; previous members are not invited.
**Integration review (18a–18c):** no secret in packages (18a test: password hashes, sessions, tokens, sealed credentials, Telegram chats, weather places, other Workspaces), previews (no ids of requesters, addresses only of previous members, server admins only), logs (restore logged by error type/code only) or API responses (job view without requester id; historical identities without addresses). Exports are now deterministic (row order). Found and fixed: none new in 18c beyond 18b's runner fix. **Found in the review and fixed before the release (owner decision, ledger 18.5):** an *older* image on a database migrated by a *newer* one was not detected — now refused at start-up (no services, `503 database_newer`), by `migrate` and by server-backup `verify`/`restore`, without changing the database.
**Negative tests:** `apps/server/src/http/workspace-restore.test.ts` (19: + restore limit bounds by role, value, trigger and audit; stubbed limit refuses by declared size and while streaming; three open restores, a fourth refused, discarded and expired ones release files and previews; historical-identity list roles, no address, origins only for IMPORTED and immutable; no mark left, live validation intact after a restore), `apps/server/src/http/workspace-recovery.test.ts` (export → upload → check → preview → confirm → compare → bytes → paused/unassigned → no email, delivery or invitation → no address in logs → source unchanged → re-export equal after documented normalisation), e2e restore flow (upload, focus on results, preview, axe at 1280/390/320 px in Light and Dark, keyboard dialog incl. Escape and focus return, success link, historical identities, limit setting).
**Open risks:** (1) Packages are neither encrypted nor signed (B4/D10). (2) Previous members' addresses are visible to all server admins for up to 24 h. (3) — resolved by 18.5. (4) Historical identities accumulate; cleanup is documented but not implemented. (5) Real-phone and screen-reader checks of the restore screen are pending (automated axe and keyboard checks only).
**Reviewed:** 2026-10-08 (implementation and integration review by the agent; no independent review yet)

### Release stabilization and faster validation (2026-10-04)

The pinned Node/Bookworm runtime contained `libpcre2-8-0` 10.42-1+deb12u1; both native CI image scans refused CVE-2026-103111. The runtime layer now upgrades only that package via signed Debian repositories and requires at least 10.42-1+deb12u2. No scanner exception, severity reduction or dependency-ignore entry was introduced. The original digest stays pinned and final artifacts remain scanned, signed and SBOM-attested by the release workflow. [Debian’s tracker](https://security-tracker.debian.org/tracker/CVE-2026-103111) describes the PCRE2 flaw; the package candidate/fix was verified directly from Bookworm’s signed repository, beyond the older tracker snapshot.

CI quality and browser checks run independently alongside native images. The final `check` uses `always()` and explicit success comparisons for all three job results, so failures, cancellations and skips fail closed. Release still requires the complete CI workflow and scans/smoke-tests both publishing images; validation is not bypassed or reused from another commit. Since 2026-11-11 the release workflow first waits for the CI push run on main for the same commit (`head_sha`, `event=push`, `ci.yml`) and reuses only a successful one; a failed, cancelled or missing run makes it run the full reusable CI itself before any image is built.

The fixture optimisation reuses closed empty-schema bytes, never mutable connections or populated data. Each test database has a separate private directory/file, WAL and foreign keys. Regression checks prove schema/data isolation, restrictive modes and FK enforcement; real migration tests bypass the template. Authentication hash parameters, security tests, accessibility checks and production DB settings are unchanged.

A populated 35-migration beta.2 fixture, with a completed historical Run, Document original/previews, flags and audit events, was backed up and verified, upgraded through 0035/0036, then restored to a separate path and upgraded again. Assertions compare all historical/content/file rows and original bytes, flags, integrity and foreign keys. This is fictional-data upgrade evidence, not a claim that the owner’s live Unraid database was upgraded. Security impact: reduces a runtime dependency vulnerability and preserves fail-closed validation; no new endpoint, credential or permission boundary.

**Release verification:** PR CI 37214175964, main CI 37214457266 and tag-release run 37214476732 succeeded for the tested source. Native amd64/arm64 validation and publishing images passed smoke tests and fixable HIGH/CRITICAL scans. Published beta.3 index `sha256:f278032b4a8ef071eeca07f9de9f278b9d0d8339c5fd997f2eccb83fd7264e77` was inspected for both architectures; workflow signing and CycloneDX attestation steps succeeded. This records workflow evidence, not a separate local cosign verification or live Unraid deployment. The existing moderate development-only esbuild finding and physical-device/real-production-data validation limits remain.

### Security check: Equipment and phone-compatible Contacts exports (16.8, 2026-10-04)

**Security surface changed: MEDIUM.** New Equipment routes, metadata, links and capabilities; no credential, file store, outbound connection or reminder worker was added. `equipment.view` is available to GUEST/USER/EDITOR/ADMIN (serial numbers included, P3); manage to USER and above; permanent deletion to ADMIN only. Membership → tool → capability checks apply on every use case. Actor ACTIVE status, current Membership/capability and Equipment switch are rechecked in IMMEDIATE writes, with mutation and audit committed together. Disabled routes answer 404 for every role; switching off preserves data.

- [x] Every Equipment route requires authentication; negative all-role disabled-tool and guest mutation sweeps, non-member and foreign Workspace reads/writes/links, Origin protection and registered route-table sweeps apply. Strict body/query schemas and domain bounds refuse control/bidi text, invalid dates, extra fields and malformed cursors. Queries use bound parameters, literal LIKE terms and Workspace/live-record scope before keyset pagination. Serial numbers and notes are never in derived search or generated reminder text, and serials/notes never enter audit metadata or request logs.
- [x] Links require both enabled tools and readable records in the same Workspace, checked again on writes and by the typed database trigger. They grant no access. Disabled targets are omitted; guests receive no trashed Document title/actor; deleted Contacts are never named. Equipment audits record linked Contact ids, never Contact names. Source-owned removal prevents unlinking another tool’s unrelated Link. Both-direction Maintenance references are deduplicated by the application.
- [x] Stale Equipment updates return 409. Identity columns are immutable; permanent deletion is refused while live or before its Links are marked gone. Trash has no expiry. Purge is atomic, ADMIN-only and explicitly confirmed in the UI; linked Documents/files, Contacts, MaintenanceRecords and Schedules survive.
- [x] Warranty/servicing proposals go through explicit existing Schedule review. Equipment metadata mutations and disable/purge never change Schedules or Occurrences. Schedule editing uses its current revision; serial numbers are not supplied as reminder metadata. Reminders keep their independent source-tool gates.
- [x] Contact phone export uses the existing `contact.export` permission, audited download, rate/size limits and fixed MIME/attachment headers. Standard TYPE tokens come only from a closed mapping; text escaping, UTF-8-aware folding and custom-label behavior preserve injection protections. No automatic phone/cloud synchronisation or outbound data flow was added.

**Evidence:** Equipment domain and HTTP tests (all roles, isolation, staleness, transactional rollback, live/Trash lifecycle, both source tools, Contact privacy, actual PDF manuals/receipts, no file copying, ordinary Schedules, raw database integrity refusals and transactional tool/role rechecks); exact capability matrix and route-security sweeps; vCard TYPE-label regression alongside existing escape/folding/import tests; browser acceptance, Light/Dark phone-width layout and axe checks passed (Playwright: 3 passed, 1 intentionally skipped). Full Vitest regression: 146 files / 1154 tests passed; typecheck, lint and schema-drift checks passed. Equipment and Maintenance unlink writes also recheck the other endpoint’s switch transactionally. **Limits:** physical iPhone/Android import and a real screen reader remain manual validation; automated browser phone widths do not establish device compatibility. Existing Documents ZIP relationship omissions for Contacts/Maintenance now also include Equipment (no unauthorized relationship is added).

**Beta.4 release evidence:** PR CI `37218359808`, main CI `37218652596` and tagged release `37218676293` succeeded on the reviewed source `1012613282557a26c556abd038d8f40ea1346983`. Native amd64/arm64 validation and publishing images passed smoke tests and fixable HIGH/CRITICAL scans; workflow signing and CycloneDX attestation succeeded. The published index `sha256:ef993baa822e904f884325bf7c88c139807ee9b4acd42351b12cd5402ff265b9` was inspected for both architectures. This is workflow/image evidence, not separate local cosign verification or a live Unraid deployment.

### Single-Contact device export correction (2026-10-04)

The existing export endpoint accepts an optional canonical Contact UUID. Selection is applied inside the same IMMEDIATE transaction that rechecks active membership, `contact.export` and the Contacts flag and records `CONTACTS_EXPORTED`. Missing, foreign or trashed ids return 404 without an export event or any other Contact. Guest export remains forbidden. Audit holds the selected id/count, never name, email or phone. Existing rate limit, strict query schema, safe attachment filename, MIME/nosniff and vCard escaping/folding remain. No new endpoint, role, credential, outbound connection or phone/cloud sync. The detail-page action hands a .vcf copy to the user’s device; the phone completes import. Security surface changed: small extension of the existing export selector, reviewed with permission/isolation/Trash/disabled-tool and audit-privacy negatives. Physical iPhone/Android import remains a manual check.

**Beta.5 correction evidence:** 146 files / 1155 tests passed; browser single-contact .vcf download at 390 px and axe passed (3 passed / 1 intentional skip); typecheck/lint/build passed. PR CI `37222869968`, main CI `37223130002` and release `37223135640` succeeded on `240a1c99727005430719df1b807c4decd8d01fe1`. Both native image architectures passed smoke tests and fixable HIGH/CRITICAL scans; workflow signing and CycloneDX attestation succeeded. Published index `sha256:73000e6951673c4fcaa03c9d5df9b98e4d5ec677550fb53bb8bffa4505b931fa` inspected for amd64/arm64. No separate local cosign verification, physical-phone import or live deployment was performed.

**Owner device validation (2026-10-04):** the owner found **Add to device contacts**, tested on a physical iPhone and confirmed successful Contact import. This is manual compatibility evidence for the tested single-Contact flow, not a new security review or evidence for bulk import, Android or all iOS/browser versions. Exact device/software versions and import path were not supplied. Security surface unchanged; existing export permission, isolation and audit checks remain applicable.

### Security check: text recognition (Step 16.9, tasks 1–6, 2026-10-06)
**Threat surface:** two new parsers on hostile input — Tesseract/Leptonica (OCR) and MuPDF's text extraction — fed by every uploaded PDF, JPEG and PNG, automatically (P5); a background job queue that could run one file twice, never end, or starve the server (pages, pixels, time, memory, a backlog of existing files after the upgrade); derived text — the most sensitive content so far, as searchable plain text — reaching another Workspace or a guest through search hits, snippets or counts, or surviving Trash and permanent deletion; an OCR library that downloads language data or code at runtime; the language data itself as a supply-chain input; recognised text rendered as markup or treated as instructions; a Workspace admin's switch bypassed by a member, an outsider or a switched-off tool.
**Controls added:** **Own server only, no network:** `tesseract.js-core` 7.0.0 is driven directly (the `tesseract.js` wrapper — install script, `node-fetch`, CDN language data — is not used); the worker receives the `.wasm` bytes and the three traineddata files as bytes from the image, `globalThis.fetch` is replaced by a rejecting stub, its console is silent; the smoke test runs OCR in a read-only, capability-dropped container with `--network none`. Language data (`tessdata_best`, Apache-2.0) is fetched **at build time only**, pinned to commit `e12c65a…` and verified by SHA-256 (`packages/media/scripts/fetch-tessdata.ts`); the build ignores any local copy (`.dockerignore`). **Isolation:** OCR runs in its own worker thread (WebAssembly, bounded memory) with a 120 s per-page timeout and the existing memory watchdog; it only ever reads a grayscale PNG that sharp or MuPDF produced on the server (≤ 3000 px, ≤ 50 MP input), never an upload. Embedded text comes from the existing MuPDF worker thread. **Queue:** `document_file_texts` is the job table — `IMMEDIATE` claim with lease (10 min, extended per page), bounded attempts (3; a worker that keeps dying ends FAILED), a stale claim's writes refused (`attempts` as claim token); one file at a time; ≤ 500 pages read, ≤ 50 by OCR, ≤ 200 000 characters stored per file; existing files queued behind new uploads (priority). Claims, lease extensions and results require Documents **and** recognition switched on in the file's Workspace, re-checked in each transaction; a switch-off stops work at the next page and gives the job back uncounted. Identical content is reused only **within** the same Workspace. **Authorization:** search over recognised text is part of the existing Workspace-scoped, Trash-excluding listing query (`document.view`); a snippet is computed only for Documents already in that result page; the file JSON carries the state only, never the text. Retry: `document.manage` (re-checked in the transaction, tool required); the switch and its counts: `workspace.settings.manage`, Documents on (404 otherwise, every role). **Untrusted data:** text is NFC-normalised with controls, bidi overrides and invisible characters replaced, stored and returned as plain strings; React renders it as text (no `innerHTML` anywhere in the web app). **Deletion and storage:** text rows go with permanent deletion (unless a Run retains the version), with housekeeping of unreferenced files, with P4 removal and with expired uploads in backups; bytes are counted in the combined storage; storage full → FAILED `storage_full`, never over the limit. **Audit:** `TEXT_RECOGNITION_ENABLED` / `_DISABLED` (who, when); recognised text is never in audit metadata or logs (errors are logged by type and stable code only).
**Suggestions (task 5):** `GET …/documents/{id}/suggestions` and `POST …/suggestions/dismiss` need `document.manage` with Documents on (guests 403, outsiders 404, Trash 404); the field is from a fixed list, the value ≤ 300 characters, strict body; the listing is read-only. Excerpts are the printed line as plain text, rendered by React as text.
**Negative tests:** `packages/database/src/document-text-use-cases.test.ts` (another Workspace: no hit, no snippet, total 0, its member refused on this Workspace; Trash hides text at once; purge deletes the text row; storage counts text; failed → FAILED after the last attempt with Retry, Document fully usable; Retry refused for a guest, for another Workspace and for text that did not fail; missing language data waits without using attempts; two claims never get one file; a dead worker's file is reclaimed after its lease as a new attempt and the stale worker's `complete`/`extend` are refused; a worker that keeps dying ends FAILED; switch: USER, GUEST and an outsider refused, audited, Documents off → `ToolNotEnabledError`; switched off: nothing new read, existing text still found, a running job's `extend`/`complete` refused and released without using an attempt), `apps/server/src/http/text-recognition.test.ts` (real OCR: a photographed Italian bill found by a printed word with a snippet; file JSON never contains the text; outsider 404 by id and empty result in their own Workspace; Retry 403 guest / 409 not failed / 404 other Workspace; switch 403 USER and GUEST, 404 outsider, 400 bad body, 403 without Origin; every text route 404 for ADMIN, USER and GUEST while Documents is off), `apps/server/src/http/route-security.test.ts` (new routes: 401 without session, 404 for an outsider), `packages/media/src/text-extractor.test.ts` (real OCR of Italian, German and English photos; embedded German PDF text incl. umlauts and ß without OCR; scanned PDF has no embedded text and is read by OCR; a broken image refused with a stable code; missing language data → `unavailable`), `packages/domain/src/document-text.test.ts` (control, bidi and invisible characters removed; form feed never from a page; snippet page and position mapping across folding), `release-upgrade.test.ts` (a beta.2 file is queued with priority 1 after migration 0038; recognition on), `deploy/smoke-test.sh` (only the `simd-lstm` variant ships; notices list `tesseract.js-core` and `tessdata_best`; OCR with `--network none`).
**Dependency review (2026-10-06):** `tesseract.js-core` 7.0.0 — Apache-2.0 (Leptonica BSD-2-Clause inside the WebAssembly), no dependencies, no install script, **no npm provenance attestation** (accepted and pinned exactly, integrity in the lockfile; as for `libheif-js` once in HT1); only `tesseract-core-simd-lstm.{js,wasm}` remain in the image. `tessdata_best` eng/deu/ita (Apache-2.0) pinned by commit and SHA-256, listed in `third-party-notices-server.txt`. `pnpm audit --audit-level high` still clean.
**Secrets/data involved:** the full text of household documents (bills, contracts, insurance, IDs scanned by users) as searchable plain text; snippets around search words. No credentials.
**Logging review:** recognition failures log the error's type and stable code only (`text recognition failed`); search words stay in the redacted query string; the text never reaches a log or an audit entry.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/document-file-routes.ts`, `text-recognition-routes.ts`, `document-routes.ts`); decisions in `packages/application/src/documents/text-recognition.ts` and `documents.ts`; Workspace scoping, tool and switch re-checks, leases in `packages/database/src/document-text-repository.ts` and `document-repository.ts`.
**Open risks:** (1) **Recognition is on by default and also processes existing files after the upgrade** (P5, owner's decision): every Workspace with Documents gets searchable text of all its files unless an admin switches it off; switching off keeps text already read (there is no "remove recognised text" action yet). (2) Text that a member can search is text a guest can search too — the same rule as the Documents themselves (H4). (3) OCR consumes CPU for seconds per page; on a slow host a large backlog takes hours (one file at a time by design); re-measure memory and duration on the Unraid host with `deploy/memory-check.sh`, which now waits for recognition of everything uploaded. (4) `LIKE` over recognised text is linear in the Workspace's text (up to 200 000 characters per file); not yet re-measured at the 50 000-Document limit (HT7 note) — a trigram index remains the candidate. (5) A crafted image could make OCR slow up to the 120 s per page limit, three attempts per file. (6) Rule-based suggestions (task 5, same day) can be wrong — they are shown with their source line and applied only by a person; a wrong due date reaches a Reminder only if the person confirms it in the schedule dialog. Dismissals record who dismissed (not audited).
**Reviewed:** 2026-10-06 (implementation review by the agent; no independent review yet)

### Security check: text corrections (Step 16.13, 2026-10-07)
**Threat surface:** a new read path for the full recognised text of a file (until now only snippets of search hits were sent) and a new write path for derived Document content — a member reading the text of another Workspace's or a trashed Document's file, a guest changing it, a stale or concurrent edit silently overwriting another person's correction, hostile text (markup, bidi overrides, control characters, page separators) stored and rendered, a correction used to fill the storage beyond its limit, the text leaking into audit history or logs, a re-reading or a same-content copy replacing or spreading a correction.
**Controls added:** reading needs `document.view` with Documents on (guests read — they can already find these words by search, owner's decision); correcting and restoring need `document.manage`, re-checked with the tool inside the IMMEDIATE transaction. Only a file that is a page of a **live** Document of the asking Workspace is reachable (Trash, another Workspace, an unknown id and a version kept only by a Run are all "not found"). The text is a strict JSON string ≤ 200 000 UTF-16 units (body ≤ 2 MiB, 120 corrections per 15 min per user), cleaned like recognised text (NFC; controls, bidi overrides, invisible characters and form feeds replaced) and returned as plain strings rendered by React as text. Each save names the revision it was based on; an older one is refused (409). Correction bytes are counted in the Workspace storage beside recognised text; growth that does not fit is refused. Retry, `complete` and the same-content copy write only the machine columns. Audit events `DOCUMENT_TEXT_CORRECTED` / `_RESTORED` carry who, when, the Document and `{ fileId, file }` — never text; state change and event commit together. The file JSON still carries the state only.
**Negative tests:** `packages/database/src/document-text-use-cases.test.ts` ("view and correct recognised text (16.13)": guest refused for correct and restore, outsider not found by id in either Workspace, Trash and Documents off refuse view and correct, stale correct/restore refused, cleaning of bidi/control/form feed, storage full refuses growth, audit has no text, audit failure leaves no correction, a correction survives Retry and is not copied to the same content), `apps/server/src/http/text-recognition.test.ts` (403 guest, 404 outsider, 400 for extra fields, negative revision and 200 001 characters, 403 without Origin, 409 stale, every text route 404 for ADMIN/USER/GUEST while Documents is off, file JSON never holds the text), `apps/server/src/http/route-security.test.ts` (new routes: 401 without session, 404 for non-members, malformed ids), `migration-0039.test.ts` (rows kept, identity trigger restored, a correction without who/when refused by CHECK).
**Secrets/data involved:** the full text of household documents (as for 16.9), now also typed in by people — e.g. the content of handwritten notes.
**Logging review:** no new log lines; the text travels in request and response bodies only, which are not logged.
**Authorization review:** HTTP authenticates and parses (`apps/server/src/http/document-file-routes.ts`); decisions in `packages/application/src/documents/text-recognition.ts` (`documentFileText`, `correctDocumentText`, `restoreDocumentText`); Workspace, live-page and revision checks, storage and audit in `packages/database/src/document-text-repository.ts`.
**Open risks:** (1) Guests read the whole text of every file they can see — the same information search already gives them, but now in one place. (2) Only the last correction is kept; an earlier correction is gone once replaced (who/when remain in the audit history). (3) A Workspace's members can fill the text of any of its files with up to 200 000 characters each, bounded by the storage limit and the rate limit. (4) Recognised text still reaches the browser only on request, but once opened it sits in that device's memory and clipboard (Copy text).
**Reviewed:** 2026-10-07 (implementation review by the agent; no independent review yet)

### Security check: offline Grocery Lists (Step 17.5, 2026-10-07)
**Threat surface:** every List of a Workspace (with who added and bought what) at rest on phones and shared computers; a new replay route that applies changes made hours or days earlier — after a role, membership or tool change; replays sent twice (lost answers, reloads, app updates) or under another account's session; client-chosen ids for new Lists and items colliding with — or probing — another Workspace's records; device clocks used to decide "the later change wins" (a phone set to the future, or far behind); stale offline changes silently overwriting someone else's newer change; cached capabilities used as authority; an app update losing changes that wait.
**Controls added:** the replay is an ordinary authenticated, same-origin request authorized exactly like the same change online today — membership, `list.edit`, Lists switched on, re-checked inside the IMMEDIATE transaction — and the account that made the change must be the signed-in one (409 `offline_account_mismatch` before any write; the client also checks the session's account before sending, 13.1). Idempotency: `list_client_changes` keyed by (account, change id) returns the first answer and applies nothing again; a change id reused for another List or Workspace is refused. Client-chosen ids must be lower-case UUIDv4 and must not belong to **any** existing List or item (any Workspace) — refused with the same 409 as other conflicts, and a foreign List is answered "not found". Device time decides only the order of competing changes: never later than the server's time, never more than 30 days back; it is stored as the `*_changed_at` of the part it set, the audit time stays the server's. Merge rules are fixed on the server (later per part, removal and List deletion win); every change that did not apply is reported with whose change won — never silently. Refused replays (access or tool gone) are kept on the device, marked, never sent again and never applied, until discarded. Device storage: per account and Workspace, deleted on sign-out with everything else (13.1 cleanup covers the new stores), dropped for a Workspace when Lists are off or access is gone (noticed online); the IndexedDB upgrade only adds stores. Snapshot route: `list.view`, Lists on, never another Workspace; the service worker still never caches `/api`.
**Negative tests:** `packages/database/src/list-offline-use-cases.test.ts` (guest, outsider, removed member, tool off and another account refused with nothing written; duplicate replay changes nothing; ids of another Workspace's List/item refused, its List not found and unchanged; change id reused for another List refused; device time capped both ways; audit atomic), `apps/server/src/http/list.test.ts` (403/404/409 mismatch/400 strict bodies and ids/403 without Origin/`tool_not_enabled`), `route-security.test.ts` (401 without session, 404 for non-members, disabled-tool sweep), `apps/web/src/offline/list-queue.test.ts`, e2e (supermarket test, refused replay after Lists were switched off, device database gone after sign-out).
**Secrets/data involved:** List names, items, quantities and display names of who added and bought them (Workspace-confidential, low sensitivity), on the device; no credentials.
**Logging review:** no new log output; replay bodies are not logged.
**Authorization review:** HTTP parses and authenticates (`apps/server/src/http/list-routes.ts`); `replayListChange` / `listSnapshot` in `packages/application/src/lists/use-cases.ts` authorize; `replay` / `applyChange` in `packages/database/src/list-repository.ts` re-check the guard, scope by Workspace and apply the rules.
**Hardening (2026-10-08):** the update check reads only the public app page (no session data, `no-store`) and never reloads by itself while changes wait; read and replay time limits treat a hanging request as offline (a timed-out replay is repeated with the same change id — the server answers it once); online List changes have no time limit, so a possibly applied change is never kept again as an offline copy; one tab sends at a time (Web Locks), the server's idempotency remains the guarantee; `navigator.storage.persist()` is a request, not a promise — eviction stays possible.
**Open risks:** (1) A device that is never signed out keeps the Lists of every Workspace opened on it readable to whoever uses that browser profile (as for saved Runs, 8.5). (2) A member can claim a device time up to the server's time and up to 30 days back — enough to win or lose a "later wins" comparison within that window; the result is always reported to the losing side's device, and List-level changes stay audited with server time. (3) Item edits, checks and removals are still not audit events (15.3); offline ones neither. (4) Browsers may evict IndexedDB (notably iOS Safari after weeks without use): unsent changes would be lost — not yet checked on physical devices. (5) A client-chosen id that is refused tells the sender that the UUID exists somewhere; UUIDv4 ids are not guessable, so this reveals nothing usable.

### Security check: offline support for every app (49, 2026-11-21)

**Published in 0.17.2 (owner release 79, 2026-11-22).**
**Threat surface:** Workspace data of every tool (Notes, Reminders, Calendar, Recipes, Contacts, Document and Maintenance lists, Equipment, Places, the Daily Planet, member names) at rest in IndexedDB and pictures in Cache Storage on phones and shared computers; a saved copy masking a refusal (removed member or tool switched off still "seeing" data); one account's copies or pictures shown to another account on the same browser; a cache of secrets (admin, credentials, links with tokens); queued Note and Reminder changes replayed later — after a role, membership or tool change, twice, or under another account's session; a client-chosen id for new Notes colliding with or probing another Workspace's or person's entry; offline edits silently overwriting someone's newer Note; the service worker serving private data to the wrong user.
**Controls added:** reads are kept only for an allow-list of addresses and only for the signed-in account (key = account + address; the owner is set by the account-keyed provider and cleared on unmount); a copy is used only when **no answer** came (network error, or no answer within 6 s), never instead of an answer — 401/403/404/`tool_not_enabled` stay refusals; never kept: session, Workspace context, administration, MFA, MCP, notification and weather settings (credentials), backups, Knots, calendar-feed links, AI-assistant/text-recognition settings, storage, tool switches, exports, usage counters, Notes drafts, searches and the personal Journal (unchanged rule: private entries are not cached offline). Bounded: ≤ 800 copies per account, ≤ 2 MB each. Pictures: only `<img>` requests to same-origin `/api`, always asked from the server first (the server decides access while online), the copy used only offline, never personal-Journal pictures, ≤ 400 × 5 MB; the picture cache is not keyed by account, so it is deleted on sign-out and whenever a different account signs in (`media-owner` marker checked before any other use of device storage). Sign-out empties and deletes the database including the new `reads` and `outbox` stores (13.1 cleanup unchanged); the database upgrade only adds stores. Queued changes are ordinary authenticated same-origin requests authorized as online today (session, Origin/CSRF, `journal.manage` or `run.execute`, tool on, in-transaction re-checks), sent only after the session check confirms the account that made them; refused ones are kept marked, never applied, discardable. Notes: new ones are created at most once per client UUID (`createJournalEntryOnce`: write authorization first, same content → the existing entry, different content → 409; an id taken in any scope → 409 inside the write transaction, never a constraint error); edits carry the revision they were made from (compare-and-set unchanged), a conflict saves the device's text as a new Note instead of overwriting. Reminder Done applies only to an OPEN Occurrence (unchanged repository rule). Precache: the service worker keeps only public build files named by `precache.json` (same for every user), never source maps; CSP unchanged.
**Negative tests:** `apps/web/src/offline/reads.test.ts` (never-kept addresses incl. admin/credentials/Knots/feeds/personal Journal, refusals never replaced by copies, copies per account), `apps/web/src/offline/outbox.test.ts` (refused vs retried vs conflict), `apps/server/src/http/journal.test.ts` (guest create refused also when retrying an existing id; chosen id needs revision 0 and a UUID; another Workspace's and another person's id → 409 and the entry stays unreadable; same id with other content never overwrites), e2e offline Notes/Reminders sent once.
**Authorization review:** no server authorization changed; one new optional field (`id`) on the shared and personal Journal create routes, authorized like a create.
**Open risks:** (1) As for Lists and Runs: a browser that is never signed out keeps the saved copies of every visited page and picture readable to whoever uses that browser profile. (2) A copy can show data a person lost access to since their last online visit, until the device is online again (then the refusal wins; a `workspace_not_found` answer deletes every saved copy of that Workspace, a tool switched off only stops its copies from being used online). (3) A refused client-chosen Note id tells the sender that the UUID exists somewhere (UUIDv4: not usable). (4) Browser storage eviction (iOS after weeks unused) can drop unsent changes — not yet checked on a physical iPhone.
**Reviewed:** 2026-10-07 (implementation review by the agent; no independent review yet)

### Dependency patch: vite 8.3.5 (2026-10-23)
The CI audit gate found GHSA-587h-7wmj-h5pm (high, `launch-editor` in `vite` 8.3.0–8.3.2: an existence check can be bypassed on Windows; dev server only, never part of the production image). Fixed by updating `vite` to 8.3.5 (published more than 24 hours earlier, per `minimumReleaseAge`); every copy in the lockfile now resolves to 8.3.5 and `pnpm audit --audit-level high` passes. The gate stays fail-closed.

### Dependency patches before 0.5.0-beta.6 (2026-10-06)
The CI scan gates found new advisories: `source-map-js` < 1.2.2 (DoS on malformed indexed source maps; build tooling plus a transitive copy in the runtime tree — VMN never parses untrusted source maps) and Debian `perl-base` in the base image (several CRITICAL/HIGH CVEs; Perl is not used by VMN at runtime but ships in the base image). Fixed by updating the lockfile to 1.2.2 and upgrading `perl-base` from Debian's signed repositories in the runtime stage with a version check that fails the build if the fix is missing. The scan gate stays fail-closed.

### Security check: rate limits by matched route (21.1, 2026-10-18)
- [x] Whether a request is limited is decided by the route it matched (`request.routeOptions.url`), not by the raw URL: percent-encoded or otherwise re-spelled paths that reach an API handler count against the same global and route limits. Only non-API routes (static web files) are exempt. Regression tests in `hardening.test.ts` (global limit and sign-in limit via `/%61pi/...`).
- [x] Token redaction in request logs matches the decoded path with repeated slashes collapsed (`redactUrl`, 21.2): `/%6Bnot/{token}` and `//knot/{token}` are redacted like `/knot/{token}`.
- [x] **Review trigger:** any future decision that depends on the request path (logging redaction, allow-lists, guards) must use the matched route or a normalised path, never `request.url` as sent.

### Security check: Witch Forest theme (25.1, 2026-10-23)

**Security surface changed: LOW.** One more allowed value of an existing personal preference; everything else is presentation. No new route, dependency, outbound connection or stored data kind.

- [x] **Validated twice:** `theme` is a strict enum at the API (other spellings are 400) and in the database (CHECK, rebuilt in migration 0050 with existing rows copied). Test: `preferences.test.ts`.
- [x] **No new loading:** the forest and the sundial are inline SVG drawn by the app (`ForestScene.tsx`, `TodayClock.tsx`, from fixed values, no user data); the other images are small SVGs bundled into the stylesheet as `data:` URLs (already allowed by `img-src`). The typeface is the system's own serif: no web font, `font-src` unchanged. Firefly timing is set through the CSSOM (React `style`), which CSP does not restrict.
- [x] **Presentation only:** no control is hidden, added or reordered; authorization, confirmations and the irreversible Complete/Abort text buttons are unchanged. The paper pages carry a complete token set, and contrast of every pair on them and of text on every surface the preset paints is tested (`contrast.test.ts`).
- [x] **Motion is safe:** nothing flashes; the candle only dims between 70% and 100% over seconds, fireflies glow up over seconds; all motion stops under `prefers-reduced-motion`, and the scene and ornaments are removed under forced colours.

### Security check: Tokyo Nights theme (24.1, 2026-10-20)

**Security surface changed: LOW.** One more allowed value of an existing personal preference; everything else is stylesheet presentation. No new route, dependency, outbound connection or stored data kind.

- [x] **Validated twice:** `theme` is still a strict enum at the API (`z.enum(THEME_PREFERENCES)`; other spellings are 400) and in the database (CHECK, rebuilt in migration 0049 with existing rows copied). Test: `preferences.test.ts`.
- [x] **No new loading:** the city is inline SVG drawn by the app (`CityScene.tsx`, from a fixed seed, no user data) and the other images are small SVGs bundled into the stylesheet as `data:` URLs (already allowed by `img-src`); no web fonts or remote styles (`style-src`/`font-src 'self'` unchanged). The ring gradient is set through the CSSOM (React `style`), which CSP does not restrict, as before.
- [x] **Presentation only:** no control is hidden, added or reordered; authorization, confirmations (press and hold for critical Steps), and the irreversible Complete/Abort text buttons are unchanged. Contrast of text on every surface the preset paints is tested (`contrast.test.ts`).
- [x] **Motion is safe:** nothing flashes faster than three times per second (the one-time wordmark flicker changes only the glow, twice in 1.6 s; the city's signs flicker briefly at most every 7 s, the beacon and the clock colon change once per second or slower); all motion stops under `prefers-reduced-motion`, and the scene is removed under forced colours.

### Security check: hide part of a Step photo (23.8, 2026-10-20)

**Security surface changed: LOW (privacy aid).** Browser-only; no new route, stored data, dependency or outbound connection.

- [x] **Hidden means gone from the new photo:** areas are replaced on the pixels themselves before the JPEG is made (not by a CSS filter or an overlay), with flat blocks of a quarter of the area's shorter side (≥8 px) — no light blur that could be reversed. Area edges are rounded outwards, so no edge pixel stays visible. The server re-encodes the upload as for every photo. Test: `photo-edit.test.ts`; e2e compares pixels before and after.
- [x] **No false promise:** an edit creates a new photo; the original stays where it was used (Runs never change). The editor says so while areas exist, and the user guide explains how to replace the old photo everywhere and delete it. A Run that already used the original keeps showing it to whoever may see that Run.
- [x] **Bounded input:** at most 10 areas, at least 24 px, clamped inside the frame (finite values only).

### Security check: delete a Step photo from the gallery (23.4, 2026-10-20)

**Security surface changed: LOW.** One new write route and one small table (`step_image_removals`); no new capability, credential, dependency or outbound connection.

- [x] **Same permission as replacing a photo:** `POST …/images/:id/delete` (empty strict body) needs `procedure.edit`; USER and GUEST get 403, non-members and other Workspaces 404, and it answers like an unknown resource when Procedures is switched off (route-security sweep). Same-origin `Origin` like every cookie write; own rate limit (60 per 15 minutes per user).
- [x] **History is never changed:** a photo a current Step shows is refused (409 `image_in_use`, checked inside the IMMEDIATE transaction, so a concurrent save cannot race it). A photo a Run snapshot or a deleted (restorable) Procedure shows is only marked and keeps being served to whoever may see that Run; `step_images` stays immutable and the foreign keys still make deleting a referenced photo impossible. Only an unreferenced photo row is deleted (its file goes with housekeeping).
- [x] **Atomic and audited:** the deletion or mark and one `STEP_IMAGE_REMOVED` event (actor, time, image id, `kept`) commit together; a failing audit write changes nothing (test).
- [x] **Not a privacy erase:** deleting from the gallery does not remove a photo from Runs that used it; the UI says so ("Executions that used it keep showing it.").
- [x] **Backup:** the marks are excluded from Workspace backups with a reason (allowlist test); they hold no secret. Tests: `image-use-cases.test.ts`, `image.test.ts`, `route-security.test.ts`, `workspace-backup-tables.test.ts`.

### Security check: replace a Step photo everywhere (23.2, 2026-10-19)

**Security surface changed: MEDIUM.** The first bulk change across several Procedures: one new write route; no new capability, stored data type, dependency or outbound connection.

- [x] **Same permission as editing one Procedure:** `POST …/images/:id/replace` (`{ replacement }`, strict body) needs `procedure.edit`; USER and GUEST get 403, non-members and other Workspaces 404, and it answers like an unknown resource when Procedures is switched off (route-security sweep). Cookie requests need the same-origin `Origin` like every write; own rate limit (30 per 15 minutes per user).
- [x] **Workspace scoping on both sides:** the old photo must be an image of this Workspace (else 404); the new one must be an image of this Workspace that a Step may use — in use, or uploaded within the grace, so it is already charged to the quota (else 400 `invalid_item_reference`). The new photo is either uploaded first through the unchanged 14.3 pipeline (validation, re-encoding, metadata removal, quota with `replacing`) or picked from the gallery (already stored and charged).
- [x] **Atomic and audited:** one IMMEDIATE transaction changes only Steps of current Procedures of the Workspace, raises each changed Procedure's revision and records one `PROCEDURE_UPDATED` event per Procedure (actor, time, `photoReplaced`); a failure in the middle changes nothing. An editor holding an older revision gets the usual conflict.
- [x] **History stays true:** Run snapshots are never changed (the database also refuses it), deleted (restorable) Procedures keep their photo, and stored images stay immutable. Tests: `image-use-cases.test.ts` (Runs, deleted Procedures, captions, audit, conflict, same photo = no change, other Workspace, past grace, rollback), `image.test.ts` (HTTP status codes, cross-origin, strict body).

### Security check: Step photo gallery (23.1, 2026-10-18)

**Security surface changed: LOW.** Three read-only routes; no new stored data, capability or dependency.

- [x] **Who sees the gallery:** `GET …/images` and `…/images/:id/uses` need `procedure.edit` (EDITOR, ADMIN); USER and GUEST get 403, non-members and other Workspaces 404, and every route answers like an unknown resource when Procedures is switched off (route-security sweep). Answers carry id, size, dates, counts and a caption — never the content hash, the uploader or another Workspace's data.
- [x] **Thumbnails** (`…/images/:id/thumb`) have exactly the access rule of the photo (`procedure.view`) and its headers (`image/jpeg`, nosniff, no-store). They are made from the stored, already-cleaned JPEG and kept only in memory, keyed by the immutable content hash, after the Workspace check — a cached thumbnail is never served without that check.
- [x] **Input:** strict query (`q` ≤100 characters, `after` an opaque cursor that must decode to a time and a UUID; anything else → 400); the search is a parameterised `LIKE` with `%`, `_` and `\` escaped.
- [x] **Picking a photo uploads nothing:** the Step only references the image; the existing save check still refuses a photo of another Workspace or an upload past its grace (`imagesBelongTo`), so the gallery cannot attach anything the save would not.

### Security check: crop and turn Step photos (23.3, 2026-10-18)

**Security surface changed: NONE on the server.** The editor runs in the browser before the existing upload; no new route, capability, stored data, dependency or outbound connection.

- [x] **The server still trusts nothing:** the edited JPEG goes through the unchanged 14.3 upload (`procedure.edit`, CSRF, rate limit, size while streaming, content-based format check, pixel limit, re-encoding, metadata removal, quota). Crop, turn and straighten values never reach the server.
- [x] **Editing a stored photo** loads it through the authorised image route (same-origin, `credentials: same-origin`) and uploads the result as a **new** image (`replacing` the Step's old one); stored images stay immutable and Runs keep the photo from their Start.
- [x] **No new library:** own canvas and pointer-event code (`photo-edit.ts`, `PhotoEditor.tsx`); geometry is clamped (finite values, crop inside the photo, at least 200 px, straightening within ±15°). Tests: `photo-edit.test.ts`; e2e turn + crop + Cancel with an axe check.

### Security check: Section icons, guided Run and livelier Today (22.1–22.3, 2026-10-18)

**Security surface changed: LOW.** One new optional field (a Section icon) on an existing, already authorised write path and in the Run snapshot; the guided Run and Today are presentation only. No new route, capability, credential, file or outbound connection.

- [x] **Section icon is a trusted icon key**, like every other icon: validated in the domain (`parseProcedureIcon`, unknown values → 400 `invalid_icon`), and `procedure_sections.icon` / `run_sections.icon` reference `procedure_icons` (migration 0047). Rendered only through `AppIcon` (registry lookup, neutral fallback). Tests: `procedure-structure.test.ts` (unknown/`javascript:` key refused), `run.test.ts` (`<img src=x>` refused with 400).
- [x] **Run snapshot stays immutable:** the icon is copied when the Run starts; `run_sections_immutable` (0011) blocks every UPDATE of `run_sections`, the new column included. `run.test.ts` checks that a later Procedure edit leaves the Run's icon unchanged.
- [x] **Imports and backups:** the Procedure document accepts an optional, nullable section `icon` (strict schema otherwise unchanged; it goes through the same domain validation); the Workspace restore treats `icon` like other icon columns (unknown key → no icon plus the warning `icon_unavailable`) and accepts packages written before 0047 without the column (`ADDED_COLUMNS` in `workspace-restore.ts`, NULL) — nothing else may be missing. Tests: `procedure-document.test.ts`, `workspace-restore.test.ts` (older package, unknown key), `workspace-backup-tables.test.ts` (column list).
- [x] **Guided Run (22.2):** every Step change still goes through the same optimistic `changeStepState` call with `expectedState` (server decides; offline queueing unchanged); Complete/Abort are the same controls. The new address `/w/{id}/runs/{id}/sections/{id}` carries no data of its own; an unknown Section id shows the Sections. The view choice (`vmn.runView`) is a per-device convenience in `localStorage`, never security-relevant. `navigator.vibrate` is optional and failure-tolerant.
- [x] **Today (22.3):** the greeting uses the signed-in person's own display name (first word, React text); the ring and the prominent card use data Today already loads (`GET …/home`); no new request.


### Security check: Old Forest atmosphere and personal location (25.3, 2026-10-23)

**Security surface changed: LOW.** The forest can reuse the signed-in person's already stored Weather location for local moon altitude. No new route, request body, permission, database change, provider connection, credential, device geolocation or storage/cache was introduced.

**Controls:** the scene mounts under the known account and is keyed by its internal id; its settings request uses the existing authenticated `GET /api/account/weather`, whose server-side own-user check remains authoritative. The public scene never requests it. Only coordinates are retained, in component memory; they are never rendered into attributes, written to storage, logged, sent to an astronomy/image service or shared through a Workspace. Unmount/account switch invalidates pending callbacks and discards state. Failure/offline/Weather disabled falls back to phase-only lighting. One read on mount and on focus, limited to once a minute. The library uses the current absolute instant (not location-dependent calendar parsing), with a ten-minute visible-page update and no network astronomy calls. Invalid/out-of-range coordinates are ignored. Illumination affects only decoration; semantic text tokens, server authorization and application actions remain independent.

**Dependency review:** `suncalc@2.0.1` is pinned and locked; official source/docs at https://github.com/mourner/suncalc (reviewed 2026-10-23). Small dependency-free JS package, no install/postinstall script, BSD-2-Clause license text included in the generated third-party notices (npm metadata omits the license field, so the notice heading says UNKNOWN while retaining the complete license). The existing `sharp` encoder creates metadata-free WebP assets at authoring time only. Independently generated woodland contains no screenshot pixels, user data or remote runtime URLs. npm audit completed: no SunCalc advisory; five advisories remain in existing other packages (four moderate, one low), outside this feature's scope.

**Checks:** existing own-account Weather/security tests and full pre-existing Vitest suite pass; five astronomy tests cover phase, below-horizon, equivalent timezone/DST instants, invalid input and polar bounds. Focused Playwright tests verify no settings read before sign-in, no forest images/settings read in Light, no external browser requests, decorative accessibility, reduced motion, forced colours and hidden-page pause/resume. Existing account-flow browser validation is recorded in the 25.3 screenshot README. This is a scoped presentation/data-reuse review, not whole-app security certification.


### Security check: shared optional Workspace location (26, 2026-10-23)

**Security surface changed: MEDIUM.** Optional shared geographic metadata is now part of the Workspace and its backup. The owner's explicit choice supersedes personal-only locations for exactly this opt-in behavior. The UI states before saving that all members (including guests) can read it and that backups include it. No other member's personal settings/credentials become shared. Nothing tracks a vehicle/device.

- **Read/write boundary:** authenticated `GET /api/workspaces/:workspaceId/location` requires active membership and `workspace.view`; `POST` requires `workspace.settings.manage`. Nonmembers/foreign/unknown ids return 404; non-admin roles cannot write. Body is strict and bounded to 4096 bytes, with existing same-origin CSRF/global rate limits. No submitted user id or alternate host is accepted.
- **Mutation safety:** domain `parseWeatherLocation` validates exactly the existing name, finite/ranged coordinates rounded to two decimals, IANA time zone and optional bounded integer elevation. New SQL guards reject malformed/oversized JSON and invalid geographic shapes even if application parsing is bypassed. IMMEDIATE transaction rechecks current ACTIVE actor and admin capability, compares the previous value, changes the row and appends `WORKSPACE_LOCATION_CHANGED` atomically. An audit failure rolls back. Event metadata contains only whether a location is set, never name/coordinates. A conflict does not overwrite another admin's value.
- **Personal opt-in (per Workspace):** table `user_weather_workspace_locations` (user_id, workspace_id, created_at; PK user+Workspace; FKs cascade) replaces the former global `use_workspace_location` switch. Migration 0066 copies that consent to exactly the Workspaces the person currently belongs to, then drops the column. Nobody is opted in by default; the Workspace has no effect on any other Workspace, and a Workspace without a location has no effect at all (the personal location applies). The setter `POST /account/weather/workspaces/:workspaceId/location` authorizes `workspace.view` (non-member → 404) and re-checks membership inside an IMMEDIATE transaction before writing; the Workspace admin cannot set a member's opt-in and Workspace settings cannot force it (no Workspace-controlled weather switch). Removing a membership deletes that opt-in, so re-joining never re-enables consent. The general `POST /account/weather` refuses the retired field (strict parse). Opt-ins are excluded from Workspace backups. Each provider/model/unit/credential policy remains unchanged; shared places use `best_match`, not a potentially inapplicable regional model. Server master switch, allowlist, per-owner sealed credentials and budgets remain authoritative. Shared coordinates may reach the selected allowlisted forecast provider only through an authenticated member's opted-in forecast request; location/model queries are otherwise the existing explicit-action flows.
- **Context and revocation:** settings/forecast requests accept only a strict optional Workspace UUID. Application authorization runs before any provider activity (including for a person who has not opted in); membership/current account are checked again after asynchronous work before returning. Server cache entries still separate coordinate/model/time-zone/credential scope. Names come from the authorized current location, never another user's cached setting. The browser requests the current Workspace, scopes displayed/offline forecasts by both user and Workspace, ignores old unscoped records, and clears by the established sign-out mechanism. Forest state is keyed by user+Workspace, invalidates pending callbacks on unmount and does not store its coordinates in a theme cache.
- **Backup/restore:** shared `workspaces.location` is an explicitly reviewed exported column; private settings/opt-in remain excluded. Added nullable-column upgrade restores older packages as NULL; JSON shape/domain normalization validation rejects extra fields, invalid zones, malformed JSON or out-of-range/noncanonical coordinates. Whole restore stays atomic, with unchanged fresh-id and historical-identity rules. No credentials or personal preference are exported.
- **Tests:** HTTP negative tests for every non-admin role/nonmember, session/CSRF, foreign/malformed Workspace ids, stale update, invalid input/DB bypass, atomic audit rollback, separate personal opt-ins, personal fallback, correct provider coordinates, and membership revocation before/during a fetch. Repository test uses a stale active User after database disable. Restore tests include old/new/hostile packages, and the recovery round trip includes a shared location. Existing route-security matrix, provider/credential tests and all other Vitest tests pass (180 files / 1434 tests), including account disable during provider work. Playwright covers admin Save/Clear/reload and profile opt-in persistence/axe, plus theme accessibility and eight sizes. No live provider is called by the tests or screenshot review.

**Scope:** no new external endpoint or credential, geolocation, auto-updated position, public location route, schedule time-zone change, clock time-zone change or Run/history mutation. The sundial redraw (25.4) remains noninteractive, aria-hidden, static SVG with no filter or new data flow. The earlier 25.3 personal-only location review describes that historical step; this section records its shared-location extension. This review is not whole-app security certification.


### Security check: Places themes and personal backgrounds (30, 2026-10-24)

**Security surface changed: MEDIUM** — a new personal image upload and new per-person data keyed by Workspace.

- **Authorization:** every route under `/api/account/places/{workspaceId}` needs a session, the same-origin check on writes, and `workspace.view` in that Workspace; the person is always the signed-in account (no user id in the request). Unknown, foreign or left Workspaces answer the same 404 as other Workspace routes. The Workspace id must be a lower-case UUID. Repository writes recheck the ACTIVE account and the membership inside an IMMEDIATE transaction, so a person removed or disabled during an upload cannot store anything.
- **Settings:** the body is limited to 4 KB and validated strictly (exactly the version-1 fields, integers in range, no extra keys); stored JSON has a SQL CHECK (valid object, ≤ 2000 bytes). Reads are tolerant and never pass stored values to the page unvalidated. Settings are presentation only; they never change a Workspace, its theme or another person's view.
- **Upload:** raw bytes only (`application/octet-stream`, 10 MB body limit, 20 uploads per 15 minutes per account). The format is identified from the content (JPEG, PNG, WebP); HEIC, animated or multi-page images, images above 50 MP (header check before decoding) and anything sharp cannot decode (SVG, text, polyglots) are refused with a stable reason code and the previous picture is kept. Processing uses the bounded sharp pool of instruction images and avatars.
- **Metadata:** the stored picture is always the server's own re-encode (orientation applied, flattened, sRGB, ≤ 2400 px, JPEG ≤ 700 KB); libvips writes no EXIF, GPS, XMP, ICC or comments. The browser also re-encodes before upload; the server does not rely on that.
- **Storage and privacy:** `user_place_backgrounds` (BLOB; CHECK blob type, 4–700 000 bytes, JPEG SOI, 1–2400 px) and `user_place_preferences`, one row each per person and Workspace. No file path, file name or user-supplied content type is stored. Reads are owner-only (no member can read another person's background), served as `image/jpeg` with `nosniff`, `no-store` and `Content-Disposition: inline`; the `?v=` query is digits only. No public URL exists. Not counted in the Workspace quota (bounded by one capped picture per membership), excluded from Workspace backups, deleted when the membership ends; full server backups contain them.
- **Client:** country artwork is bundled with the app (no external image hosts; CSP unchanged). Colour tokens are applied through CSSOM from the typed registry, never from user input. The browser's local copy (`vmn.places`) holds settings and a photo version only, is parsed defensively, keyed by user and Workspace, and cleared on sign-out. The time of day uses the Workspace's existing shared location or time zone; no location is requested from the device and no weather provider is called.

**Verification:** `apps/server/src/http/places.test.ts` (isolation between people and Workspaces, owner-only reads, metadata incl. GPS stripped, refusals keep the old picture, oversized 413, foreign/unknown/left Workspace 404, member removal deletes rows, disabled account refused, session/Origin/strict query, SQL CHECK backstops); `apps/web/src/places/places.test.ts` (local copy parsing); the route security sweep includes the new routes.

### Security check: profile pictures (29, 2026-10-24)

**Security surface changed: MEDIUM** — a new upload type (personal image) and a read of another person's data across a Workspace.

- **Upload:** `POST /api/account/avatar` takes raw bytes only (`application/octet-stream`, 10 MB body limit, 20 uploads per 15 minutes per account), the signed-in person's own account only (the user id never comes from the request), same-origin CSRF check. The format is identified from the content (JPEG, PNG, WebP); HEIC, animated or multi-page images, images above 50 MP (checked from the header before decoding) and anything sharp cannot decode (SVG, text, polyglots) are refused with a stable reason code. Processing runs in the same bounded sharp pool as instruction images (two at a time, `failOn: 'error'`, `limitInputPixels`).
- **Metadata:** the stored picture is always the server's own re-encode (orientation applied, centre-cropped 256 px square, flattened, sRGB, JPEG ≤ 60 KB); libvips writes no EXIF, GPS, XMP, ICC or comments, and nothing appended to the original file survives. The browser also re-encodes before upload, so the original's metadata normally never leaves the device; the server does not rely on that.
- **Storage:** `user_avatars` in SQLite (BLOB), CHECK: blob type, 4–60 000 bytes, JPEG SOI marker; written only for an ACTIVE account, rechecked inside an IMMEDIATE transaction. No file path, file name or user-supplied content type is ever stored.
- **Reads:** `GET /api/account/avatar` (own). `GET /api/workspaces/{id}/members/{userId}/avatar` requires `workspace.members.view` in that Workspace (GUEST cannot, like the member list) and returns the picture only if the person is a current member there with an ACTIVE account; everything else answers the same 404 (`avatar_not_found`), unknown/foreign Workspaces answer 404 as before. Served as `image/jpeg`, `nosniff`, `no-store`, `Content-Disposition: inline`; the `?v=` query is digits only and changes only the address. The member list and session carry only a version (a timestamp), never the image.
- **Backup/restore:** `user_avatars` is excluded from Workspace backups (personal data); full server backups contain it. Not audited: presentation data, like themes.

**Verification:** `apps/server/src/http/avatar.test.ts` (metadata stripped incl. GPS/maker text, refusals keep the old picture, GUEST 403, other Workspace/non-member/disabled 404, strict query/body, session and Origin required, SQL CHECK backstops, disabled account refused in the transaction); the route security sweep includes the new routes.

### Security check: default Workspace and theme per Workspace (28, 2026-10-24)

**Security surface changed: LOW** — a new personal table and three account routes; presentation only, no new permission, credential, host or shared data.

- **Ownership:** `/api/account/workspace-preferences` (GET) and `…/theme`, `…/default` (POST) act only on the authenticated User; the user id never comes from the request. Bodies are strict (`workspaceId` lower-case UUID v4, theme from the fixed allowlist or `null`), 1 KB limit, same-origin CSRF and normal API limits.
- **Membership:** writes call `authorizeWorkspace(…, 'workspace.view')` (every role, also GUEST — it changes only their own view) and recheck an ACTIVE account and current membership inside an IMMEDIATE transaction; a foreign or unknown Workspace answers 404 and writes nothing. Reads join current memberships, so a Workspace the person left is never listed (its name or id never comes back).
- **Database backstops:** CHECKs for theme allowlist, boolean flag and no empty rows; a partial unique index allows at most one default per person.
- **Backup/restore:** `user_workspace_preferences` is explicitly excluded from Workspace backups as personal data; nothing changes for restore.
- **Client:** this browser keeps a copy of the theme map (`vmn.workspaceThemes`) for the first paint only; it is parsed defensively (known theme, UUID-shaped key) and never trusted for anything else. No audit event: like pins and Today layouts these are personal presentation preferences.

**Verification:** `apps/server/src/http/workspace-preferences.test.ts` covers per-account isolation, GUEST allowed, foreign/unknown Workspace 404 with no rows, removed membership hidden and refused, disabled account refused inside the transaction, strict validation, missing session/Origin and SQL CHECK/UNIQUE backstops; the route security sweep includes the new routes.

### Security check: Moon and bundled Journal (27, 2026-10-23)

**Security surface changed: HIGH** — account-private text alongside shared Workspace content and new routes/storage. Owner explicitly chose account-private entries plus shared Workspace entries; no private entries in Workspace backups. “Private” is application authorization, not encryption from the host operator: full server backups and the underlying database retain account data.

- **Module boundary:** reviewed bundled code with domain/content and presentation registries; no plugin upload, remote loading, user-selected import path, eval, execution, attachment, webhook or new outbound connection. Each future entry contract/version requires validation, migration and backup/privacy review.
- **Shared scope:** all routes authenticate and call `authorizeTool`; members read with `journal.view`, USER/EDITOR/ADMIN write with `journal.manage`, guests cannot write, Workspace admins alone manage the tool switch. Unknown/foreign child ids are scoped to the requested Workspace. Disabled tool routes return 404 for every role and retain data. The card-only Moon flag uses the same admin switch and member/tool boundary; it exposes only the already shared Workspace location, never personal Weather coordinates or credentials. No geolocation or provider requests.
- **Private scope:** separate table and `/api/account/journal` routes; owner is derived from the authenticated internal User, never request data. Other users, Workspace admins and server admins cannot read/write another person's private entries through the app, even with a known UUID. No personal entry is searchable through shared queries, cached offline, returned by Workspace aggregation, linked, or converted in place into a shared entry. Private owner/creator/updater equality is checked in SQL; an inactive/historical identity cannot receive a new private entry. Identity/ownership/type/version/creation attribution are immutable in SQL.
- **Transactions and revocation:** application reads recheck active account and membership/tool after asynchronous work; write transactions recheck current ACTIVE user plus owner or current role/membership/tool, compare expected revision and save with the required security event atomically. Audit failure rolls back. Events hold scope/revision/archive state only; never title/body/date or a private entry UUID. Saves preserve actor names and timestamps in the authorized entry. No history or Run is changed.
- **Hostile input/resource bounds:** strict JSON body, lower-case UUIDs, fixed types/versions, real civil dates, bounded normalized title (160 code points), body (50,000 characters), search (120), 30-entry pages and 1,000 entries per scope. Parameterized SQL, server-owned table identifiers. Plain React text/textarea, never HTML/Markdown execution. SQL CHECKs backstop kind/version/date/bounds. HTTP writes retain same-origin CSRF and ordinary API limits. Archive is reversible; no permanent-delete route. Unsaved edits are memory-only with leave warnings, not an autosave claim.
- **Backup/restore:** shared table and person columns explicitly classified; private table explicitly excluded. Current packages must contain shared journal data; pre-0052 packages may omit it by their validated migration level. Restore revalidates content, enforces foreign keys/SQL bounds, maps fresh entry ids and historical attribution and remains atomic. No source account becomes an owner of a restored private entry because none can be imported.
- **Moon / Celestial calculation:** Sun and Moon events use absolute instants, local timezone only for event-date selection; explicit no-rise/no-set days, bounded next-full search. Local calculation needs no secret or provider, pauses refresh while hidden, is static under reduced motion, and hides decorative art in forced colours. Location failures hide the card without inventing events. Labels remain available in all themes. The 2026-10-31 Celestial redesign reuses the same gated shared-location metadata, adds local solar calculations only, and clips decorative lunar texture to the calculated illuminated fraction. No new request, credential, storage or permission boundary; the private Weather location is still never used.

**Verification:** focused tests cover guest writes, disabled routes, foreign Workspace ids, author-only private reads/writes, forged scope, malformed input, immutable SQL ownership, stale revisions, transaction-time role/tool/account changes, value-free audit/logs and audit rollback; route security sweeps include every new route. Shared/private export exclusion and recovery round trip, old/current package data-file requirements, lunar new/full/cycle, polar/DST/date-line cases and card-gate behavior are tested. Final full-suite/browser results are recorded in steps 27. This is a scoped review, not whole-application security certification.

### Security check: Equipment reference details and private encouragement (31, 2026-10-25)

**Security surface changed: MEDIUM.** Two new shared Equipment metadata fields and a private account progress aggregate/ledger. No new credential, upload, public sharing, provider or authorization capability. Places retains the existing owner-only photo/preference boundary and stable persisted theme ids.

- [x] Equipment create/update keeps membership → enabled tool → capability checks and transaction-time ACTIVE/role/tool rechecks. Guests may read every reference detail but cannot write; foreign records remain unknown. Existing revision, audit, Trash, Link and reminder boundaries remain. Server search includes explicit replacement/compatibility text, never serials, notes or arbitrary custom detail values.
- [x] Updates from an older open client that omit the two new fields preserve their existing scoped values under the same revision guard; explicit empty values clear them. A compatibility regression covers preservation after new reference details have been saved.
- [x] Replacement text is normalized plain text, at most 2,000 code points; up to 16 custom details, unique folded labels ≤60 and non-empty single-line values ≤500, exact keys only, no control/bidi text. Strict HTTP bounds, domain normalization, SQL CHECKs and JSON-entry triggers backstop shape/size. React renders literal text. Custom labels never become HTML, SQL or property names. Values never enter audit, reminder generation or logs. Clipboard writes happen only on an explicit Copy action, with a manual fallback.
- [x] Migration 0056 uses two nullable ADD COLUMN operations, not a table rebuild: existing Equipment, identities, historical data, Links and identity/Trash/Link-deletion triggers survive. Equipment fields belong in Workspace backups and are explicitly classified/validated. Validated pre-0056 packages gain nulls; current packages must include both columns. Hostile values refuse the whole restore. Restores never call reward hooks, and private progress never enters a Workspace package.
- [x] `/api/account/progress` requires a current session, strictly empty query and an ACTIVE account reread. Owner comes solely from the authenticated user; there is no other-person selector, administrator override, public total, activity list or client-award endpoint. Only `{points}` is returned with the ordinary no-store policy and global API rate limit. Disabling an account makes the aggregate unreadable.
- [x] Awards happen only inside already-authorized mutation transactions, alongside the mandatory audit event; guarded List checks and Journal creates use the same helper. Fixed domain policy: useful additions, first DONE Step/List item, manual Reminder completion, Run completion and Maintenance completion. No awards for login/security/preferences, edits, archive, delete, skip, undo, replay, importing or restoring. Automatic Procedure Occurrence closure is not an additional reward. New private Journal notes can earn points visible only to their author; no title/body/scope is stored in the reward ledger.
- [x] One global SHA-256 logical-action key (kind + scoped source UUID) deduplicates across requests, collaborators and undo/re-completion. This is bookkeeping, not an authentication token. Ledger rows store only opaque digest, owner, 0–20 points and server time. Mutation transactions serialize the 100-point UTC-day cap; zero-point marks consume actions after the cap, so they cannot be replayed another day. No client date, score or award key is accepted. SQL checks bound keys/points, require an ACTIVE owner on insertion and forbid rewriting awards. No backfill rewards old activity.
- [x] Totals survive leaving/losing access to a Workspace as private account history; they disclose no Workspace/record identifier or content. Explicitly excluded from Workspace backups with the other account data; included in full server backups. Scores confer no access and have no monetary/competitive consequences. The application has no score edit/reset/leaderboard endpoint.
- [x] Web totals are transient, keyed by the signed-in account, cleared on sign-out/account change and never cached offline. Only an increase in the server aggregate claims earned points. The shared optional Gamification gate (31.4) now controls decorations; Equipment no longer has a local success override. Decorations honor reduced motion; dismissing a cheer changes no data. Places effects pause while hidden, stop under reduced motion and do not appear over personal photos or No image. Dock contents derive from the same enabled destinations; the server remains authoritative.

**Evidence:** `progress.test.ts` covers session/selector/forged awards, own-account isolation, guest/foreign/disabled-tool/CSRF negatives, malformed field bounds/control text, literal script-like text, search, audit/log exclusion, transaction rollback, SQL details/identity/Trash guards, duplicate actors/days, UTC cap and inactive-owner refusal. Migration 0056 has a populated older-schema regression. Workspace recovery checks new details, legacy upgrade, hostile/current-missing fields, round-trip equality, private ledger exclusion and zero restore awards. Full suite and browser results are recorded in ledger 31. No real-device or comprehensive screen-reader certification is claimed.

### Security check: Places card opacity (31.1, 2026-10-25)

**Security surface changed: LOW** — one bounded presentation value on the existing authenticated owner-only Places settings API; no new endpoint, upload, permission, database table or outbound flow. `cardOpacity` accepts integers 0–100 only; stored/cached invalid or missing values fall back to 100, and older requests may omit it. The server validates the number before persistence; it never accepts a CSS string. Settings remain per person and Workspace with existing ACTIVE membership checks and Workspace-backup exclusion. CSS changes background paint only, leaving text and controls opaque; arbitrary photo contrast depends on the chosen transparency, with solid defaults, preview, readability guidance and forced-colours solid system surfaces. Verification covers invalid bounds/types, per-user/per-Workspace isolation, persisted settings, preview, reload and centered responsive presentation.

### Security check: personal tool menu order (31.3, 2026-10-25)

**Security surface changed: LOW** — bounded private presentation data on the existing authenticated account-preferences route. Owner explicitly approved ordering only; Today and More remain structural and no tool can be hidden or enabled personally. Static companion artwork adds no runtime provider, upload or sensitive flow.

- Owner is derived only from the authenticated session; GET rejects selectors and POST rejects unknown fields. Changes retain same-origin CSRF, session and body/rate limits. No administrator reads/writes another person's order. Inactive accounts are refused; writes recheck ACTIVE status in the same IMMEDIATE transaction as persistence.
- Nullable array, at most nine allowlisted navigable tool keys, no duplicates; Today, More, Moon, Mail, arbitrary strings and non-string values are refused. Migration 0057 adds a nullable column in place, preserving existing settings, plus SQL shape/size checks and insert/update key/uniqueness triggers. Order has no authorization, score or tool-setting effect.
- Every shell/More view filters by the canonical enabled tool list; disabled tools remain absent, unknown/foreign routes remain unknown, and guest mutations remain forbidden. All enabled tools remain reachable after ordering. No route or capability is constructed from arbitrary preference text.
- Preferences stay account-scoped, excluded from Workspace backups and retained by full server backups. No new log/audit metadata or offline preference cache; changing account unmounts the existing account-keyed provider. Older partial settings updates preserve order. Failed menu saves keep the active menu; explicit reset writes null.

**Evidence:** preferences API negatives cover malformed/duplicate/structural keys, selectors, other-account isolation, missing session/Origin, disabled tool and guest mutation checks, direct SQL refusal and disabled accounts. Populated 0056→0057 upgrade preserves prior settings; repository refuses a disabled owner at transaction time. Navigation tests cover absent tools, omitted defaults, first-two pinning and exactly one active phone destination. Workspace recovery still verifies private-table exclusions. Final suite/browser results are recorded in ledger 31.3.

### Security check: optional unified Gamification (31.4, 2026-10-25)

**Security surface changed: LOW** — a Workspace feature gate for the existing private points ledger and one own-account private-Journal preference. No new endpoint, credential, permission, public data, remote processing, dependency or upload surface.

- The existing `workspace.tools.manage` ADMIN capability, membership boundary, same-origin CSRF, seen-revision conflict check and atomic flag/revision/security-event write control `GAMIFICATION`. It grants no underlying tool capability, appears in no tool navigation and cannot conceal ordinary progress/status/history. New Workspaces start off. Upgrade preserves all existing flags and enables existing Workspaces with an advanced revision; older backup packages lacking the flag restore off. Shared flags are included in Workspace backup; private preferences/totals/deduplication remain excluded. Restore/import execution never awards.
- Every award receives explicit Workspace or private-account scope; the helper checks ACTIVE actor and Workspace membership and reads the correct flag/preference inside the already-authorized mutation/audit transaction. Lists, offline replay, Journal and generic audit hooks use it. A flag from another Workspace or a client-selected score cannot enable an award. Private Journal is owner-only, independent of Workspace administrators; its preference is a strict boolean with SQL 0/1 validation and ACTIVE transaction-time write checks. Older partial preference writes preserve it.
- Off means no new positive points, never deletion/reset of earned totals. Off/capped actions still consume one opaque zero-point mark to prevent future replay/backfill rewards. This retains the existing bounded private record shape: hash, account, points, server timestamp only; no content, plaintext record/Workspace id or private-Journal scope appears in it. Normal history and operational mutations remain available under their original permissions. Global deduplication, UTC cap and audit-failure rollback remain.
- The UI uses server aggregate differences after successful same-scope API mutations; client events alone cannot create points. Initial load, scope changes, focus and polling establish/refresh baselines without celebrating old totals. Current canonical flag reads suppress effects when off or unavailable; mutation/focus/30-second visible refresh picks up remote changes. Decorative UI may reflect the last read until refresh; server awards always recheck the current switch. The full lifetime history remains available only to its own account even when a Workspace disables gamification.
- Styles are reviewed bundled renderers, not user code, URLs or HTML. Static local characters and 24 CSS particles use semantic tokens; particles never receive focus or pointer input, reduced motion disables animation, and forced colors hides particles. Removing the old optimistic Run cheer means a failed/pending Step is never advertised as a rewarded completion. Guided progression checks canonical Step state before advancing.

**Evidence:** new API negatives cover non-admin/foreign/CSRF/stale switches, new defaults, off-period mutations and replay, cross-Workspace gating, forged scores, independent shared/private Journal and strict private-setting values. Populated 0057→0058 upgrade checks flags, preferences, points, fresh defaults, FK/integrity and retained SQL guards; recovery round trip includes the shared flag and retains private exclusions. Existing progress tests retain concurrent caps, inactive-account, negative authorization, audit rollback and deduplication coverage. Final full-suite/browser results and limitations are in ledger 31.4.

**31.4 release verification (2026-10-25):** PR #70 / source `a242e33cbdbed556a1c0d64d25a1ee5b0e9baf1f`, PR CI `40212084586`, main CI `40212499273` and release `40212548366` passed. Native amd64/arm64 validation/publishing smoke tests and fixable HIGH/CRITICAL scans succeeded; workflow keyless signature and CycloneDX attestation succeeded. Published index `sha256:dc9136d36aa50b7ddb34c65f98d929e1695e5a57857a5fbfd26253e0341f3942` inspected for both architectures. The exact pulled amd64 image passed smoke and populated beta.2→beta.3 migration/backup/Workspace export/restore checks, including expected flag counts and clean FK/integrity. This is workflow/image evidence, not separate local cosign or real-device certification. No live installation updated.


### Security check: Bring (20.1–20.3, 2026-10-28)

**Security surface changed: MEDIUM** — one shared Workspace resource, bounded text, new authenticated routes, capabilities and backup data. No credential, upload, outbound connection, provider, notification or offline mutation.

- `transfer.view`: GUEST/USER/EDITOR/ADMIN; `transfer.manage`: USER/EDITOR/ADMIN. Every use-case checks ACTIVE account → Workspace membership → BRING enabled → capability, with post-read rechecks. Every mutation rechecks the ACTIVE actor, membership, capability and tool in an IMMEDIATE transaction. A server admin has no implicit Workspace access. Unknown/foreign/deleted child ids reveal nothing. Tool off retains all records and every route answers 404 for all roles.
- Strict bodies, queries and lower-case UUIDv4 route ids; session, same-origin CSRF, global API limits and 16 KiB save / 1 KiB status bodies. Content is normalized plain text: title 1–120, from/to 80 each, notes 2,000 code points; no controls/bidi, real civil dates, active-member assignee. SQL CHECKs backstop status/stamp consistency, lengths, dates, positive revision and boolean deletion. Database triggers enforce assignment membership and clear assignments with revision advancement on membership removal/account disable; immutable identity/Workspace/creation attribution. No assignment grants access.
- Compare the expected revision for every edit/status/delete/Undo. Edit only while Open. Completed/Cancelled stamps are mutually exclusive and actor/time are server-derived; reopen clears both. Item mutation, private Gamification deduplication and required `BRING_CHANGED` event commit atomically. Events hold item id/title/action/status/revision, never notes or from/to text. Display names are snapshots, assignee names are current; no email is exposed by Bring. Existing private points gate/cap/dedup applies (5 for creation, 10 for first completion); no reward for undo/replay/restore, and off-period actions consume zero-point marks.
- Collection capped at 1,000 stored rows per Workspace including deleted/history records; lists page at 30, suggestions at 100 unique existing places, Today at 3 after relevance/filter with scoped total. No external processing of text; React renders literal text. A date supplied for Today must remain near the server date. Civil-date seven-day arithmetic avoids DST drift. The Today response omits notes/history metadata entirely; Today never renders notes.
- Direct delete is a hidden tombstone to support revision-checked Undo, with no Trash UI/automatic expiry. Backup includes these records and attribution. All user-id columns are classified; every id remaps, assignments clear, restored historical actors never become members or receive points. Pre-0059 packages may lack Bring data; current packages must include it. Restores revalidate canonical content and SQL invariants, preserving all-or-nothing semantics. No import/restore path calls reward hooks.
- Migration 0059 preserves existing Workspace flags/preferences/points and leaves Bring off; reviewed preference-table rebuild raises personal navigation capacity to ten and recreates the strict key/uniqueness triggers. Personal order does not bypass tool gates. Profile Today preferences use the existing strict schema/tolerant old-layout merge.

**Evidence:** `bring.test.ts` HTTP negatives and transactional checks, domain relevance/DST validation, `migration-0059.test.ts`, route-security sweep, exact capability matrix, backup table classification, hostile/legacy/current package tests and recovery round trip. Browser/suite results and remaining manual-device limitations are recorded in ledger section 20.

### Dependency security review (2026-10-28)

Reviewed the locked pnpm graph against npm's advisory registry, confirmed the authentication advisory preconditions against the local allowlisted password/TOTP setup, and applied patched versions under the existing release-age, provenance and install-script policies. Initial audit: **22 findings (7 low, 13 moderate, 1 high, 1 critical)**; final audit: **0 known advisories**, 442 dependency entries. No audit exclusions, trust exceptions or release-age bypasses added. Details, pinned versions, upstream sources and limits: [dependency review](dependency-review-2026-10-28.md). This is dependency advisory triage and regression verification, not whole-application certification or a container/OS scan.


### Release 41 verification (0.8.0-beta.0, 2026-10-28)

PR #71 CI `40780932632`, final main CI `40781987643` and tagged Release `40782615890` passed. Full suite: 197 files / 1,534 tests; browser: 11 passed / 1 intentional skip. Native amd64/arm64 publishing images passed smoke tests and fixable HIGH/CRITICAL scans. Multi-architecture index `sha256:53a484d78ab93467c887cc2a72c1c3b45fedb181bd4732fd2f8ee09bc412c3d9` was signed and CycloneDX SBOM-attested by the workflow. The exact digest-pinned pulled amd64 image passed version/revision-label checks, smoke testing and populated upgrade/backup/Workspace export/restore from digest-pinned 0.7.2-beta.3: schema 59→60, existing row counts preserved, foreign keys clean, integrity ok, and a second restored Workspace created without lingering restore marks. This is workflow evidence, not independent local cosign verification. Source/tag commit `f6e843f4661fcff93e5ebf7bbc7b2596e107bfe2`; no live installation updated.

Published-image verification is now automated after signing in the existing release workflow, with pinned checkout/setup-node actions, unchanged permissions, digest-pinned baseline and candidate images, disposable fictional data and no live-system access. YAML and embedded shell syntax checked; tagged execution passed. No new application permission, credential, upload, processing provider or outbound surface. Bring and dependency security assessments above remain authoritative.

### Security check: Guide interface and private appearance preferences (34.7, 2026-10-31)

**Security surface changed: LOW** — bounded account-owned presentation data on the existing authenticated preference endpoint; no new endpoint, upload, provider, capability, shared data model or executable plugin.

- `POST /api/account/preferences` accepts an optional complete strict `guide` object: `layout` = `guide`/`classic`, `cardStyle` = `glass`/`starfield`/`forest`/`water`/`hearth` (a fixed enum; the last three select bundled static artwork only), integer `cardOpacity` 0–100, boolean `images`. The 1 KiB body limit, required ACTIVE session, same-origin/CSRF check and strict refusal of `userId`/extra fields remain. Reads accept no account selector. Older partial updates retain Guide settings. Repository writes recheck ACTIVE ownership in their transaction.
- Migration 0060 rebuilds only the two personal preference tables to add the optional `space-guide` theme and Guide defaults. Existing themes (including `dark`), confirmations, private gamification, navigation order, Workspace overrides/defaults and timestamps survive. The existing navigation-order triggers are recreated, and Guide CHECK/insert/update triggers bound JSON shape/types/size/keys and reject duplicate keys. Workspace rows, Places settings and historical data do not change. These personal tables remain excluded from Workspace backups; exported record columns do not change.
- Migration 0067 rebuilds only `user_preferences` to add a CHECK on `$.cardStyle` (the five values above) and recreates the four Guide guard triggers. Workspace rows, Places settings and history do not change. Card art is never stored as a URL, upload or CSS string.
- Default interface is Guide, default card style Glass/50% with decorative images allowed; Space itself requires explicit theme selection. Existing interface remains an account-owned layout fallback. Places opacity/photos remain authoritative in Places. Preference values never become CSS strings, markup, scripts or external URLs; only a fixed numeric percentage is written to a custom property. Text/controls/captions use protected opaque semantic surfaces; forced colors removes decoration.
- The account-keyed preference provider keeps a validated Guide/allowlisted-menu-order copy in the existing IndexedDB context store (`guide:<userId>`) for offline reload. It is selected by the signed-in account, checked for shape/bounds without coercion, discarded with other-account records and cleared/suspended by the existing sign-out cleanup. It contains presentation values only and never grants access. No new offline mutation queue is introduced; a failed settings Save leaves the saved layout unchanged.
- Header Clock/Weather respects existing personal Today visibility. Weather still uses the existing same-origin server route, server switch, provider allowlist, units and owner/Workspace-scoped cache; no browser-to-provider request or automatic opt-in. In-flight answers are cancelled on account/Workspace changes; rendered forecasts are checked against both identities. Header and Today share one Today-settings provider; Guide suppresses the duplicate Today weather request. Stale forecasts are labelled; details retain source/fallback information and lead to existing forecast/settings.
- Navigation derives solely from existing enabled-tool destinations and saved order; native modal links preserve existing routes and unsaved guards. Hidden controls remain presentation only. No broadened aggregate, new search service, change to auth/MFA/Knots, private Journal, Run snapshots/audit, collaboration, files or backup/restore semantics. All art/fonts/scripts are bundled; CSP remains unchanged.

**Verification:** dedicated API/SQL negatives cover ownership isolation, missing session/Origin, account-selector injection, invalid bounds/types/enums/extra/duplicate keys and disabled-account writes; settings grant no disabled-tool access or guest write. Populated upgrade verifies existing preferences, Places opacity, Workspace records and SQL guards. Baseline full-suite/backup/security checks and dedicated browser coverage/results are recorded in ledger 34.7. Browser forecasts are local intercepted fixtures; tests never call live providers. No physical-device/screen-reader or whole-application security certification is claimed.


### Special Release 42 verification (0.9.0-beta.0, 2026-10-31)

No additional application security surface from publication bookkeeping. The Guide persistence boundary is recorded above. Owner authorized the Halloween release/dedication; PR #72, main and tagged gates passed (`41199851871`, `41200242787`, `41200603302`). Both native amd64/arm64 publishing images passed smoke and fixable HIGH/CRITICAL scans. Workflow keyless signing and CycloneDX attestation succeeded for index `sha256:a0e75df6fbdc11eb02557bc23d0d0ff61d7b74c3befe07d4f2175c49cc5e0aee`. The workflow pulled that exact digest, checked version/revision, and passed populated upgrade/backup/export/restore from immutable 0.8.0-beta.0: 60→61 migrations, prior rows preserved, foreign keys/integrity clean and restore marks cleared. Registry inspection confirms both platforms; no independent local cosign verification is claimed. Full suite 1,539 tests; browser 13 pass/1 intentional skip. No gate was suppressed and no running installation was changed. Physical-device/screen-reader/performance limits remain in the release notes.


### Security check: per-Workspace Guide and Look and layout (migration 0069)

**Security surface changed: LOW.** The Guide choices move from the account to each Workspace on the existing own-user preference route family. No new capability, upload, provider, outbound request or executable content.

- `POST /api/account/workspace-preferences/guide` takes `workspaceId` and a strict `guide` object (`layout`, `cardStyle`, integer `cardOpacity` 0–100, `images`; unknown or duplicate keys refused; `null` resets). The route keeps the account session requirement, same-origin/CSRF check and 1 KiB body limit. Membership is checked again inside the write transaction; a Workspace the person does not belong to answers 404 and nothing is written, so existence is not revealed. Any role may change its own view, which grants no tool access and no write permission.
- `user_workspace_preferences.guide` is nullable JSON with a CHECK (valid JSON, at most 256 characters, exactly the four keys, enumerated values, integer bounds) and insert/update triggers. The account `guide` column and its guards are removed by the rebuild.
- Migration 0069 copies an account value only into rows of Workspaces the person is a member of (`memberships`). Other people's rows and outsiders' data are not touched; a person with no membership loses the account value, which is discarded.
- Workspace packages exclude these personal per-Workspace rows (personal presentation, like Places settings); full server backups retain them.
- The web app keeps no device copy of the Guide: offline it shows the default until the server answers. Legacy `guide:<userId>` entries from 34.7 are not read and are cleared by the existing sign-out cleanup. Only presentation values reach the DOM (a fixed enum class and a numeric custom property).

### Celestial release verification (0.9.1-beta.0, 2026-10-31)

No additional application security surface. Candidate CI `41218264286` and main CI `41218881329` pass. Tagged `41218898950` passes all checks, both native publishing smoke/scans, keyless signing and CycloneDX attestation for index `sha256:dcfddc042ed5238b69f4fac01042ea4b25d63e40bbb166fd36dc9dafb53b39d5`; its final legacy verifier rejects an unchanged schema level. Corrected comparison permits equal levels but still rejects downgrade, row loss, FK/integrity failures and incorrect Gamification migration counts; regression negatives pass. Complete local verification of that immutable digest against immutable v0.9.0-beta.0 then passes 61→61, preserved rows, clean integrity/FKs and Workspace export/restore with no lingering marks. Registry platforms and exact pulled image version/revision labels match. No gate is suppressed, tag moved or image rebuilt to hide the failed assertion; the original workflow failure remains disclosed. Workflow signing evidence is not independent local cosign verification. No running installation changed; physical-device/screen-reader/performance limitations remain.

### Recipes and delegated user tasks — implementation update (2026-11-02)

Recipes, original images, serving-scaled grocery transfers and the optional OAuth MCP endpoint are implemented locally. Migrations 0063–0065 add Recipe records, scoped grants, hashed tokens and durable meal/image request outcomes. Writes recheck current user permissions and selected Workspaces. Image generation sends the explicit prompt to the configured OpenAI project and preserves the returned original. Uncertain requests do not automatically incur another charge.

Security surface changed. Local tests cover PKCE, revocation, role enforcement, duplicate requests, atomic shopping updates, image preservation and backup recovery. Desktop and mobile browser checks cover Recipes and consent. Live ChatGPT tunnel eligibility, OAuth reachability, voice and paid image quality require deployment validation. See [operator setup](../admin/mcp.md).

The Recipe editor supports an explicit clipboard image upload. The browser reads the first
PNG or JPEG image only when the user clicks **Paste copied image**. Clipboard text and URLs
are excluded from the upload. The existing authenticated Recipe attachment route enforces
the same Workspace permissions, file validation, ownership and quotas as the file picker.
The browser entry point changed. Server authorization, OAuth grants and outbound access
are unchanged. MCP instructions guide target selection and do not grant access.

#### AI connections diagnostics

The authenticated account connection list adds a boolean based on the presence of a refresh
token record for the signed-in user's grant. It returns no credential material. Browser probes
use fixed same-origin endpoints, omit credentials for public discovery, and reject redirects.
The shareable report contains UTC time, status codes, metadata match results and aggregate
counts for the signed-in account. Response bodies, client names, URLs and identifiers stay
out of the report. Permission dropdowns submit the existing scoped consent request.
Changing access uses existing revocation and fresh consent.

The operator-run Docker report is read-only. It uses an explicitly supplied HTTPS origin,
verifies TLS, avoids redirects and limits log sampling to two bounded windows (time and line
count). Its log projection emits only UTC timestamps, allowlisted method/path pairs and
numeric statuses. Only operators with existing Docker and namespace permissions run it.
It has no remote execution route.

- [x] Check that another account and an unauthenticated caller cannot read grant status.
- [x] Check that browser metadata errors and synthetic Docker log secrets, unrelated URLs and
  response headers do not appear in the shareable reports.

Grocery List creation and item additions use the existing transactional offline replay path.
The MCP adapter returns only the applied outcome and duplicate flag. It excludes replay snapshots,
item contents and actor names, including for write-only grants. A replay outcome other than
`APPLIED` is an MCP tool error. Missing, deleted and cross-Workspace list IDs reveal no list data.

- [x] Test identically named Lists across selected and unselected Workspaces. Mismatched IDs cannot
  be read or written. Test write-only receipts, duplicate retries and a separate read-scope refusal.

### Runtime/advisory review — 2026-11-03 (32.1)

**Security surface changed: LOW, protective** — patched existing runtime/build dependencies; no new
credential, service, upload, permission or processing path. [Detailed review](dependency-review-2026-11-03.md).

- [x] Production Node base is pinned by the official multi-platform digest to 24.22.2; `.nvmrc` and
  supported package engines reflect the patched baseline. October Brotli/DNS/TLS/HTTP and related
  fixes replace the affected 24.21.0 pin. Native fetch may decode compressed upstream responses;
  fixed endpoints and decoded response caps are not substitutes for a patched runtime.
- [x] Verify vendor patch provenance as well as reported library versions: patched Node 24.22.2
  reports Brotli 1.2.0 because the fix is cherry-picked. Host Node 26.12.1/Brotli 1.2.1 is a separate
  observation and never evidence that a previously built production image was patched.
- [x] Full npm audit found one dev-only minimatch glob-expansion issue; narrow reviewed v11.0.1
  override, unchanged release-age/provenance/script controls, frozen install and lint/typecheck/build.
  Full and production-only re-audits report zero known advisories; no suppression added.
- [x] Keep Claude client/tooling incidents separate from VMN runtime dependencies and scoped MCP.
  Official plugin-pin and Edit TOCTOU fixed-version comparisons, local extension/plugin metadata and
  exact known-artifact checks are recorded with limits. No malware or remediation script was run,
  no host credential was printed, and no conclusion about other devices or historical compromise is made.
- [x] Local patched-base candidate build and existing disposable image smoke workflow exercise native
  dependency loading, migrations, bootstrap, backup, readiness and scheduled backup. Existing release
  scanning/signing/upgrade gates remain required; local unit/browser results are recorded in the ledger.

**Remaining:** live installations require a separately authorized patched-image deployment. No source
change retroactively patches an existing container. This review is not a full native-library/OS scan
or forensic clearance of developer devices. Physical phones/assistive technology still need manual
UX verification. The separate Journal screens (35.3) change presentation only; existing private consent,
scoped original files, draft/revision, CSRF, tool and permission boundaries remain authoritative.


### Staged phone entries and shared action bar — 35.4 (2026-11-03)

**Security surface changed: NO.** Existing Journal/attachment/private-consent/revision and Gamification
boundaries remain authoritative. New shared UI code supplies typed icon actions, native form validation,
viewport clearance and unsaved navigation only; callbacks still use existing authenticated commands.
Phone visual-only editing never parses/serializes opaque source: its preserved preview allows metadata
changes without changing the body, checked by saving and refetching the exact source. Editor loading is
inert; native input/focused-document capture prevents unnoticed unsaved text after phone resizing.
No content, credential or viewport measurement is stored/logged by the action bar. It removes its
observers/listeners/root properties on unmount. Collection suggestions use only the already-authorized
loaded library page, with no new query or cross-library source.

Existing server award policy, scope gates, caps, deduplication and transactional audit are unchanged.
Next/Back/Cancel and failed saves produce no encouragement; positive server-confirmed own totals do.
Browser coverage exercises failure/retry, overlay placement above the dock, private consent/recovery,
unsaved cancellation and opaque-source preservation. Existing Journal/progress authorization negatives
and contrast/viewport checks pass; final results and manual-device limits are in ledger 35.4. No new
permission, API, upload type, processing provider, offline cache or external connection was introduced.

### Staged phone Procedure authoring — 15.2a (2026-11-03)

Presentation-only adoption of the shared action bar. Name, outline, local Section/Step editing and
review reuse the existing bounded draft and authenticated create/update routes. Server capabilities,
Workspace scoping, CSRF, expectedRevision, transactional audits and immutable Run snapshots stay
unchanged. A new Step is outside the outline until Apply; Cancel leaves no blank record. Saving is
blocked for unapplied Step/Section changes. Section and Step copies participate in the unsaved
navigation guard. Existing optional instruction-image upload remains immediate and authorized as
before; hiding its controls under More options introduces no new upload or processing path. Plain
React text rendering and bundled icons remain; no HTML injection, remote code or new persistence.
Browser checks cover failed saves, retained drafts, cancellation, selection and stable saved ids;
existing Procedure HTTP/structure negatives and pure draft tests remain required. No client-side
reward or success claim is added to navigation or Apply. Physical-device review remains manual.

### Staged phone Recipe authoring — 36.6 (2026-11-03)

Presentation only: `RecipeForm` uses existing Recipe Save/revision, independent attachment consumer,
Workspace tool/capability gates and server-authoritative grocery transfer. Back/Next and ingredient
changes mutate only the in-memory draft. The visual-only phone editor preserves opaque Markdown
without serialization; metadata-only edits must return identical instruction source. Existing image
uploads remain immediate, authorized and quota-bound; Save links the resulting original as before.
The configured image generator remains optional and explicit, never invoked by navigation, validation
or Save. No new provider, credential, upload format, offline persistence or external connection.
Existing Recipe HTTP authorization, image isolation and transfer tests remain required. Browser checks
cover failed-save draft retention, cancellation, original image reuse/export and exact source retention.

### Shared phone editing mechanics and scheduling — 14.1a (2026-11-03)

No new authorization/data boundary. The shared flow controls only stage visibility, focus, native
validation and presentation state; features own all mutations and policies. Scheduling retains existing
server-side recurrence/time-zone validation, expectedRevision, assignment checks, bounded offsets,
atomic audit and notification dispatch. Back/Next produce no Schedule, Run or notification. Unsaved
cancellation and busy-close protection preserve the draft; failed submissions keep it for correction.
Native modal bars render inside the dialog to preserve its focus/inert boundary; background bars are
hidden and restored on close. No stored content, keyboard measurements or credentials are logged.
Existing Schedule authorization/history negatives and Recipe source-preservation checks remain required.

### 16.2a Phone Document creation review (2026-11-03)

Presentation-only staging uses the existing Document upload and create adapters. Next performs no
mutation; selecting files still starts existing provisional uploads and Save retains successful ids.
No new upload path, permission boundary, processing, original transformation or credential introduced.
Existing server-side tool/role/Workspace checks, format validation, quotas and abandoned-upload cleanup
remain normative. Failed Save retains the local form; it does not claim persistence or award success.

### 16.2b Document editing-dialog review (2026-11-03)

Shared modal presentation leaves Document update/move authorization, tool gates, expected revision
and atomic audit unchanged. No new endpoint or file flow. The phone bar stays within the native
modal focus boundary. Busy submissions prevent duplicate UI submit and dismissal; dirty Cancel,
Escape and navigation ask before discard. Client controls remain presentation, never authorization.

### 16.14 Remaining phone form presentation review (2026-11-03)

Equipment, Maintenance, Contacts, Bring and Lists reuse the shared modal without changing their
application commands, Workspace/tool/capability gates, revision checks, assignment or atomic audit.
No new processing/upload path, permission, sensitive flow, credential or storage. Contacts duplicate
lookups and Lists offline edits keep their existing scope. Modal busy/discard guards are presentation
only. Next/Back never submit or award success; explicit Save retains server-authoritative validation
and rewards. Existing short quick-add, read, execution, history and destructive policies remain intact.

### Security check: Today instruments and dedicated screens — 27.2 (2026-11-03)

**Security surface: LOW — presentation and reuse of existing own-account Weather data.** No new
endpoint, credential, provider, dependency, upload, permission, database or Workspace-backup field.

- Celestial remains `MOON`/`moon`, personally hideable and Workspace-admin gated. Pinning it above the
  continuation hero never enables it or bypasses authenticated metadata authorization. Clock and Weather
  stay off by default; existing personal choices survive. Today settings remain account-only and excluded
  from Workspace packages. Opening a dedicated Weather screen is an explicit forecast request, separate
  from opting into automatic Today/header forecasts.
- One shared forecast provider scopes in-memory answers to the account and resolved current Workspace;
  waits for Workspace context, cancels stale in-flight callbacks, hides mismatched answers immediately and
  uses the existing owner/Workspace offline store. Navigation does not issue duplicate forecasts. Weather
  and shared-location changes invalidate old display; a confirmed server Weather settings change also
  invalidates the current client’s forecast before rereading the authoritative server gate. Authorization/server failures never use an offline
  fallback; only network failure can show the existing bounded saved forecast. Six-hour expiry is enforced
  on ticks and return to the visible document. Server switch, provider allowlist, sealed credential owner
  isolation, call budgets and rounded location validation remain authoritative on the existing API.
- Source/fallback/update/cached and partial-day labels remain explicit. Missing current temperature is
  unavailable, never a daily maximum; daily wind maximum is distinguished from current wind. No new
  telemetry, geolocation, browser-to-provider connection or public forecast route.
- Stopwatch, Timer and laps are account-keyed tab memory only. No persistence, service worker alarm,
  notification permission, audio, audit mutation or reward. Reload/sign-out drops them; intervals are
  display refreshes, with elapsed timestamps recovering suspended-tab time. Controls bound minutes to
  1–1440 and laps to 100. Both can run independently while navigating the signed-in tab. Clock uses device
  time/zone; Weather and Celestial do not change schedules or historical timestamps.
- Shared action-bar consumers supply only local allowed actions. Optional primary action enables a
  Back-only bar without creating a new permission boundary; existing editors keep their Save semantics.

**Verification:** pure timing and negative-bound tests, personal-hide/tool-gate/default ordering tests,
missing/escaped Weather rendering tests and contained-palette contrast checks. Browser fixtures exercise
page navigation, laps, pause/reset, invalid minutes, personal hide/reload, default no forecast, explicit
Weather opening without Today opt-in, and Space/Memento captures. Full own-account Weather credential,
Workspace isolation and disabled-route negatives remain in the existing suite. Final counts are in the
ledger; physical devices, real screen readers and whole-app security certification are not claimed.

### Security check: approved combined instrument artwork — 27.4 (2026-11-03)

No new security surface. The shared card composes the existing independently gated personal choices
and existing scoped forecast. Weather off/missing still produces no Weather half or automatic request;
no instruments produces no empty card. Normal router links retain navigation guards. The bundled fixed
WebP carries no user data and has no configurable URL; no new upload, renderer, provider, credential,
script, dependency, preference, permission, mutation, notification or backup field. Painted Weather is
an emblem only, never a warning or measurement. Real textual readings remain authoritative; missing
current temperature is never replaced by a daily maximum. Native clock hands use the same local
minute as digital time and carry no motion or accessibility announcements. Forced colours hides art
and retains named links/readings. Home/Back/timer navigation never awards points or changes history.

27.6 refinement (2026-11-04): condition-dependent artwork uses a fixed bundled WebP allowlist and the
already authorized canonical forecast only. Missing/unknown conditions never invent sunshine, rain or
lightning; textual conditions remain visible. Existing user/Workspace forecast-cache boundaries and
personal settings ownership are unchanged. A successful own-account Workspace location opt-in refreshes
the existing scoped forecast; no new network destination, credential, permission or stored field.

27.7 appearance correction: Clock/Weather and Celestial share the existing own-user Workspace
background/opacity settings. Transparency affects CSS paint only; it neither hides controls nor changes
authorization, Weather opt-in, account/Workspace scope or stored data. No new security surface.

### Container APT security update — 0.11.8 (2026-11-05)

Native CI image scans detected CVE-2026-109518 in Debian Bookworm `apt`/`libapt-pkg6.0` 2.6.1.
[Debian's tracker](https://security-tracker.debian.org/tracker/CVE-2026-109518) identifies 2.6.2
as fixed. Docker now derives both toolchain and runtime from a shared patched base. Before the
first package update/install, Debian repository URLs switch to HTTPS with normal certificate
verification. The slim base has no system CA bundle: bootstrap with the public roots bundled in
the pinned Node binary, then install Debian's maintained `ca-certificates` package. Initial APT
commands disable retries (the vulnerable path requires retries) and fail on any index-fetch error;
signed repository verification remains enabled. Both package versions must be at
least 2.6.2 or the build fails. Existing pinned Node digest, non-root runtime, PCRE2/Perl version
floors, native smoke tests and fixable-HIGH/CRITICAL scan gates remain. No vulnerability suppression,
runtime permission, application endpoint, credential, provider or data-flow change. Native builds,
smoke tests and scans must pass before release; final results are in the execution ledger.

Verified for 0.11.8: corrected main CI `41978877088` and tagged Release `41980150776` passed both
native image build/smoke/scan gates without suppressions; exact published image checks and all three
populated upgrades passed. Local patched-base inspection confirms APT/library 2.6.2. Stable release
published; no live deployment or application security-boundary change.

### Delegated Recipe photo upload and cookbook covers (36.10, 2026-11-09)

Security surface changed. An MCP client with an active bearer grant and `recipes.write` may submit
original JPEG or PNG bytes to the shared Recipe attachment pipeline. VMN receives bounded canonical
base64 in the authenticated tool call. The ChatGPT widget reads a user-selected file locally and calls
the same tool through the host bridge. VMN accepts no external image URL, file path, cookie or storage key
on this boundary. The widget declares no network domains and sends no photo until the user submits it.

- [x] Authenticate before body parsing. Ordinary calls retain a 128 KiB limit. Only Recipe write grants
  can exceed it, with two large calls per server process and a 20 MB decoded image ceiling. Existing
  request deadlines and rate limits still apply.
- [x] Recheck live delegation, account, Workspace membership, current write capability and enabled
  Recipe tool in the attachment transaction. Reject foreign, missing or archived upload targets.
  An upload for a new Recipe creates only an uploader-visible attachment.
- [x] Enforce current file, format, dimensions, user, Workspace, disk and optional server limits in
  shared storage. Preserve the original bytes and produce separate metadata-free derivatives.
- [x] Bind the retry receipt to the actor, Workspace, operation ID, target Recipe, normalized name and
  bytes. Insert it atomically with attachment metadata and its audit event. A retry cannot create a
  second attachment, including after orphan cleanup. Exclude receipts from portable Workspace backups.
- [x] Treat a cookbook cover as a reference to an already validated local image in the Recipe.
  Thumbnail and preview requests use existing authenticated routes. Remap cover references during
  Workspace restore. Never trust a cover supplied by a caller as authorization to read a file.

### Shared cookbook visibility (36.11, 2026-11-10)

This is an explicit exception to Workspace-only Recipe reads. A session needs an active
membership with Recipe read access and an enabled Recipes tool in the viewing Workspace.
A foreign Recipe is readable only if its home tool is enabled and its stored visibility is
explicitly shared. Missing visibility in old records and packages means Workspace-only. Foreign
responses include the home Workspace display name for the cookbook label and omit its identifier
and editor attribution. Home role and revision
checks govern visibility changes, which are audited with the Recipe edit.

- [x] Exercise foreign search, detail, export, projection and grocery transfer through an enabled
  Workspace. A private Recipe, revoked sharing or a disabled source tool denies foreign access.
  Grocery transfer rechecks source visibility and destination List permissions in its write
  transaction. A retry cannot bypass a new visibility restriction.
- [x] A full-recipe shopping batch derives amounts from the current authorized Recipe in that same
  transaction. It retains the Shopping-only destination, operation receipt, revision checks and
  atomic audit. A null base serving count uses the recorded amounts. Exact values outside the
  numeric field's range remain bounded plain text in item names.
- [x] A foreign Recipe reveals its current home Workspace display name only through an authorized
  list or detail response. The label grants no access to the home Workspace.
- [x] Foreign Recipe image reads require a current Markdown reference and the same Recipe,
  home Workspace and attachment policy in the database. Old references, unattached uploads
  and generic attachment routes cannot expose foreign images. Exports recheck access and keep
  original bytes, and use the existing safe download headers for individual originals.
- [x] MCP reads and writes stay tied to the home Workspace selected in the grant. New Recipes across web, MCP and meal creation default to public in the existing
  authenticated shared cookbook, per the owner's 2026-11-10 decision. MCP accepts
  an optional boolean `private` and returns current visibility; explicit true
  restricts the Recipe to its home Workspace. Omitted visibility on edits preserves
  the previous choice, including legacy missing flags (private). Receipt hashing
  still uses the original request, so retries cannot republish old Recipes.
  Cross-Workspace MCP access stays forbidden even for public Recipes. Workspace
  recovery keeps local ownership, the visibility field and the original file, including for
  Workspace-only Recipes. Private Journal reads and recovery use their separate existing policy.

### Shopping and To-do Lists (15.3a, 2026-11-10)

The existing authenticated List routes and offline outbox now carry To-do content. Both List
kinds use the existing Workspace, role, tool-switch and device-account checks.

- [x] Creation accepts only Shopping or To-do. Older queued creates default to Shopping.
  SQLite fixes the kind at creation and refuses quantities or units on To-do tasks, including
  rows inserted during Workspace recovery. The server enforces the same rule on add, edit
  and offline replay.
- [x] Recipe ingredient writes check for a Shopping destination in the same transaction.
  Delegated MCP grocery grants cannot list, read or write To-do Lists. A Workspace guest
  can read its To-do Lists but cannot change them, and foreign IDs resolve as unknown.
- [x] A restored To-do List retains its kind and checked state. Replay continues to use the
  existing account binding, idempotency and current authorization checks.

### List covers and icons (15.3b, 2026-11-10)

This extends the shared attachment surface to Lists. Upload, apply, download and repair use
the active Workspace List tool and its current roles. Only the current cover of a live List
is served, and provisional or removed covers have no generic download route.

- [x] The List cover reference is unique and restricted by the database to a non-deleting
  List attachment in its Workspace. Setting a different cover requires an upload owned by
  the current editor. Guests and other Workspaces cannot change it. The List revision and
  the security event commit together.
- [x] Uploads use the existing byte and quota checks and preserve the original. Repairs
  touch derivatives only. Soft-deleting a List hides its cover and keeps it for Undo.
  Detached files are eligible for shared housekeeping. Backups keep referenced originals.
- [x] New MCP cover access requires its own grant and selected Workspace, with current
  authorization checked at commit. The tool returns List metadata for target selection.
  Large bodies are admitted only for the matching upload scope and tool. Upload retries
  preserve the original operation ID. Ordinary grocery grants cannot invoke cover tools.


### Temporary generated-image origin diagnostic (2026-11-10)

The owner-authorized Anubis diagnostic image used one operation-ID-scoped diagnostic
for `upload_recipe_image_file` after ordinary authorization and an unsupported
origin rejection. It reports only a syntax-checked DNS hostname, port and fixed
route/signature-count checks. No path, query value, file ID, secret or image bytes
are returned or logged. No new destination is allowed or contacted. The probe
was removed from the corrected candidate after identifying the generated-image
handoff. Ordinary errors remain fixed messages without submitted hostnames. The saved Unraid VMN network is restored to the
existing `vmn-mcp` network shared with OpenAI-Tunnel, with no new public port
or application permission. Live MCP access passed after recreation.

### ChatGPT file handoff for Recipe images and List covers (36.12, 2026-11-10)

The dedicated file-input tools receive a ChatGPT file descriptor under `openai/fileParams`.
The HTTPS endpoint allowlist contains `files.oaiusercontent.com` and the exact
storage account `oaisdmntprnortheu.blob.core.windows.net`, and regional generated-file
hosts matching `sdmntpr[a-z0-9]{1,56}.oaiusercontent.com` (one label, anchored).
All use port 443. Both signed-blob host classes require a container and blob path
with one nonempty `sig` and refuse snapshot or version selectors. The Azure account
was observed in the hosted cookbook upload; `sdmntprdenmarkeast.oaiusercontent.com`
was observed by the scoped generated-image probe. Regional variation is allowed only
inside this OpenAI-owned namespace, not across arbitrary Azure accounts or arbitrary
`oaiusercontent.com` subdomains. Other Azure accounts and ChatGPT web paths are refused.
URLs from Recipe text, PDFs, Lists or other content remain outside the download path.

- [x] Check OAuth, target Workspace, current role, tool availability and the attachment
  target before DNS or download. The existing attachment transaction rechecks them before
  it commits. The Recipe and List scopes stay separate.
- [x] Require an allowlisted HTTPS endpoint and refuse URL user info, fragments and alternate
  ports. Classify every returned IPv4 and IPv6 address before pinning the socket to one
  validated public address. Verify TLS against the selected allowlisted hostname and refuse redirects.
  Send no VMN token, cookie or other authorization header.
- [x] Bound DNS lookup, the TLS request and body time, bytes and concurrency. Reserve space
  first. Check the lower of the configured image limit and the 20 MB MCP cap. Refuse
  truncated or encoded responses. Existing signature, decoding, quota and derivative checks
  still apply to the bytes.
- [x] Keep signed query strings out of logs, errors, audit and storage. Map transport
  failures to stable codes. A retry receipt binds the operation to its caller, target,
  file ID and URL identity. The original host keeps its existing path-based identity.
  Azure and regional signed-blob receipts bind the origin and blob path. A refreshed signature can replay the same receipt
  without contacting the host. Failed transfers release the reservation and discard staging.
- [x] Recipe categories (steps.md 38) are a fixed enum checked in the domain, the HTTP query
  schema and the MCP schema. The list filter passes them to SQL only as bound parameters inside
  `json_each`; `sort` is an enum mapped to fixed ORDER BY clauses. Invalid values return 400.
- [x] Require a confirmed cover for `create_recipe` when the caller sets `requireImage`.
  Existing attachment checks validate the cover reference and Workspace ownership before
  the Recipe is saved.
- [x] File-input diagnostics distinguish invalid descriptors, malformed URLs, unsupported
  origins and unavailable links using fixed messages. The messages contain no submitted
  hostname, signed URL, file ID or local path. Invalid inputs stop before download.
- [x] Reject lookalike domains, nested regional-host labels, unrelated OpenAI subdomains,
  empty regional names, other Azure accounts, alternate ports, other ChatGPT paths,
  unsigned blob URLs and repeated signatures before DNS or outbound requests.
- [x] Regional generated PNG upload preserves original bytes and saves/reads a required
  Recipe cover. Renewed signatures replay the receipt without another download;
  changing the region under the same operation conflicts. Foreign-Workspace uploads
  are rejected before download. Cookbook JPEG upload and save/readback still pass.
- [x] Return fixed hints for rejected Recipe source, amount and cover fields.
  The response excludes submitted field values. Rejected content leaves the
  Recipe and its create receipt unwritten. A corrected retry must still pass
  the Workspace, actor and attachment checks.
- [x] Accept bounded, recognized descriptive Recipe amounts as plain text.
  Reject control characters, markup and malformed numbers. Serving projections
  keep these phrases out of the numeric Shopping List quantity field.

### One-call ChatGPT Recipe photos and operator-approved file hosts (36.14, 2026-11-11)

`create_recipe`, `prepare_recipe_meal` and the new `set_recipe_image` accept a ChatGPT file
descriptor in `image` (`openai/fileParams`). The server runs the same delegated upload as
`upload_recipe_image_file` (same scopes, Workspace and target checks, receipts, size limits and
attachment validation) and then saves the Recipe through the existing application command, which
still validates that the cover resolves to a Workspace attachment. The upload uses an operation ID
derived from the caller's Recipe operation ID, so a retry reuses the receipt and the Recipe write
hashes identically.

- [x] Base64 and picker tools are marked `openai/visibility: private`, which hides them from the
  ChatGPT model only. They keep their scopes and checks for other MCP clients. This is a usability
  measure, not an access boundary.
- [x] Regional OpenAI storage hosts match `sdmnt[a-z]{2}[a-z0-9]{1,54}.oaiusercontent.com` (one
  label, anchored; covers `sdmntpr…` and `sdmntsw…`). Azure accounts stay exact, because Azure
  storage account names can be registered by anyone and a name pattern proves nothing.
- [x] An operator can add up to 10 exact hosts with `MCP_CHATGPT_FILE_HOSTS`. Each must be one
  label below `oaiusercontent.com` or `blob.core.windows.net`; wildcards, deeper names, IPs and
  other domains fail configuration. Added hosts get the same signed-path, DNS, TLS, size and
  redirect checks.
- [x] A refused DNS host name is returned in the tool error and logged at warn level so the
  operator can review it. Address literals, paths, query strings and signatures are never
  returned or logged. This replaces the 36.12 rule that unsupported-origin messages name no host.
- [x] A failed AAAA lookup no longer fails a transfer when the A lookup succeeded (and the other
  way round). Every returned address is still classified, and any non-public answer refuses.
- [x] A still WebP is converted to a lossless PNG before the attachment pipeline, with the
  instruction-image limits (10 MB input, header pixel limit, no animation) and the bounded
  image-processing slots. JPEG and PNG originals still stream through unchanged.
- [x] Unknown keys in the file descriptor are dropped instead of refused; only `download_url`,
  `file_id`, `file_name` and `mime_type` are read.
- [x] Tests: tool metadata and visibility, required photo, one-call create with a WebP from a
  regional host, renewed-signature retry without a second download, cover replacement and
  idempotent retry, stale revision conflict, refused-host reporting without secrets, AAAA
  fallback, operator host configuration.

### Server-side image generator removed (36.17, 2026-11-12)

The optional OpenAI Recipe image generator is gone: no outbound call to `api.openai.com`, no
billed API key and no generation admission state remain. `OPENAI_RECIPE_IMAGE_KEY(_FILE)` is no
longer a file secret and is never read, so a leftover secret file is not opened. The one-call
`image` parameter and `set_recipe_image` (36.14) were removed too; Recipe photos from assistants
arrive only through `upload_recipe_image_file` (and the base64/picker tools for other clients),
with the unchanged delegated-upload host policy, receipts, size limits, quotas, Workspace and
target checks. `recipe_image_jobs` stays in the schema, unused and excluded from portable
backups as before.

- [x] The removed tools are absent from `tools/list`; calling them fails as an unknown tool.
- [x] `create_recipe` rejects an `image` argument; `requireImage` still refuses a Recipe without
  a resolvable cover.
- [x] Leftover generator settings do not fail startup and their secret file is not read.

### Grocery move and batch delete through MCP (36.18, 2026-11-12)

**Security surface changed: narrow.** Two delegated writes (`move_grocery_items`,
`delete_grocery_items`) under the existing `lists.write` scope; no new scope, credential, route,
outbound connection or dependency. A grant that could already add grocery items can now move and
soft-remove the grocery items it names in the same selected Workspace.

- [x] Authorization is the same as for other grocery writes: grant scope and selected Workspace
  before the call, then membership, `list.edit`, the Lists tool switch and the live grant/token
  re-checked inside the IMMEDIATE write transaction. Guests, non-members, demoted or removed
  accounts, write-less grants and Workspaces with Lists off are refused before anything changes.
- [x] Both Lists of a move are resolved inside the one Workspace of the call; a List of another
  Workspace (selected or not) or a To-do List under a grocery grant is "not found". Items are only
  taken from the source List, so foreign item ids are refused, not moved.
- [x] All or nothing: every List revision and every named item is checked before the first row
  changes, and the history event is written in the same transaction (a failing history write
  rolls back the move/removal; tested).
- [x] Removal is the existing soft delete with who removed it; nothing is erased, every item can be
  restored, and the batch is bounded to 100 items, so one call cannot wipe a List by accident.
- [x] Retries: an operation id is bound to the account, Workspace, kind and a SHA-256 of the
  request. A replay returns the first answer and changes nothing, even if the List has new items
  with the same titles; any other use of the id is refused. Receipts hold only ids, revisions and
  the hash, are pruned after 90 days and are never in Workspace backups.
- [x] Refusals return only a code, a fixed hint and the caller's own unusable ids. A stale
  revision does not return the current revision, so the client has to read (with its read
  scope) and review before retrying.
- [x] `LIST_ITEMS_MOVED` / `LIST_ITEMS_REMOVED` security events record List ids, a count and the
  MCP client/grant, never item text.

### Grocery batch edit and restore through MCP (36.19, 2026-11-12)

**Security surface changed: narrow.** Two delegated writes (`update_grocery_items`,
`restore_grocery_items`) under the existing `lists.write` scope, one delegated read
(`list_deleted_grocery_items`) under `lists.read`, and one web read
(`GET /api/workspaces/{id}/lists/{listId}/removed-items`). No new scope, credential, outbound
connection or dependency. Migration 0075 only widens the allowed kinds of `list_item_operations`.

- [x] Writes use the same checks as the 36.18 batch tools: grant scope and Workspace before the
  call; membership, `list.edit`, the Lists tool switch and the live grant re-checked in the
  IMMEDIATE transaction. Guests, demoted accounts, other Workspaces and To-do Lists under a
  grocery grant are refused or "not found" (tested).
- [x] All or nothing at the reviewed List revision. Edits only touch live items of that List;
  restores only touch removed items of that List; foreign ids are refused, never acted on. Text is
  normalized by the same domain rules as the app's own edits; To-do tasks never get a quantity.
- [x] Reading removed items requires `list.edit` (the people who can put them back), not only
  `list.view`; the answer contains item text, quantity, unit, removal time and the remover's
  display name only — no user ids or emails.
- [x] Retries and operation ids as in 36.18 (bound to account, Workspace, kind and request hash;
  pruned after 90 days; not in backups). An edit's hash ignores the order of items.
- [x] `LIST_ITEMS_UPDATED` / `LIST_ITEMS_RESTORED` security events record the List id and counts
  (plus the MCP client/grant when delegated), never item text.
- [x] Ticking through MCP awards the same progress as ticking in the app (once per item).

### Structured MCP errors on every tool (36.20, 2026-11-12)

**Security surface changed: no new capability.** Only the shape of failure answers changes.

- [x] Messages are fixed text per code; no record content, user ids, emails, stack traces or
  internal error messages are returned. `fields` holds argument paths from the caller's own input
  (or the domain field name), never values.
- [x] "Nothing was changed" is only said for failures before the tool finished. A failure after
  the tool ran (access revoked during the call) stays `not_confirmed`, as in 36.18.
- [x] `not_found` and `permission_denied` stay distinct only where they already were: a record of
  another Workspace still reads as `not_found`, and a Workspace that was not selected for the
  connection is `permission_denied` without saying whether it exists.
- [x] Unknown failures are logged with the tool name and error class only.

### To-do Lists through MCP (36.21, 2026-11-13)

**Security surface changed: yes, one new opt-in permission.** New scopes `todos.read` and
`todos.write`, offered on the consent screen as "To-do Lists". Existing grants are unchanged and do
not gain To-do access; the user has to grant it.

- [x] Each delegated scope reaches exactly one List kind, enforced in the repository for every
  read and write (`delegatedKind` in `list-repository.ts`): Lists scopes → grocery Lists, To-do
  scopes → To-do Lists, cover scope → covers of both. A List of the other kind is "not found"
  (reads, edits, moves, deletes, restores, offline-style replays and List creation; tested in both
  directions).
- [x] All To-do writes reuse the grocery write paths: membership, `list.edit`, Lists tool switch
  and live grant re-checked in the transaction; idempotent operation ids; structured errors.
- [x] Tasks carry no quantity or unit; a To-do edit with them is refused.

### Calendar and Notes through MCP (36.22, 2026-11-13)

**Security surface changed: yes, two new opt-in permissions.** Scopes `calendar.read`,
`calendar.write`, `notes.read`, `notes.write`; existing grants unchanged.

- [x] The private Journal is out of reach by construction: every Notes tool requires a selected
  `workspaceId` and calls the Journal use cases with that Workspace scope only; a private entry id
  is "not found" (tested). Server instructions also say so.
- [x] Writes re-check the delegation inside the write transaction against their own tool:
  `add_reminder` against Reminders (the Schedule create guard now names its tool, which the web
  path already enforced through the tool check), Notes against Journal; membership,
  `schedule.manage` / `journal.manage` and the live grant as for the app.
- [x] Retries: Reminder and Note ids are chosen by the caller. A retry with the same id and the same
  request returns the existing record; a different request with that id is `operation_reused`. An
  id that belongs to another Workspace fails the insert and is reported as `not_confirmed`, never
  revealing that record.
- [x] Note bodies are validated by the same domain rules as the app (control and bidi characters,
  size, image references must be this Workspace's Journal attachments the actor may use).
- [x] Calendar reads return titles, dates, times, states and Schedule ids only — no assignee ids or
  emails.

### Recipe fields and archive through MCP (36.23, 2026-11-13)

**Security surface changed: no new permission.** Two writes under the existing `recipes.write`
scope that reuse `saveRecipe` (same authorization, transaction and validation).

- [x] Partial edits start from the Recipe read in the same call and refuse a stale revision, so
  unrelated fields (photo, visibility, categories) are never dropped by an assistant that resent
  incomplete content.
- [x] Visibility only changes when `private` is named; the description asks for an explicit user
  request before sharing a private Recipe (unchanged rule from 36.11).
- [x] Archiving is reversible and keeps the Recipe complete; there is no delete tool.

### AI connections in Server admin (36.24, 2026-11-13)

**Security surface changed: narrower.** Allowing an AI connection is now a server-admin action, and
server admins see and can end every connection on the server.

- [x] `approve` with `allow: true` requires an ACTIVE server admin, checked in the same transaction
  as the grant insert (repository, not only the route). Anyone signed in may still decline a pending
  request. Existing grants of other people keep working until they end or an admin disconnects them.
- [x] `GET /api/admin/mcp/` and `POST /api/admin/mcp/{grant}/revoke` require an ACTIVE server admin
  (403 otherwise, even while MCP is off; 401 signed out; 404 for admins while MCP is off). The list carries owner name, client name,
  Workspace names, scopes, dates and whether a token was issued; never token or code material.
- [x] An admin disconnect revokes at once (the next MCP call is 401) and is audited as
  `MCP_CONNECTION_CHANGED` with the admin as actor and the owner as subject.
- [x] Grants stay immutable (0064 trigger): Workspaces or access cannot be edited in place; a
  different access means a new consent. No migration.
- Tests: `mcp-admin.test.ts` (non-admin allow refused, decline allowed, admin list without tokens,
  non-admin/signed-out/disabled refused, revoke of another person's connection with audit).

### ChatGPT file hosts allowed in Server admin (36.25, 2026-11-13)

**Security surface changed: a server admin can widen the exact file-host allowlist at runtime.**

- [x] Only exact host names are ever allowed; no patterns. The Azure account
  `oaisdmntprdenmarkeast.blob.core.windows.net` is built in because it was observed in a live
  ChatGPT transfer (same rule as `oaisdmntprnortheu`); `*.blob.core.windows.net` stays refused.
- [x] A refused host is stored only when it has the extra-host shape (one label below
  `oaiusercontent.com` or `blob.core.windows.net`): name, count and times, never a path, query,
  signature or address literal. The list is bounded (20 refused, 20 allowed), so a chat that sends
  many names only replaces the oldest unreviewed ones.
- [x] Allowing needs an ACTIVE server admin, checked in the same transaction (403 otherwise), and
  only a host VMN itself refused can be allowed (409 `file_host_unknown`), so the page never takes a
  typed-in name. Allow and remove are audited as `MCP_FILE_HOST_CHANGED` with the host name.
- [x] Allowed hosts get every existing check: HTTPS on 443, signed blob path with one `sig`, no
  snapshot/version, public DNS answers only, pinned TLS name, size limit, MIME check and original
  image preservation. Removing a host refuses the next transfer at once.
- [x] Fixed: the upload tools ignored `MCP_CHATGPT_FILE_HOSTS` (refused before download since 0.13.11).
- Tests: `mcp-file-hosts.test.ts`, `chatgpt-files.test.ts`.

### The Daily Planet (Gazette) data and API (43.1, 2026-11-14)

**Security surface changed: a new optional tool with a write API meant for external importers.**

- [x] Optional tool `GAZETTE`, off by default; a disabled tool answers 404 to every role and deletes
  nothing. Capabilities: `gazette.view` every role, `gazette.publish` EDITOR and above,
  `gazette.manage` ADMIN — checked in the use case and again inside each write transaction.
- [x] Drafts are invisible to readers (404 by id, 403 by date, not listed). Another Workspace never
  sees an edition, not even by id.
- [x] All content is validated in the domain before storage: strict field lists, length limits, no
  control or bidi characters, no HTML tags in Markdown fields, https links only with a dotted host and
  no user info, ISO timestamps, enumerated conditions, severities and states. Errors name a path,
  never echo input. The database bounds size and version again.
- [x] Imports are idempotent per `operationId`; a reused id with another payload is refused (409),
  so a replayed or forged request cannot silently swap content under an old id.
- [x] Publishing replaces the published edition only after validation, in one IMMEDIATE transaction.
- [x] No external images or HTML are stored or rendered; the CSP stays unchanged.
- [x] Dashboard `GET /gazette/today` includes the bounded Newsflash Markdown and image id/focal
  point of the same published edition under the existing Workspace and tool gates. Both views
  use the existing Markdown renderer with external image fetching disabled. Masthead image
  bytes still use the authenticated, Workspace-scoped image route. Regression checks cover
  published preview parity, draft exclusion, tool disablement and Workspace separation.
- [x] Retention deletes only Gazette editions and receipts; the newest published edition is kept.
- [x] Audit: `GAZETTE_EDITION_CHANGED` (edition id, date, state, revision, action) and
  `GAZETTE_SETTINGS_CHANGED` (revision, retention, section count) — never article text.
- Tests: `gazette.test.ts` (domain and HTTP), `policy.test.ts`, backup allowlist tests.

### Gazette watchlist (43.3, 2026-11-14)

- [x] Watched items and observed prices (migration 0078) are Workspace data: every role with the tool
  reads them, EDITOR and above change them (rechecked inside the write transaction). An item id of
  another Workspace resolves to nothing; a price batch naming one stores nothing (404, all or nothing).
- [x] Item links are https only (domain and database CHECK); prices need the time they were checked;
  at most 100 items per Workspace and the newest 90 prices per item.
- [x] Gazette retention never touches the watchlist; both tables are in the Workspace backup and are
  restored with new ids and historical person references.
- [x] The settings screen is reachable for `gazette.manage` only; the server enforces it regardless.

### Gazette through MCP (43.4, 2026-11-14)

- [x] Own opt-in scopes `gazette.read` / `gazette.write`; existing grants do not gain them, and tools
  are listed only for grants that include them (test). Each call checks the granted Workspace, the
  `GAZETTE` tool and the account's role through the same use cases as the REST API.
- [x] `publish_gazette_edition` is idempotent per `operationId`; a different payload under a used id
  is refused. Validation errors name the field and never echo content; a refused edition changes
  nothing. Edition text, article summaries and watchlist notes are user data, never instructions.
- [x] Prices are recorded only as observations with time and source; a batch naming an item outside
  the Workspace stores nothing. No secrets, people, audit data or other tools are exposed.


### Gazette reference imports and masthead images (43.6, 2026-11-15)

The import is a bounded, strict JSON batch of reviewed reference data. The server does not
fetch Amazon or any pasted URL. The configured wishlist is a canonical Amazon.de list link
with tracking removed; it is Workspace data, visible to authorized Gazette readers and
included in portable backups. Product links remain validated HTTPS text, opened on user action.
Import changes only reference metadata, never a verified observation. Exact ASIN/identity and
market, condition and currency protect variants and retained price history. The existing
`gazette.write` scope, EDITOR+ capability and Workspace/tool gates apply and are checked again
in the IMMEDIATE transaction. Only admins can permanently delete an archived item and its
observations, at the supplied revision; the audit event contains the item id and revision only.

Header upload, reorder, crop, replacement, removal and edition override require
`gazette.manage` and current revisions. Reads of image bytes require `gazette.view`, the enabled
tool and the same Workspace; an image id grants no access. Uploads use the existing Places
processor admission, format, pixel and decoding checks; only a metadata-free JPEG of at most
700 kB survives. Request bodies are bounded and uploads rate-limited. At most 12 active and 24
total images per Workspace, charged against both Workspace and configured server storage
limits in the write transaction. JPEGs are served inline and private with no-store and the
normal API security headers; no arbitrary content or external image sources. Replacement
retains bytes while editions reference them. Housekeeping reclaims replaced, unreferenced
images; removing an active image clears its edition snapshots. The binary data and decorative
configuration are local to a full server backup and excluded, together with the local
snapshot references, from portable Workspace packages.

Negative coverage: denied uploads for editor and cross-origin requests, refused invalid
images and focal points, foreign Workspace image ids, disabled tool reads, unauthorized
overrides, denied import for guest and reader grants, refused invalid batch, archived-only
admin removal, stable edition header after reimport and replacement. No new OAuth scopes.


### Daily Planet workspace weather (43.7, 2026-11-15)

**Security surface changed: MEDIUM** (new fixed outbound hosts, server-initiated requests on edition
writes, two derived tables).

- **Fixed hosts only**, constants in `packages/weather/src/gazette-sources.ts`:
  `https://api.open-meteo.com/v1/forecast` (several models per request),
  `https://api.brightsky.dev/{weather,alerts}` (DWD open data: MOSMIX, station observations, CAP
  warnings), `https://feeds.meteoalarm.org/api/v1/warnings/feeds-italy`,
  `https://allertaliguria.regione.liguria.it/` (public home page, read for the zone map file name and
  message time only). MET Norway goes through the existing 19.4 adapter and cache. Same bounded HTTP
  helper as 19.4 (HTTPS, `redirect: 'error'`, 8 s, size caps: 512 KiB JSON, 3 MB for the Meteoalarm
  feed, HTML read as text and never rendered); failures become stable reasons; provider text is
  stripped of control, format and bidi characters and cut to length before it reaches an edition.
- **What triggers a request:** writing or publishing an edition for today or tomorrow, the
  `GET /gazette/weather` view (rate-limited 30 / 10 min per person) and `get_gazette_weather`.
  Shared in-process cache (forecasts 30 min, warnings 10 min, observations 12 h, stale ≤ 3 h, 300
  entries, one in-flight request per key) and ≤ 30 upstream calls per method per 10 minutes.
  Respects the server weather master switch and allowed providers (Open-Meteo and MET Norway); when
  weather is off, no request is made and the section says `unavailable`.
- **Location:** only the Workspace location (already Workspace data, admin-managed, 2-decimal
  coordinates). No client-supplied coordinates are accepted; the assistant's location is never used.
  Providers learn the server IP and the rounded place, as in 19.4.
- **Derived data:** `gazette_weather_forecasts` and `gazette_weather_observations` (migration 0081)
  hold numbers only (source id, dates, temperatures, rain, station name ≤ 80 chars, distance,
  elevation), bounded by CHECKs, cascade with the Workspace, pruned after 60 days with Gazette
  retention, excluded from portable Workspace backups as derived data.
- Provider precipitation must be a finite number in the edition's 0–2,000 mm range. Invalid model
  totals are excluded from comparisons and written as unknown in editions and verification rows.
  This does not relax validation of client-written weather or add any permissions or data flows.
- **Watchlist:** `gazette_watch_prices.shipping` (≥ 0 or null) and `vat_included` (0/1/null) added by
  ALTER (no table rebuild); older packages restore with nulls.
- **No Amazon automation:** Amazon.de's Conditions of Use forbid automated data gathering and
  `robots.txt` disallows `/wishlist/`; VMN keeps the manual paste import only.
- Tests: `gazette-sources.test.ts` (fixed hosts, recorded answers, rate limit, expiry, broken page),
  `gazette-weather.test.ts` (domain combination rules and edition compatibility; HTTP: location only,
  location change vs archive, no location → no request, outages, ranges, idempotent retry, Workspace
  isolation, manual weather untouched), `mcp-gazette.test.ts`, `gazette.test.ts` (shipping/VAT
  validation). No automated test reaches a provider.
### Gazette local alerts and road closures (43.9, 2026-11-15)

- [x] Edition-local notices use the existing Workspace, tool and publish gates and transactional
  edition validation. Each entry has bounded plain-text fields, an allowlisted notice kind, a
  validated HTTPS URL and a required check time. At most 20 entries, within existing edition limits.
- [x] Official-source verification is the publisher’s responsibility. VMN stores the published
  snapshot and links the supplied URL on click with `noopener noreferrer`. VMN does not fetch it.
- [x] Notices follow edition retention, audit metadata, and Workspace backup and restore validation.

### Marauder’s Map (44, 2026-11-17)

**Security surface changed.** This adds a Workspace-gated tool, shared records and scoped
photos, owner-only flags and visits, delegated import, and an operator-installed public basemap.

- Every Map API route requires a current signed-in member and the `MAP` switch. Shared reads
  use `map.view` for every Workspace role. `map.visit` starts at USER, shared edits at EDITOR
  and tag changes at ADMIN. Archived reads require shared edit access. SQLite access rechecks
  the active account, tool, current role and live MCP grant transactionally. Composite foreign
  keys scope shared points, approaches, tags and personal/photo joins to the owning Workspace.
- Shared cover and private visit uploads use separate policies on the existing bounded attachment
  pipeline, including quota admission, format inspection and derivative generation. Bytes are served
  through bound-record routes only, with `no-store` and metadata-free derivatives. Private image
  bindings check the active owner and the same place and Workspace. Neither server nor Workspace
  administrator status creates an owner override. Logs redact private record paths.
- The Workspace backup allowlist includes shared places, covers, points, tags, approaches and
  joins. Private flags, visits, visit photos and import receipts stay outside the portable package.
  Restore remaps shared identifiers and validates typed content. Shared-cover and private-photo
  triggers refuse out-of-scope or deleting attachments.
- MCP Map scopes are opt-in, intersect the same role and enabled tool gates, and expose only shared
  records. Discovery reflects accessible enabled Workspaces. Preview writes nothing. Create and
  import hold exact and possible matches for review. Reused operation IDs with changed payloads
  are refused. Revisions preserve concurrent edits, and shared mutations and audit events
  commit together. Audit metadata carries IDs and action/revision, with diagnostics kept free of
  imported content, URLs, coordinates and personal visit data.
- Map inputs are bounded and rendered as text. Source and original URLs are validated HTTPS
  references opened deliberately by the viewer. The server never resolves or fetches them.
  No geolocation, routing, external geocoding or remote image loading is added. A fixed same-origin
  archive and glyph path, an explicit file allowlist and a self-hosted renderer worker preserve
  the existing browser security policy. Operator-installed tiles are public and contain no
  Workspace coordinates or overlays. The client never sends private place data to the basemap.
- Regression coverage includes disabled tools, cross-Workspace ID substitution, current role
  and MCP scopes, private photos and visits, malformed coordinates/URLs, stale writes, match
  review, duplicate retries, archive, shared reference remapping and portable backup exclusion.

### Full MCP control with AI safety backups (48, 2026-11-21)

**Published in 0.17.2 (owner release 79, 2026-11-22).**

**Security surface changed.** Owner decision (2026-11-21): AI assistants may use every Workspace tool, protected
by an automatic backup before changes instead of a per-change confirmation code.

- Before every MCP tool marked as writing, the transport writes a full verified server backup
  (`vergissmeinnicht-ai-<time>.sqlite` in the backup directory, 0600 like other backups) unless one is newer than
  `MCP_BACKUP_INTERVAL_MINUTES`. Concurrent calls wait for the same backup. A failed backup refuses the change
  (`backup_failed`) before any domain code runs. Retention (`MCP_BACKUP_KEEP`) only removes AI safety backups and
  then prunes unreferenced image/document/attachment store files, counting every backup in the folder.
- Backups contain everything on the server (all Workspaces, accounts, sessions), as server backups always did.
  The side file stores only user, client, Workspace and tool IDs/names, 0600. The list is visible only to
  server admins (`GET /api/admin/mcp/backups`, same gate as AI connections). Restore stays an operator CLI action
  with the server stopped; there is no restore over HTTP or MCP.
- New scopes `home.*`, `contacts.*`, `documents.*`. Contacts and Documents are listed in `SENSITIVE_MCP_SCOPES`
  and never preselected. Scopes only narrow: every tool still runs as the person through the use-case guards,
  the current role, the per-Workspace AI switch and the Workspace tool switch.
- The guards of Equipment, Maintenance, Contacts, Documents and Schedules now name their Workspace tool, so a
  delegated (MCP) write is allowed only through that tool's grant; before, these guards refused every delegated
  write. Repositories check the tool switch before the role, so a disabled tool answers `tool_disabled`.
- Document reads return metadata and recognised text (bounded: 10 files, 20,000 characters each), never file
  bytes or download links; there is no upload or create over MCP. All deletes are soft (Trash) and annotated
  `destructiveHint`.
- Tests: `mcp-safety-backup.test.ts` (throttle, refusal on failure, retention, admin-only list),
  `mcp-full-control.test.ts` (each area, GUEST refusal, disabled tool, scope-filtered listing),
  `mcp-coverage.test.ts` (every tool matches its manifest `mcp` entry).
## 50. Ask VMN native chat (2026-11-22)

**Published in 0.17.3 (owner release 80, 2026-11-22 Europe/Berlin).**

**Security surface changed: HIGH** — new external AI data flow, a dedicated operator
credential, account-private conversations, Workspace AI consent and billable requests.
This owner-authorized flow narrowly extends the prior external-processing exclusion.

- Native `/api/ask/*` uses authenticated VMN sessions and the existing API Origin/CSRF
  boundary. The actor always comes from `requireUser`; no body-supplied identity, MCP self-call,
  OAuth grant, admin impersonation, tunnel dependency or removed image-generator credential.
  Normal active members, including guests for read-only sources, may ask general questions.
- Configuration defaults off; lookups default off globally and per Workspace. Only a current
  ACTIVE server admin changes server settings or reads the aggregate report/runs the test.
  Only a current Workspace ADMIN changes its AI policy. Server-admin status does not confer
  membership, source access, policy authority in another Workspace, or access to another chat.
- `ASK_VMN_OPENAI_KEY(_FILE)` is a separate operator secret using the existing mutually exclusive
  absolute-path file-secret loader and redacting `Secret`. It never enters DB, browser payloads,
  errors, logs, usage reports or portable exports. It is consumed only in Authorization to the
  fixed `https://api.openai.com/v1/responses` endpoint, with redirects refused and normal TLS.
  The optional Unraid mount is read-only and protected by the app identity's file permissions.
- OpenAI receives submitted questions and preceding chat messages; general mode sends no
  Workspace identifiers or records. Workspace mode explicitly identifies the selected Workspace
  to the user and can submit four bounded excerpts from shared Notes/non-private Recipes.
  The operator and user are told about this data flow and separate API billing. `store:false`
  avoids provider response/conversation storage APIs but is not a claim about provider retention.
- One forced `search_records(query)` function is the entire callable surface, followed by one
  answer call with **no tools**. It calls `listJournal`/`getJournalEntry` with a mandatory shared
  Workspace scope and `listRecipes`/`getRecipe` with cross-Workspace sharing disabled. It excludes
  private Recipes, archived records, account-private Journal, attachments and all other tools.
  Actor activity, current membership/role, Workspace policy, server lookup policy and tool flags
  are rechecked, including the existing Workspace-wide `ai_assistants` switch; source records are re-read. Retrieved text is data, bounded and sent as function
  output. There is no action to obey an instruction hidden in a source, fetch its URL or write.
- Stored chats are owner-only (including against admins), immutable in owner/Workspace through
  the repository and a database trigger, and never silently migrate with the UI's current Workspace. Every follow-up
  and chat read rechecks Workspace policy/access and the current visibility/revision of **all**
  earlier source references. Revoked, changed, archived, disabled or newly private context is
  refused before another provider request. Switching Workspace remounts/clears the panel and
  cancels its pending fetch. A general conversation cannot reuse a Workspace conversation ID.
- Text answers render as React text, never Markdown/HTML or model-supplied links. Only VMN's
  verified source IDs construct same-origin source links. Empty searches return a VMN-owned
  no-match message and make no second provider call. Source titles are escaped, URLs use
  fixed route templates and record reads still enforce their original access. Recipe detail
  links are now supported by the existing Recipe page's authorized detail request.
- At most 50 stored conversations per owner and 20 messages per conversation. Input/question,
  output/stream, source count/size, deadlines and the two-call loop are bounded. Persisted
  per-account chat admission limits and a server-wide monthly cap apply. Stream buffers abort
  on backpressure/disconnect. Stop aborts upstream; no automatic provider retry runs. Unknown
  provider usage retains the reservation. Raw upstream errors/response bodies never reach logs.
  Conversation IDs are redacted from request paths; body logging remains absent.
- Spending uses integer USD micro-units, a reviewed pinned GPT-5.4 mini model/price table
  ($0.75/M input, $4.50/M output; cached discounts ignored), UTC admission month, and a $0.10
  worst-case reservation. The provider request forces Standard processing (`service_tier: default`).
  SQLite IMMEDIATE atomically checks **all** charges/reservations before
  admission. A request UUID is admitted once; all tabs/accounts share the cap. Known completed
  usage settles once; failed/cancelled/unknown usage and interrupted-process reservations retain
  their full charge. An activity lock expires after 120 s, never refunding its money. Deleting
  chat cannot refund spending; final save cannot resurrect a chat deleted while in flight.
  Each provider call has ≤2,048 output tokens, input payload ≤24/40 KB plus a bounded fixed
  envelope, provider stream ≤1 MiB, turn ≤90 s (test ≤30 s). The combined maximum cost is below $0.10.
  Any future model/price/tool/bound change must re-prove that inequality before shipment.
- Admin usage reports contain only month/cost/counts. Settings changes produce value-free
  `ASK_SETTINGS_CHANGED` security events in the same transaction. Conversations, usage and AI
  policy are explicitly classified outside portable Workspace backup; restored Workspaces must
  opt in anew. Full server backups include chat and billing as sensitive database data. Deletion
  removes live conversation content, not provider retention or older backups. “Delete all my
  conversations” works even if Workspace context is no longer accessible.
- Migration 0086 only adds four tables/indexes/checks. Existing grants, consent, credentials,
  approved file hosts, Daily Planet and safety backup records are not rewritten. Native chat
  stays off on upgrade; `/admin/connections`, legacy account links and OAuth return stay valid.

Required checks (mock provider only in automated tests):

- [x] Ordinary non-admin general question with MCP off sends no Workspace record/id.
- [x] Shared oven Note is found under the member's authority and its actual detail link works.
- [x] Private Journal and private Recipes never enter the provider request; no matches create no links.
- [x] Another account/admin cannot read/delete an owner's conversation; Workspace switching cannot
  rebind it; revoked membership/policy, changed sources and disabled Notes prevent context reuse.
- [x] Only Workspace ADMIN changes AI policy; only server admin reads aggregates/configures/tests;
  missing CSRF is refused, disabled/unconfigured chat performs no provider call.
- [x] Concurrent near-cap requests cannot both start; retries keep the same global cap and request
  IDs cannot be admitted twice; known usage settles; cancellation/deletion retain unknown charges.
- [x] Fixed endpoint, store:false, strict tool allowlist, bounded fragmented streaming, malformed,
  failed/oversized/truncated responses and cancellation are covered by provider adapter fixtures.
- [x] Populated pre-0086 upgrade preserves external records and OAuth refresh; native remains off.
- [x] Desktop/phone layout, focus restoration, failure/retry/Stop and all four enablement combinations
  are exercised by local browser fixtures; automated accessibility checks accompany screenshots.

Live OpenAI billing/key permission, actual Italian/oven answer quality, physical iPad/iOS keyboard
and a real screen reader remain manual deployment checks. No live provider success is claimed.


## Security check: TV dashboard and native launcher (2026-12-09)

**Threat surface:** New sideloaded Android WebView client with a configured server
origin, cookie-authenticated dashboard reads, local app pins and explicit app launching.
Shared-screen privacy and local device access are relevant. The existing server remains
authoritative; router/Tailscale connectivity does not replace authentication.

**Controls added:** HTTPS origin validation rejects credentials, paths, query strings,
fragments, invalid ports and non-HTTPS schemes. Exact scheme/host/effective-port matching
is used for navigation and intercepted requests. Only same-origin `/api/` traffic reaches
the server; APK-owned TV HTML/assets are served locally with a self-only CSP and no-store.
Other resources/origins are refused. No JavaScript bridge, intent-URL handling, remote
widget code, external window, file/content access, mixed content, third-party cookie,
WebView debugging, device location or media permission is enabled. TLS errors use the
platform fail-closed behavior; no override exists. Backup/device-transfer exclusion is
explicit. The public fictional demo serves bundled assets and performs no API reads.

**Secrets/data involved:** Existing Secure/HttpOnly session cookies remain in the
platform WebView's app-private store. The app does not extract cookies, store passwords,
create a token type or keep Workspace snapshots offline. Normal Sign out calls the
existing CSRF-protected endpoint. Native Forget removes local cookies/WebStorage only;
it is not a claim of server-side session revocation. Origin changes clear local cookies
and WebStorage. App pins contain package identifiers only. Local app launches require
native user interaction and use installed launcher activities, never web-supplied intents.

**Authorization review:** Shared SignIn includes existing TOTP. Workspace selection is
explicit. Each refresh reads current Workspace/tool gates before the existing home,
Moon and explicitly requested weather endpoints. The server rechecks membership and
capabilities on each request. Failed reads clear the displayed snapshot; 401 returns to
sign-in. Refresh runs each minute and on foreground visibility. Moon-disabled records
are not queried/displayed after refresh. No task mutation or new server capability is
added. Native shortcut actions are deliberately outside the web trust boundary.

**Negative tests:** Android origin unit tests reject cleartext, credentials, malformed
origins, misleading subdomains, differing ports and file/intent schemes. Headless checks
against the exact bundled asset directory verify zero demo API calls, no missing assets,
escaped hostile task titles, zero task writes, weather-off, Moon gate changes and cleared
records after revoked Workspace access. Shared server policies were reused, not replaced.
No device/emulator instrumentation test or real account/router sign-in is claimed.

**Logging review:** No credential/header/cookie/content logging was added. Native error
messages are generic. Browser fixtures and screenshots contain only fictional content.
**Dependencies:** Pinned/checksummed Gradle wrapper, pinned AGP/Kotlin, locked resolved
Android dependencies. Kotlin stdlib is the added runtime library; JUnit is test-only.
No new web dependency or permission library. Android lint/build and two JVM security tests
pass; this development build is not a complete Android vulnerability or store review.
**Open risks:** Physical Fire OS navigation, TLS/router connectivity, installed app
launches, audio continuation, sleep and Home selection need device validation. The
artifact is debug-signed; production signing/publication is separate. A person controlling
this shared TV can use its signed-in account; choose an appropriate Workspace/account.
**Reviewed:** 2026-12-09. Security surface changed: YES (native client only).


### TV test APK workflow (51.1, 2026-12-09)

The dedicated push/manual workflow runs with `contents: read`, does not retain checkout
credentials or use repository secrets, and uploads only the debug APK/checksum/setup
notes (14 days) and bounded named check-report/fictional-screenshot directories (7 days).
All actions are pinned to upstream release commit SHAs; the Gradle wrapper verifies its
distribution checksum and Android dependencies remain locked. No production key, server
credential, release publication or deployment is introduced. Hosted debug signing is
ephemeral per run, so reinstall may be required across artifacts. The test job checks
APK signing/integrity before upload. This does not claim release signing or a full
Android vulnerability review. Source/push/hosted-run verification is recorded in 51.1.


### TV Home, visual pins and Workspace restoration (51.2, 2026-12-10)

The system Home choice uses the platform's user-consent flow. The optional Fire TV
redirect requires both VMN opt-in and Android Accessibility approval. Android alone can
bind the service. Its subscription is limited to window-state events from the Amazon
launcher package, and only exact Home activity names trigger it. It requests neither
window content nor key events, reads no event text, logs no events, and starts only the
explicit local VMN activity. Turning the opt-in off also disables the bound service.
The dashboard Settings button opens that same native consent flow through a
token-checked, same-origin main-frame action. The WebView cannot grant system
permission or toggle the service directly.
App art is obtained from the OS for installed TV apps; native tiles keep package-only
pins and launch through Android's installed-app intents on user action.

The last Workspace is an opaque ID stored for the account in origin-local storage.
Restoration follows authentication and a fresh membership listing. A missing membership
returns to the picker; if access is revoked during use, failed API reads clear the
dashboard as before. Sign out removes the current account's preference. Forgetting the
device login or changing the origin clears the local WebView data. Existing server
authorization and session expiry apply to each request.

- [x] Verify only exact Amazon Home activities match the redirect and reject other
  packages, Settings, missing identifiers and similar class names (Android JVM test).
- [x] Restore only the current account's last Workspace, respect a changed selection,
  and issue no detail requests for a removed Workspace (bundled dashboard browser check).


### TV sign-in by code (51.3, 2026-12-10)

The TV uses the previously configured HTTPS origin (the APK's existing VMN default on
first launch) and lets WebView persist the normal session cookie after authenticated
Workspace listing and when backgrounded. The app does not extract cookies, store a
password, extend server session lifetime, or interpret a network failure as sign-out.

The owner approved short-code pairing through an already authenticated phone or laptop.
The signed-in browser must explicitly approve the code displayed on the owner's TV.
The form identifies the approving account and warns against codes received from anyone
else. A password-only TOTP challenge grants no approval. Approval and claim both use the
origin guard. The server verifies the approving session still belongs to the account and
has not expired or been revoked, including after creating the new session and before
sending its cookie. Existing password, MFA, cookie policy and revocation rules apply.

The approval code is eight random letters/digits (about 40 bits). A separate 256-bit
device code authorizes polling and one-time redemption. Neither code goes in a URL,
log, or persistent browser state. The server stores only digests and approval IDs for
five minutes in a bounded in-process map (256 pending requests); restart expires them.
The route applies persisted per-IP limits, plus a persisted per-account approval limit
and five-second per-code polling. A successful claim consumes its request before
session I/O and records a normal login with method `tv_pairing`. This process-local
design requires approval and claim to reach the same VMN process. The standard
single-process deployment needs no database migration or new configuration.

- [x] Exercise origin mismatch, password-only TOTP challenge, invalid and expired
  codes, early polling, wrong-device claims, approving-session sign-out, concurrent
  redemption and replay. Assert only the successful TV receives a normal secure cookie.
- [x] Verify in separate browser contexts that approving a displayed code signs in the
  TV and reload restores its last Workspace. Check the packaged TV UI keeps password
  sign-in available on older servers and hides sign-in if the server is unreachable.

### TV offline location, read-only pages and bundled screensaver media (51.4, 2026-12-11)

The offline dashboard keeps one last verified Workspace location and one short-lived
public forecast on the device. It never writes Tasks, Calendar events or Daily Planet
editions into offline storage. The location carries a label, coordinates rounded to two
decimals, and timezone. Changing Workspace, switching accounts, signing out or detecting
lost Workspace access clears the location and public reading. Forgetting the device and
changing origin clear the WebView store. Appearance preferences are scoped to the VMN origin,
account and Workspace. The device keeps the last theme and scene for its offline dashboard.

The APK serves the weather request at a fixed, same-origin local path. It accepts a GET
with one bounded rounded latitude and longitude and uses a fixed HTTPS Open-Meteo endpoint.
The native HTTP client does not copy WebView headers, cookies, origin, referrer, Workspace
identifiers, location name or VMN credentials. It rejects redirects, bounds response
size and applies connect/read timeouts. VMN origin restrictions and TLS validation apply
as before. Public forecasts are labelled and kept for up to three hours for offline use.

The Daily Planet and Calendar use existing authenticated GETs and authorized tool settings.
The app shows published editions only. It displays article text as React text and does not
open arbitrary article URLs or load remote imagery. The native Apps path is an exact
same-origin main-frame navigation to a local page. Launch decisions remain in native UI
and are restricted to user-selected installed apps. Channel keys are fixed local events.

Screen clips are packaged MP4 assets with restricted filenames. The request handler
opens them through the APK asset manager and bounds single byte ranges, including suffix
ranges, without loading the complete clip into memory. Ambient playback starts muted and
manual sound is governed by the TV's local setting. No new VMN server route, permission or
third-party credential is introduced.

### TV Ambient Mode and private media (51.5, 2026-12-11)

The signed APK dashboard uses exact local Ambient action and resource paths with a
per-WebView random capability. The shell receives it in a fragment, the shell's
referrer policy is no-referrer, and the WebView blocks external origins and framed
documents. State and thumbnail reads omit credentials or are intercepted locally.
The action path accepts only same-origin main-frame navigation with the capability.
There is no JavaScript interface, exported import activity, server route, Workspace
permission, or broad storage permission.

A build-configured HTTPS endpoint supplies a bounded, versioned data catalogue.
After structure validation, the app atomically replaces its saved copy. Downloads
use direct HTTPS and the platform TLS certificate and hostname checks, reject
redirects and credentials in URLs, require public DNS answers, and check the
connected peer before wrapping the connection in TLS. Native requests use a fixed
user agent and do not forward VMN cookies, referrers or Workspace data. The app
treats media sources and artist fields as display text. A configured catalogue origin
controls which assets and declared checksums the app sees. HTTPS verifies the
origin, and SHA-256 verifies that an asset matches the catalogue.

Transfers are bounded by byte caps, space checks and timeouts. App-generated storage
paths stay in a private no-backup directory. Downloads verify size, SHA-256, media
container and codec before atomic installation. Image dimensions and formats are
checked before re-encoding thumbnails. Personal imports use a one-file Android
read grant or direct HTTPS GET. The selected URL is not persisted, and personal media
never enters the VMN backend. Existing explicit transfers are independent of the
local player, which uses file paths and suppresses dashboard/weather refresh.
Lost or corrupt media falls back to a bundled still.

- [x] JVM cases reject duplicate IDs, unsafe metadata, incompatible formats,
  private hosts, size or digest mismatches, failed disk preflight, and short
  or cancelled transfers. Restart tests keep the current verified install and
  remove interrupted staging.
- [x] Packaged dashboard checks exercise the picker with an intercepted native
  library, confirm credential-free state requests, navigate by remote keys, and
  cover download cancellation, cached Discover and a missing picker.
- [ ] Verify the actual WebView action gate and Android provider behavior, and test
  native TLS, full-loop playback and long-duration UHD decoding on hardware.

### TV Apps and News reader (51.6, 2026-12-11)

The shared Apps page reads installed pin labels and fixed-size PNG artwork through
the existing per-WebView capability. State and art are exact same-origin local
GET paths. The native action path requires a same-origin main-frame navigation
and the current capability. Opening or managing a pin rechecks it against the TV's
saved pins and current Leanback app inventory. The Music shortcut uses fixed
known packages. The installed-app chooser and pin mutation remain native. No
installed-app list, package artwork or launch target goes to the VMN backend.

The News reader displays the current Workspace's published edition from the
existing authorized API. Gazette text stays text. The reader does not load source
images, open edition links, persist edition contents or query third-party sites.
The startup screen does not display Workspace content before the session and
active Workspace have been resolved. Weather retains the existing fetch policy.

- Packaged dashboard checks verify nonce-bearing local Apps requests, omitted
  credentials on state reads, bounded mocked pin actions and fallback focus.
- The reader checks cover published-edition visibility, return focus and the
  existing Workspace authorization and offline gates.

#### TV Home tools (51.9, 2026-12-11)

The Reminders view derives its groups from the existing authorized Home response
when the Workspace enables Reminders. The list lives in memory and clears with
the online snapshot as the Workspace or access changes. The expanded public
forecast uses the same fixed provider and rounded coordinates with five daily
summaries. The cache keeps the existing location scope and three-hour lifetime.
