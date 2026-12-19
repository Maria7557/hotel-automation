# Ospio deployment: ospio.online

Optional Signal Monitoring requires the updated collector, environment-specific
write-only keys and an Expo rebuild. Follow [the monitoring setup](../docs/monitoring.md)
before enabling it in production.

The Ospio deployment is isolated from the existing `paddock.ae` site:

- Expo web files: `/var/www/hotel-automation`
- Source checkout: `/opt/hotel-automation/current`
- Runtime environment: `/etc/hotel-automation/server.env`
- Persistent uploaded photos: `/var/lib/hotel-automation/uploads`
- API listener: `127.0.0.1:4200`
- PostgreSQL: local-only database `hotel_automation`
- systemd unit: `hotel-automation.service`
- nginx hosts: `ospio.online`, `www.ospio.online`
- active nginx configuration: `/etc/nginx/conf.d/ospio.online.conf`

`hotel.chatsocials.app` is the previous hostname. The checked-in nginx file is a
starting template, not a replacement for the live HTTPS configuration.

The nginx host serves the Expo export and proxies `/health`, `/v1/*`,
`/proposal/*`, `/media/*`, and `/embed.js` to the API. The existing website and its API
are not modified.

Copy the `location = /v1/media/images` block from the
[nginx template](hotel.chatsocials.app.nginx.conf) into the live Ospio HTTPS
server block in `/etc/nginx/conf.d/ospio.online.conf`. Its `8m` request limit
allows the base64 JSON for a 5 MiB image to reach the API. Run `nginx -t`, reload
nginx, then upload and save a logo larger than 1 MiB from Hotel Profile. Refresh
the page to verify the saved logo loads. The GitHub release workflow preserves
the live nginx configuration, so this block is applied through host administration.

Required production values are kept only in `/etc/hotel-automation/server.env`
and must never be committed. Delivery must be configured explicitly for the installation. Do not copy
example environment files over the live environment.

Contacts require the `0011` migration, the rebuilt app/API, and the separate
`hotel-automation-clients.service` unit. See
[contact worker setup and verification](../apps/server/docs/clients.md). The API
continues handling requests if the contact worker is stopped.

## Safe release checklist

One developer handles the entire release, including changes to migrations,
infrastructure, and workflows. The release requires passing automated checks.

1. Build from a clean, committed checkout and verify the exact pushed commit's CI.
2. Run `npm ci`, `npm run check`, `npm exec --workspace @hotel/server -- drizzle-kit check`,
   `npm run build --workspace @hotel/server`, and
   `EXPO_PUBLIC_API_URL=https://ospio.online npm run export --workspace @hotel/mobile`.
   Integration tests require separate disposable PostgreSQL databases configured via
   `CONTACTS_TEST_DATABASE_URL`, `DASHBOARD_TEST_DATABASE_URL`, `INVENTORY_TEST_DATABASE_URL`, and `OFFERS_TEST_DATABASE_URL`
   (plus any additional test database variable introduced by the release). Never use
   the production database for these tests.
3. Verify the live source has no unaccounted-for changes. Prepare a new release
   directory before stopping either service.
4. Back up the database, current source, web directory, and runtime configuration.
   Verify the database backup is readable before applying migrations. Check each
   pending migration and retain a rollback plan appropriate to its data changes.
5. Preserve `/var/lib/hotel-automation/uploads`, `/etc/hotel-automation/server.env`,
   and live nginx/systemd configuration. The live web directory also has separately
   maintained `privacy.html`, `terms.html`, and `terms-it.html`; do not delete them
   when publishing the Expo export.
6. Stop both hotel services for the application cutover, keep the previous release,
   switch the API and web assets together, and restart the two hotel services.
   Deploy API changes before a frontend that requires new API parameters.
7. Verify `/health`, both hotel services, the public app bundle, the retained legal
   pages, and recent service errors. Do not modify unrelated sites or services.

## Web startup and script delivery

Password recovery requires migration `0016_password_reset_tokens`, the rebuilt API/web app, `APP_BASE_URL=https://hotel.chatsocials.app` (or the deployment's actual public web origin), and the platform `NOTIFICATION_SMTP_*` / `NOTIFICATION_FROM_EMAIL` values in `server.env`. Verify a reset email, the link's web form, a fresh login and rejection of the old password after deployment. Guest mail OAuth and WAHA settings do not provide the platform recovery sender.

### Hotel-only web routes

The staff app uses links such as `/#/clients`, `/#/settings/profile` and
`/#/rooms/<id>/rates`. The fragment stays in the browser. The server only needs
to serve the app at the root and `/index.html`. Guest proposals and payments
continue through the API. A protected link opens sign-in if necessary and keeps
the requested destination. Keep guest contact data and form inputs out of URLs.

The release packager checks the Expo export against the allowed hotel files.
When changing assets, update both `validate_web` and [the nginx include](ospio-web-routes.inc).
The deployment account cannot edit nginx. Apply the include once on the Ospio host.

1. Back up `/etc/nginx/conf.d/ospio.online.conf` outside the nginx include directories.
   Install `deploy/ospio-web-routes.inc` at `/etc/nginx/ospio-web-routes.inc` with
   owner root and mode 0644.
2. In the Ospio HTTPS server block, replace the old `location /` fallback,
   `/_expo/static/` handler and any general static-file handlers with
   `include /etc/nginx/ospio-web-routes.inc;`. Remove any unrelated preview
   locations on this host. Retain TLS, certificate renewal, API, health, media,
   proposal, embed and signal routes. Keep all three existing legal pages.
3. Run `nginx -t` before `systemctl reload nginx`. Verify the root, scripts,
   fonts, legal documents, `/health`, `/release.json` and `/proposal/preview`.
   Check for `Cache-Control: no-cache` on `/`, `/index.html` and
   `/release.json` so browsers revalidate them on each visit.
   Check that a nonexistent URL and a non-hotel directory both return 404 on
   the canonical host. Restore the saved config and retest before reloading
   if any check fails.

When updating the include on an existing installation, replace the installed
include and repeat step 3. The web deployment does not reload nginx.

On a host still serving the catch-all HTML, the startup script replaces unknown
paths with the clean homepage. An HTTP 404 requires the nginx change above.

The exported HTML now displays a loading screen before the application JavaScript
runs. A failed bundle download or a 20-second startup delay displays an English or
Italian error with a retry button. Check a fresh browser load, a failed script
download, and recovery after retry before deploying. Verify the public bundle
response has `Content-Encoding: gzip` when requested with `Accept-Encoding: gzip`;
a successful API health check alone does not verify that the browser can download
and start the application.

Session restoration and the hotel lookup each have a 10-second deadline, followed
by an English/Italian error and a session retry action. Other API requests have a
30-second deadline; image uploads, message tests, and SMTP setup allow 90 seconds.
Contacts retain their separate 4-second deadline. Deadlines also cover response
bodies. Requests are not automatically replayed: a timed-out write tells staff to
refresh before trying again because the server may still complete the action.
Web text renders with fallback fonts while custom fonts load or if they fail.

## Deployment workflow

Follow [TEAM_DEPLOY.md](TEAM_DEPLOY.md) for one-time installation, GitHub setup,
release steps, and troubleshooting. The developer uses their GitHub account
with Write access. GitHub Actions uses the deployment credential stored in the
production environment.

| Operation | Result |
| --- | --- |
| `status` | Check credentials, permanent server authorization and the live release without building or restarting. |
| `deploy` | Check access, test/build current main, release FE + API + worker and verify them. |
| `stage` | Validate and upload an isolated candidate. |
| `build` | Test/build without server access. |

Record additive database changes in
[approved-migrations.json](approved-migrations.json), together with SQL and
the Drizzle journal. The installed server helper validates these files for each
release.

Application rollback restores both previous FE and BE directories and preserves
live legal pages. Database backups are verified before migrations. The database
is not automatically restored over subsequent writes.
