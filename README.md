# timer-timer — Netlify deployment

This package upgrades the existing shared `timer-timer` notes board. It keeps the existing Netlify Blobs store named **`notes`** and the existing `/api/notes` endpoint. It does not create a replacement database or delete existing records.

## Project layout

- `public/index.html` — application interface
- `netlify/functions/notes.mjs` — `/api/notes` backend
- `netlify.toml` — Netlify build and function configuration
- `package.json` — Netlify Blobs dependency

## Netlify environment variables

Set these in **Netlify → Site configuration → Environment variables**, then redeploy:

| Variable | Value |
|---|---|
| `TEAM_PASSWORD` | Keep your existing team password |
| `ADMIN_PASSWORD` | Keep your existing admin password |
| `SOURCE_CODE_PASSWORD` | Set this in Netlify to the separate password selected by the site owner. |

Do not put passwords in `index.html` or commit them to source control. The hidden dashboard requires both a valid Admin login and `SOURCE_CODE_PASSWORD` on the server.

## Deploy safely

1. Download or otherwise back up the current Netlify site/project before replacing files.
2. Keep the existing Netlify Blobs store named `notes`. Do not rename or delete it.
3. Replace the project files with the contents of this ZIP, preserving the folder structure.
4. Confirm the three environment variables above are present.
5. Deploy to a separate Netlify test site first if possible. Use the same existing Blobs store only when you intentionally want to test against the live data; otherwise use a separate test site/store.
6. Test team login, Admin login, adding an entry, editing, deleting one entry, bulk deletion, timestamps, Check Source Code and the daily dashboard.
7. Only after successful testing, deploy to the production site.

## Implemented behaviour

### Everyone

- Search entries by date, text, rating and reason.
- Blank Reason is saved as `N/A`.
- Three-digit ratings are formatted as comma-separated digits (for example `355` → `3,5,5`).
- New entries refresh across users through the existing polling behaviour.

### Admin

- Edit entries in place. The original `createdAt` timestamp and contributor metadata are preserved.
- Select and bulk-delete entries after confirmation.
- Entry count and sorting controls.
- The output-toolbar control labelled **Refresh** toggles the submission-time column. The separate refresh icon continues to reload entries.
- **Check Source Code** opens the separately password-protected hidden dashboard.

### Hidden dashboard

- Browser identity is stored locally and is not shown to team users.
- For each local submission date, browsers are labelled `User 1`, `User 2`, etc. in order of their first recorded submission that day.
- Admin can choose a date and filter by anonymous user to inspect the entries.
- Each new entry records a handling duration measured from the first focus/interaction with the input form until submission. Time spent idle while the form remains open is included, so treat this as elapsed handling time rather than active typing time.
- AHT and MHT are both calculated as total recorded handling duration divided by the number of entries. With the same observations and weighting these values are mathematically identical.

## Data compatibility notes

- The existing `notes` Blobs store is retained. No migration or deletion of existing records is performed.
- Older entries remain visible. Entries created before browser identity and handling-time recording have no historical contributor or duration data and cannot be reconstructed; they will not appear in identified-user totals.
- Contributor metadata is omitted from the ordinary team GET response and included only in Admin responses. The hidden dashboard endpoint additionally checks the separate Source Code password.
- User labels are daily labels, not verified real-world identities. A person using a different browser profile/device will appear as a different user. People sharing one browser profile will appear as one user. Clearing browser storage can create a new anonymous identity.
- Handling durations are supplied by the browser and are intended for operational estimates, not tamper-proof employee timekeeping.
- User 1/User 2 numbering is calculated from each day's first server-recorded entry. If multiple browsers submit at effectively the same time, the tie is resolved deterministically by browser identifier.

## API changes

The existing `/api/notes` endpoint now supports:

- `GET` — list notes; contributor metadata is returned only to Admin.
- `POST` — create a note with browser identifier, work date and handling duration.
- `PUT ?id=...` — Admin-only in-place update preserving original creation time and metadata.
- `DELETE ?id=...` — Admin-only delete one entry.
- `DELETE ?ids=id1,id2,...` — Admin-only bulk delete.
- `GET ?dashboard=1&date=YYYY-MM-DD` — Admin-only dashboard data, requiring `x-source-code-pass` as well as the Admin login.

The normal app uses the same `/api/notes` path and the same `notes` Blob store as before.
