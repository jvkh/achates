# achates

achates is an Obsidian-inspired, self-hosted Markdown notes app built with React, TypeScript, Python's standard library, and SQLite.

## Start

```sh
docker compose up -d --build
```

Open `http://localhost:3000` (or the port configured with `ACHATES_PORT`). The login is required before the vault and API are available.

Users are configured in `config/users.yml` (copy `config/users.example.yml`). The file is mounted read-only into the API container. `ACHATES_USER` in `.env` is an emergency login: it is used only when `config/users.yml` is missing, empty, or broken.

For UI development, run `npm install && npm run dev` from `ui/`.

Demo account:

- Username: `demo`
- Password: `demo`
- 2FA: disabled

Passwords are stored as PBKDF2-SHA256 hashes in `config/users.yml`, or in `ACHATES_USER` in `.env`; they are never stored in plaintext. Replace the demo account and session secret before exposing the service beyond a trusted local network. Set `ACHATES_COOKIE_SECURE=true` when serving through HTTPS.

## Sessions

- A login lasts one hour of inactivity. Every response to a signed-in request renews the session for another hour.
- Background polling does not renew the session. The reader polls `/api/note-version` every 3 seconds, and that request is exempt. Logging out also does not renew it.
- When the session expires, the next request returns `401` and a login overlay appears above the open editor or reader. Unsaved changes stay in place; after signing in again they are saved.
- Before the tab closes with unsaved changes, the browser asks for confirmation. Pending text is also sent when the page is left.
- The cookie `achates_session` is `HttpOnly` and `SameSite=Strict`. It is also `Secure` when `ACHATES_COOKIE_SECURE` is `true`. The server defaults to `true`, but `.env.example` sets `false` for plain HTTP. Over plain HTTP with `true`, the browser drops the cookie and you cannot stay signed in.
- Restarting the API container does not sign anyone out, as long as `ACHATES_SESSION_SECRET` in `.env` stays the same.
- With TOTP enabled, a successful code also sets the signed cookie `achates_device` for `ACHATES_TRUSTED_DEVICE_DAYS` days (default `30`). On that browser, the password is still required, but the 2FA code is skipped. Set the value to `0` to always ask for the code. A manual logout removes this cookie too, so the next login asks for the code again. Closing the browser or a session timeout does not remove it; use a private window or clear cookies on shared computers.
- After 5 failed logins for a known username, that account is locked for 15 minutes. The lock is per username, not per IP, because the API cannot trust client IP headers behind a proxy. A lock also blocks the owner, so wait it out or restart the API container to clear the in-memory counters. Unknown usernames are not tracked.
- Behind a TLS proxy such as Traefik, set `ACHATES_COOKIE_SECURE=true` in the real `.env`. Keep the HTTP-to-HTTPS redirect in the proxy, and do not expose the API port directly.

## Routes and access modes

- `/edit` opens the editing mode. Only `editor` users can use it; `reader` users are sent to `/`.
- `/` opens the reading mode with a tile dialog that lists the archives the user may read.
- `/<archive>` opens the reading mode for that archive directly. Archive names are unique across all vaults and cannot be `edit` or `help`.
- `/help` opens the application help in its own browser page, in reading mode. It is not an archive and is not listed anywhere in the interface. The page opens without sign-in, but its content is served only to signed-in users by `/api/help` and `/api/help-image`; anonymous requests get `401`. The help button left of the fullscreen button in the reading-mode title bar opens it. The pages live in `server/help-content/` (German Markdown plus `achates.png`); `help.json` sets the title and the page list, and `index.md` is the start page.
- The login has a single button. The route decides the mode.

## Users and roles

- `editor` users (main users) edit their own vault and read every archive.
- `reader` users read only the archives that an editor shares with them. In **Manage archives** (Settings menu) → **Edit**, the **Readers with read access** button opens a checkbox list of readers; **Done** closes it, and **Save** in the archive settings stores the choice. The button is hidden when creating a new archive. Readers cannot edit, use the AI, or open trash, images, or backups.
- Users are listed by group in `config/users.yml` with `salt`, `digest`, `totp`, `totp_secret`, and optionally `active` (default `true`). `create_secrets.py` prints a matching entry.
- `python3 manage_users.py` manages the users interactively: add, edit (password, group, 2FA), deactivate/reactivate, and delete. It needs only the Python standard library, keeps a copy as `config/users.yml.bak`, and refuses to remove or demote the last active `editor`. Changes take effect after `docker compose restart api`. Deleting a user does not delete `vault/<username>/` or the database rows.
- A deactivated user (`active: false`) cannot sign in, and existing sessions are rejected. Their data stays in place.

## Reading mode

- The title bar shows the archive symbol. It is the archive image, or the chosen icon. If the archive has an info file, a click on the symbol opens that file in a dialog.
- The start page of an archive lists the notes tagged `root`. The start page is the archive home; there is no archive picker in reading mode.
- A line that contains only `[!index]` or `[!index:tag1,tag2]` becomes a table of contents in reading mode. A title in parentheses, `[!index(Titel)]` or `[!index(Titel):tag1,tag2]`, sets the callout title; without it the title is "Inhalt". Without tags it lists all pages; with tags it lists pages that have at least one of the tags (case-insensitive). Folders start collapsed. The table is built from the file tree, which is refreshed each time a page opens. Outside reading mode the marker stays plain text.
- Columns: a line `[!col]` starts a section. Each `[!colbreak]` starts a new column, so one break gives two columns, two breaks give three, and so on. `[!colend]` ends the section. Each marker stands alone on its line, except that text or other codes may follow directly, for example `[!colbreak]Text`. A section without `[!colbreak]` is a single column. Widths are set on the marker of the column they belong to: `[!col:200]` gives the first column 200px, `[!colbreak:20%]` gives the column that starts there 20 % of the remaining width. A plain number is pixels, a number with `%` is a share of the width left after the pixel columns and the gaps between columns. Columns without a width share what is left equally. Mixing works: `[!col:100]`, `[!colbreak:80%]`, `[!colbreak]` gives 100px, 80 % of the rest, and the remainder for the third column. A `|` on a column's marker draws a separator line on the right edge of that column: `[!col|]` for the first column, `[!colbreak|]` for the column that starts there. Each column draws only its own line, so `[!col|]` with `[!colbreak|]` on the second column gives lines after the first and the second column. `[!col:!…]` keeps them side by side even on narrow screens; it is set on `[!col]` only. The `|` combines with a width, for example `[!col:!20%|]` or `[!colbreak:20%|]`. The editor keeps the text in one flow.

## Language

- The interface is available in German and English.
- The login screen uses the system language if it is German or English, and English otherwise.
- After sign-in, you can change the language under **Appearance and language** in the settings menu. The choice is saved per user in SQLite as the `language` setting.
- If a signed-in user has no saved `language` setting, the browser language is used.

## Data

- Markdown files are stored per user below `./vault/<username>/` and mounted at `/data/vault`.
- The backend API runs from `server/` in its own container. The web UI proxies API requests to it; the API port is not published to the host.
- The per-user note index, full-text search index, and settings are stored in `./database/achates.sqlite3`, mounted at `/data/database`.
- AI API keys are encrypted with AES-256-GCM in that database. The key file `./database/secret.key` (mode 0600, created on first use) must be backed up together with the database. Without it, the stored AI keys cannot be decrypted and must be entered again. The API image installs the `cryptography` package for this.
- The API updates SQLite full-text search and image usage metadata directly when notes are saved, moved, or deleted. On workspace startup or page reload, the API performs a full reconciliation of the archive and image inventory. File and index operations are serialized per user so file changes cannot race with reconciliation; conflicting requests wait until the current operation finishes. There is no background worker or periodic filesystem scan; filesystem changes made outside Achates are picked up at the next workspace load.
- Deleting a note or folder moves it to the trash at `./vault/<username>/.trash/`, together with its title, tags and status. The trash dialog restores entries to their original path or deletes them permanently. Restoring fails if an entry with the same name already exists there.
- Backlinks are found from Markdown links to notes and from `[[wiki links]]` in other notes, using the saved index.
- Every folder in the top level of the vault is an archive. The file tree shows only the active archive; the archive button left of the settings icon switches archives. Switching saves the open documents of the previous archive and restores those of the new one. **Settings → Manage archives** adds, renames, and deletes archives; deleting moves the archive to the trash. Each archive can also get an icon, a second name, an image for the reading mode title bar, an info file, and a list of readers. Archive names must be unique across all vaults and cannot be `edit` or `help`. Icons and second names are saved per user in SQLite like folder titles. `Vorlagen` (templates) is not an archive; its templates are available in every archive. The vault root holds only archive folders: notes must live inside an archive, and the server rejects creating or moving a note into the root.
- The left file tree supports folder expand/collapse, note creation, folder creation, and SQLite-backed search. Open notes are saved as Markdown files and indexed on save.
- The light and dark appearance and sidebar state are stored per user in SQLite.

Back up `vault/`, `database/`, and `config/users.yml`. `.env` and `config/users.yml` are excluded from version control; `.env.example` and `config/users.example.yml` document the formats.

Users are listed by group in `config/users.yml`. Each entry needs `salt` and `digest` (PBKDF2-SHA256, base64url), `totp` (`true` or `false`), and `totp_secret` (Base32, only with TOTP). Each user receives a separate vault directory and isolated index/settings rows.

`ACHATES_USER` in `.env` uses the format `username:salt_base64url:PBKDF2-SHA256_hash_base64url:totp_enabled:base32_totp_secret` and grants editor access. It is used only when `config/users.yml` is missing, empty, or invalid.
