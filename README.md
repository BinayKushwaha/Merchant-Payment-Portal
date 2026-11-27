# Merchant Payment Portal

This is a standalone Angular demo for submitting and reviewing merchant
applications. It includes a role-based dashboard, a draft application wizard,
reviewer assignment, and an Express mock API backed by SQLite. It is intended
for local demonstration with fictional data; it does not process payments.

## Requirements

Use Node.js 22.22.3 or later in the 22.x series, 24.15.0 or later in the 24.x
series, or 26.x, along with npm.

## Run locally

Install the dependencies from the project directory:

```bash
npm ci
```

Start the mock API in one terminal:

```bash
npm run start:api
```

In a second terminal, start Angular:

```bash
npm start
```

Open [http://localhost:4200](http://localhost:4200). The Angular development
server forwards `/api/` requests to the mock API at `http://127.0.0.1:3000`,
so both processes need to stay running.

The API uses Node's built-in `node:sqlite` module. Some supported Node versions
may print an experimental warning when the server starts. For a production
deployment, provide a real backend or a same-origin `/api` proxy; the Angular
production build does not start the mock server.

## Demo sign-in and workflow

There are no passwords or real credentials. Select a role on the sign-in screen:

| Role     | Demo account                                                   |
| -------- | -------------------------------------------------------------- |
| Sales    | Sales Demo (`sales-1`)                                         |
| Reviewer | Reviewer Demo (`reviewer-1`) or Reviewer Demo 2 (`reviewer-2`) |
| Admin    | Admin Demo (`admin-1`)                                         |

To try the full workflow:

1. Sign in as Sales, create an application, enter fictional information, and
   submit it after the wizard has saved the draft.
2. Sign in as Admin, open **Administration**, assign a reviewer to the new
   submission, and save the assignment.
3. Sign in as that Reviewer account, open the assigned application, choose a
   risk level, and approve or reject it. A rejection needs a reason.
4. Reopen the application to see its current status and review history.

The mock database is seeded with four fictional applications on first startup:

| Application       | Status    | Created by | Assigned reviewer |
| ----------------- | --------- | ---------- | ----------------- |
| Northstar Books   | Draft     | `sales-1`  | —                 |
| Blue Finch Studio | Submitted | `sales-1`  | `reviewer-1`      |
| Meadow Lanterns   | In review | `sales-2`  | `reviewer-1`      |
| Amber Kite Works  | Approved  | `sales-2`  | `reviewer-2`      |

The sign-in screen offers one Sales account (`sales-1`); the `sales-2` entries
are seeded records for the Admin and Reviewer workflows.

## Application behavior

- Sales users can create and edit their own drafts. The wizard validates each
  step, debounces changes, and serializes saves. If a save fails, the form stays
  available for retry. Leaving with unsaved changes requires confirmation.
- Submission validates the saved draft and leaves it unassigned. If the final
  save fails, submission is not attempted. If the submission response is lost,
  the UI advises checking the application's status before trying again.
- Admin users can view all applications, assign or reassign a reviewer, and
  remove an assignment. Only submitted or in-review applications can be
  assigned. Admin users cannot approve or reject applications.
- Reviewers can work on applications assigned to their account. They record an
  approval or rejection, notes, and a LOW, MEDIUM, or HIGH risk assessment.
  Rejection requires a reason. If a review response is lost, check the
  application's status before retrying.
- The dashboard supports search, filtering, sorting, and pagination. It
  requests two records per page to demonstrate pagination.
- Application details mask sensitive values. Permitted roles can explicitly
  reveal them.
- The wizard moves keyboard focus to the next step or the first invalid field.
  Validation messages are associated with their inputs, and repeated
  application links have distinct accessible names.

## Mock API

The Express server exposes these same-origin endpoints:

| Method and path                        | Purpose                                                                                                                                  |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/auth/login`                 | Sign in with the `SALES`, `REVIEWER`, or `ADMIN` role. Reviewer sign-in can also include `"reviewerId": "reviewer-1"` or `"reviewer-2"`. |
| `POST /api/auth/refresh`               | Refresh a session with `{ "refreshToken": "..." }`.                                                                                      |
| `POST /api/auth/logout`                | Sign out using a bearer access token.                                                                                                    |
| `GET /api/applications`                | List applications visible to the signed-in user.                                                                                         |
| `POST /api/applications`               | Create a draft.                                                                                                                          |
| `GET /api/applications/:id`            | Get application details with sensitive values masked.                                                                                    |
| `GET /api/applications/:id/draft`      | Read an owned draft.                                                                                                                     |
| `PUT /api/applications/:id/draft`      | Save an owned draft.                                                                                                                     |
| `POST /api/applications/:id/submit`    | Validate and submit a complete draft.                                                                                                    |
| `GET /api/reviewers`                   | List demo reviewers for administrators.                                                                                                  |
| `PUT /api/applications/:id/assignment` | Assign a reviewer by ID, or clear the assignment with `{ "reviewerId": null }`.                                                          |
| `POST /api/applications/:id/review`    | Record an authorized decision with `decision`, `notes`, and `riskLevel` (`LOW`, `MEDIUM`, or `HIGH`).                                    |
| `GET /api/applications/:id/sensitive`  | Reveal sensitive values to permitted roles.                                                                                              |

The application list accepts optional one-based `page` and `pageSize` values,
`search`, `status`, `sortBy`, and `direction` query parameters. Page size is
capped at 100. The server applies role visibility, filtering, and sorting in
SQLite before counting results and returning the requested page.

## Sessions and stored data

Browser authentication state is held in memory and is lost on page reload.
Demo access tokens expire after five minutes and refresh tokens after 30
minutes. The server keeps sessions in memory; they expire, are revoked on sign
out, or are lost when the server restarts. The access token is attached only to
`/api/` requests, except for login and refresh. Requests that receive a 401
share one refresh operation and are retried once with the rotated tokens. If
refresh fails, the session is cleared and the user returns to sign-in. A refresh
response from an older session cannot replace a newer login.

Applications, assignments, and reviews are stored in
`server/data/merchant-portal.sqlite`. The database is gitignored, persists
across server restarts, and is shared by browser tabs using the same server.
It stores draft fields unencrypted, including values that are masked in the UI.
Use fictional data only.

Applications from the previous browser-only mock may still exist in that
browser tab's `sessionStorage`; they are not migrated to SQLite.

## Project structure

- `src/app/core/` contains authentication, authorization, HTTP infrastructure,
  services, and domain models.
- `src/app/features/` contains the dashboard, application workflows, and
  administration screens.
- `src/app/layouts/` contains the application shell and other page layouts.
- `src/styles.scss` contains global styles and Bootstrap Sass imports.
- `server/` contains the Express mock API and SQLite storage.

The application shell and dashboard are lazy-loaded. Domain models in
`src/app/core/models/` describe roles, permissions, applications, reviews, risk
history, and pagination. They describe this mock's assumptions rather than a
production API contract. Draft sections can be incomplete, and date/time fields
use ISO 8601 strings. Types, masking, and client-side checks do not enforce
security.

Bootstrap's unused components are excluded from the global stylesheet.
Bootstrap 5's Sass partials still require legacy `@import`, so the Angular Sass
configuration suppresses import deprecation warnings project-wide. Revisit
this when upgrading to a Bootstrap version that supports Sass modules.

## Roles and security limitations

The initial role-to-permission policy is in
`src/app/core/authorization/permissions.ts`:

- **Sales** can create, edit, and view permitted applications.
- **Reviewer** can view assigned applications, review them, and reveal sensitive
  data.
- **Admin** can view all applications, manage assignments, and reveal sensitive
  data.

These are role-level capabilities; the API must also check ownership,
assignment, application status, and access to sensitive fields. The mock
backend makes those checks independently of the UI, but anyone can select any
demo role without credentials. It is not real authentication or production
security. A production system needs verified user identities, server-side
authentication and authorization, secure session management, auditing, and
encryption. Browser-held refresh tokens are not a production token-storage
design.

Masking is visual obfuscation, not a security boundary. Do not enter real
personal, banking, or payment information.

For production, configure Content Security Policy (CSP) as an HTTP response
header. Restrict scripts, styles, and API connections to trusted origins;
disable objects; restrict `base-uri`; and prevent unauthorized framing with
`frame-ancestors`. Generate a fresh nonce per response and configure Angular's
CSP nonce support for injected styles. Test the policy in report-only mode
first. CSP is defense in depth, not a replacement for server authorization or
encryption. Do not bypass Angular's sanitization to make the policy pass.

## Build and tests

Run the production build and checks with:

```bash
npm run build
npm test -- --watch=false
npm run test:api
npm run typecheck:api
npx tsc --noEmit -p tsconfig.app.json
```

The production build writes to `dist/merchant-payment-portal/` and checks the
initial bundle against a 500 kB warning budget and a 1 MB error budget. The
Angular/Vitest tests cover browser-side route restrictions, token refresh,
draft saving, review, and focus/validation behavior. The Node tests exercise
the Express endpoints, SQLite pagination and persistence, authorization,
token rotation, and the application workflow.
