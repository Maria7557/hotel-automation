# Ospio deployment

## Release ownership

One developer with GitHub Write access handles each release from commit through
production verification, without a reviewer or a separate approval step. This
applies to infrastructure, workflow, and database migration releases. GitHub
Actions uses its own deployment credential.

```mermaid
flowchart LR
  A["One developer<br/>Individual GitHub login"] --> B["GitHub Actions<br/>main + operation=deploy"]
  B --> C["Environment: ospio-hotel-production<br/>One CI service credential"]
  C --> D["ospio-hotel-deploy@ospio.online<br/>Restricted receiver"]
  D --> E["Frontend + API + contact worker<br/>Backup, migration checks, health checks"]
```

The CI credential is already configured. Routine releases run from GitHub
Actions using that credential.

## 1. GitHub access and release workflow

Use the [hotel-automation repository](https://github.com/Maria7557/hotel-automation).

1. Use your individual GitHub account with **Write** access.
2. Keep `main` protected by the required `verify` CI check. The developer can
   merge their own release PR after CI passes.
3. Configure **Settings → Environments → ospio-hotel-production** to allow
   deployments from the exact `main` branch with no required reviewers.

## 2. GitHub variables and secrets

Open **Settings → Environments → ospio-hotel-production**.

| Exact name | Placement | Exact value shape |
| --- | --- | --- |
| `OSPIO_HOTEL_DEPLOY_KEY` | **Environment secret** | Full multiline, unencrypted OpenSSH **private service key**, including BEGIN and END lines. Already configured. |
| `OSPIO_HOTEL_KNOWN_HOSTS` | **Environment secret** | Actual server known_hosts line: `ospio.online ssh-ed25519 AAAAC3...`. Already configured. |
| `OSPIO_HOTEL_DEPLOY_READY` | **Environment variable** | Text `true`. Already configured. |

Private-key secret shape (the example is not a real key):

```text
-----BEGIN OPENSSH PRIVATE KEY-----
<base64 lines from the dedicated CI service key>
-----END OPENSSH PRIVATE KEY-----
```

Paste file **contents**, not a path, public key, JSON object or quoted string.
The private key stays in the GitHub environment. A runner creates a temporary
0600 file for its job and removes it when the job exits.

The matching **public** key is a single line:

```text
ssh-ed25519 AAAAC3... ospio-github-actions
```

It belongs in the server service account's `.ssh/authorized_keys`, with the
forced-command restriction installed below. It is not the private-key secret.
Developers do not receive either a personal server account or the CI private key.

Optional public frontend build settings belong at **repository Settings →
Secrets and variables → Actions → Variables**:

- `OSPIO_WEB_GOOGLE_WEB_CLIENT_ID`
- `OSPIO_WEB_SUPPORT_PHONE`
- `OSPIO_WEB_SUPPORT_EMAIL`
- `OSPIO_WEB_SUPPORT_WHATSAPP`
- `OSPIO_WEB_SUPPORT_TELEGRAM`

Backend credentials remain in `/etc/hotel-automation/server.env`. Do not put
that file or its credentials into public frontend variables.

The repository variable `OSPIO_PASSWORD_RESET_ADMIN_USER_ID` identifies the
dedicated Ospio account allowed to use [Password administration](https://ospio.online/#/admin/passwords).
Use the UUID returned after registering the account. The server reads it from
the release build. Set `PASSWORD_RESET_ADMIN_USER_ID` in the server
environment to override it. The page requires the administrator's Ospio
password for each reset and revokes the target account's existing sessions
and recovery links.
Optional Signal configuration follows [monitoring.md](../docs/monitoring.md).

## 3. One-time server installation

Correct target: **server1.paddock.ae / 199.192.27.68 / ospio.online**.

Use Maria's **existing administrator session on that server**. Enter `sudo -i`
separately if necessary. No password reset, developer-laptop key, VPS reboot or
change to the other hosted application is needed.

Check the machine first:

```sh
hostname -f
ip -4 address
```

After the installer is on `main`, paste this block **inside the server's root shell**.
It downloads the exact main commit to a separate root-only setup directory:

```bash
set -euo pipefail
OSPIO_SETUP_COMMIT="$(curl --fail --silent --show-error https://api.github.com/repos/Maria7557/hotel-automation/git/ref/heads/main | python3 -c 'import json,sys; print(json.load(sys.stdin)["object"]["sha"])')"
OSPIO_SETUP_DIR="$(mktemp -d /root/ospio-deploy-setup.XXXXXX)"
curl --fail --silent --show-error --location "https://codeload.github.com/Maria7557/hotel-automation/tar.gz/$OSPIO_SETUP_COMMIT" --output "$OSPIO_SETUP_DIR/source.tar.gz"
tar --extract --gzip --file "$OSPIO_SETUP_DIR/source.tar.gz" --directory "$OSPIO_SETUP_DIR" --strip-components=1
python3 "$OSPIO_SETUP_DIR/deploy/install_ospio_deploy.py" --commit "$OSPIO_SETUP_COMMIT" --reuse-existing-key --enable-production
```

Expected output includes JSON with `"production_enabled": true`, the installed
commit, live commit and both service states. Save that non-secret output.

### Exact server placement

| Path | Owner / mode | Purpose |
| --- | --- | --- |
| `/usr/local/libexec/ospio-hotel-receive` | root / 0755 | Forced SSH command; only status, stage, verified release. |
| `/usr/local/libexec/ospio-hotel/ospio_live.py` | root / 0755 | Verified FE + BE release and database backup/migration checks. |
| `/usr/local/libexec/ospio-hotel/ospio_status.py` | root / 0755 | Read-only JSON readiness and live-release check. |
| `/usr/local/libexec/ospio-hotel/ospio_stage.py` | root / 0755 | Isolated staging as the deployment account. |
| `/usr/local/libexec/ospio-hotel/ospio_release.py` | root / 0644 | Archive validation and paired rollback. |
| `/usr/local/libexec/ospio-hotel/installed.json` | root / 0644 | Installed commit and script checksums. |
| `/etc/sudoers.d/ospio-hotel-deploy` | root / 0440 | Only live/status helper commands, with no arguments. No general sudo. |
| `/etc/ospio-hotel-deploy.enabled` | root / 0600 | Permanent release authorization; survives releases and reboots. |
| `/opt/hotel-automation/.npm` | hotelapp / 0700 when created | Runtime dependency cache, tested writable by the app account. |
| `/var/lib/ospio-hotel-deploy/runner` | root / 0700 | Release preparation, locks, DB/config backups. |
| `/var/lib/ospio-hotel-deploy/staged` | deployment account / 0700 | Candidate uploads, separate from production. |
| `/var/lib/ospio-hotel-deploy/setup-backups` | root / 0700 | Previous receiver/config versions retained during setup upgrades. |

The service account is exactly `ospio-hotel-deploy`. Its existing home is
preserved; a fresh installation uses `/home/ospio-hotel-deploy`. Display the
actual home with `getent passwd ospio-hotel-deploy | cut -d: -f6`. Its public
authorization file is `<that-home>/.ssh/authorized_keys`, root-owned, mode 0644.
The home and `.ssh` directory are root-owned/non-writable by the service account.
Each key is normalized to:

```text
restrict,command="/usr/local/libexec/ospio-hotel-receive" ssh-ed25519 AAAAC3... ospio-github-actions
```

The installer reuses existing public key material. It never reads or copies a
private key. It leaves nginx, server passwords, uploads and the running app alone.

## 4. Run and verify a release

1. Open and merge the release PR when CI passes, then verify CI for the exact
   commit on `main`.
2. Open [Actions → Deploy Ospio Hotel](https://github.com/Maria7557/hotel-automation/actions/workflows/ospio-hotel-deploy.yml).
   After an installation or credential change, run **main → operation=status**.
   It must pass and show `production_enabled: true`. No build, migration or restart.
3. Run **main → operation=deploy**.
4. Wait for green **access**, **build**, **production** jobs.
5. **https://ospio.online/release.json** must show the workflow commit.
   **https://ospio.online/health** must return `status: ok`.
   The workflow also checks the installed backend commit through the status helper.

Each run records the GitHub actor and commit. Releasing the already-live commit
checks health without another service restart.

The runner keeps the previous frontend and backend during cutover for automatic
rollback. After live verification, it retains the newest complete previous
release pair and removes older builds and abandoned build candidates from the
Ospio release directories. If space is below the release minimum, it can remove
those old builds after checking the live release, then check free space again.
Database and configuration backups remain available.

CLI alternative on any machine with the developer's own GitHub login, without
a server key:

```sh
gh workflow run ospio-hotel-deploy.yml --repo Maria7557/hotel-automation --ref main -f operation=status
gh workflow run ospio-hotel-deploy.yml --repo Maria7557/hotel-automation --ref main -f operation=deploy
```

## Only if a CI key must be provisioned or deliberately rotated

**Skip this section when the existing-key installer succeeds.** Never ask the
developers for laptop keys. Generate one service pair on the server:

```sh
umask 077
install -d -m 0700 /root/ospio-ci-key
test ! -e /root/ospio-ci-key/id_ed25519
ssh-keygen -t ed25519 -N '' -C ospio-github-actions -f /root/ospio-ci-key/id_ed25519
awk '{print "ospio.online " $1 " " $2}' /etc/ssh/ssh_host_ed25519_key.pub > /root/ospio-ci-key/known_hosts
```

Maria then:
1. Places **entire contents** of `/root/ospio-ci-key/id_ed25519` in the GitHub
   environment secret `OSPIO_HOTEL_DEPLOY_KEY`.
2. Places **entire contents** of `/root/ospio-ci-key/known_hosts` in
   `OSPIO_HOTEL_KNOWN_HOSTS`. This comes from the real server host public key.
3. Uses the pinned setup directory from [server installation](#3-one-time-server-installation)
   and runs the installer with the new public key.

   ```sh
   python3 "$OSPIO_SETUP_DIR/deploy/install_ospio_deploy.py" --commit "$OSPIO_SETUP_COMMIT" --public-key /root/ospio-ci-key/id_ed25519.pub --enable-production
   ```

4. Completes [release verification](#4-run-and-verify-a-release), then removes the
   temporary private-key file from `/root/ospio-ci-key`. The permanent private-key copy belongs in GitHub, not
   on a teammate's computer. Do not send it to anyone or paste it in chat.

If GitHub CLI is available in that administrator session, upload without
displaying the private value:

```sh
gh secret set OSPIO_HOTEL_DEPLOY_KEY --env ospio-hotel-production --repo Maria7557/hotel-automation < /root/ospio-ci-key/id_ed25519
gh secret set OSPIO_HOTEL_KNOWN_HOSTS --env ospio-hotel-production --repo Maria7557/hotel-automation < /root/ospio-ci-key/known_hosts
```

CLI is optional; the GitHub environment's secret fields accept the same contents.

## Future migrations and upgrades

For a new additive SQL migration, check the SQL and Drizzle journal and add its tag,
exact journal timestamp, SHA-256 and `"kind": "additive"` to
`deploy/approved-migrations.json`. The installed helper validates the manifest
against the GitHub-verified release artifact.

For destructive or data-changing migrations, the developer prepares an operator
procedure and rollback plan and uses the appropriate migration path. Reserve the
additive manifest for additive migrations. To change the installed privileged
helper, use the [server installer](#3-one-time-server-installation).

## Troubleshooting

| Error | Action |
| --- | --- |
| Private key missing/malformed | Environment secret needs the whole multiline private service key, not a path or public key. |
| Host key rejected | Maria verifies the actual host public key and updates the known_hosts environment secret. |
| Old receiver/non-JSON status | Run the [one-time server installation](#3-one-time-server-installation). |
| Production disabled | Run the [server installer](#3-one-time-server-installation) with `--enable-production`. |
| SSH permission denied | Check matching CI public key and forced command in the service account's actual authorization file. |
| Unreviewed migration | Check the SQL, journal, and matching entry in `approved-migrations.json`. |
| Main moved | Start a new deploy for current main. |
| Application health failure | The runner restores previous FE/BE directories. Inspect logs before another run. |

An administrator can intentionally remove the enable marker for an emergency
freeze. Normal releases and reboots never remove it.

References: [GitHub workflow access](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow),
[GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments),
[OpenSSH forced commands](https://man.openbsd.org/sshd),
[sudo no-argument rules](https://www.sudo.ws/docs/man/1.9.14/sudoers.man.pdf).
