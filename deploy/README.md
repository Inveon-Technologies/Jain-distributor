# Deploying Jain Distributor to production (AWS EC2)

One Linux server runs the whole stack with Docker Compose. GitHub Actions tests every change and deploys
`main` to it automatically, with a database backup before each deploy and an automatic rollback if the new
version is not healthy.

```
Internet ──443/80──► Caddy (automatic HTTPS, security headers)
                       ├─ /api/*, /health* ─► api  (Express, non-root, read-only)
                       └─ everything else  ─► web  (Next.js, non-root, read-only)
                                               db   (PostgreSQL 16, internal network only)
```

## How a change reaches production

```
pull request ─► CI/CD: lint, typecheck, 170+ API tests, web tests, secret scan, shellcheck, hadolint,
                       npm audit, image build, Trivy scan, end-to-end test of the real production stack
merge to main ─► same checks ─► push tested images to GHCR (sha-<commit>, main)
              ─► "production" environment (optional manual approval)
              ─► deploy.sh on the server: backup DB ─► pull ─► restart ─► health check
                     └─ unhealthy? automatic rollback to the previous release
              ─► GitHub checks the live site; unhealthy? rollback again
```

| File | Purpose |
| --- | --- |
| `docker-compose.prod.yml` | Production stack: db, api, web, caddy, hardened (non-root, read-only, no capabilities, memory limits, private DB network) |
| `caddy/Caddyfile` | HTTPS + routing + security headers; `www.` redirect is added automatically for a real domain |
| `.env.production.example` | Template for the server's `.env` (secrets live only on the server) |
| `setup-server.sh` | One-time (re-runnable) server hardening and preparation |
| `deploy.sh` | Deploy / rollback / status / backup on the server, used by GitHub Actions |
| `jd-ssh-gate` | Restricts the GitHub deploy key to `deploy.sh` commands only (no shell) |
| `backup-db.sh` / `restore-db.sh` | Verified nightly `pg_dump` (optional copy to S3) and a guarded restore |
| `update-server.sh` | Fallback: build on the server and deploy without GitHub Actions |

---

## Part 1 – AWS console (once)

1. **Elastic IP.** EC2 → Elastic IPs → *Allocate* → *Associate* with the instance. A normal public IP
   (like `15.134.156.29`) changes whenever the instance stops. Use the Elastic IP everywhere below.
2. **Security group** of the instance, inbound rules:

   | Type | Port | Source |
   | --- | --- | --- |
   | HTTP | 80 | `0.0.0.0/0` and `::/0` |
   | HTTPS | 443 | `0.0.0.0/0` and `::/0` |
   | Custom UDP | 443 | `0.0.0.0/0` (HTTP/3, optional) |
   | SSH | 22 | **My IP**, plus `0.0.0.0/0` for GitHub Actions *unless* you do the optional step 6 |

   Delete any rule for 3000, 4000 or 5432; nothing else needs to be reachable.
3. **Instance size:** at least `t3.small` (2 GB RAM) with a 20 GB+ `gp3` disk. Ubuntu 22.04 or 24.04.
4. **IMDSv2:** Instance → Actions → Instance settings → Modify instance metadata options → *IMDSv2 Required*.
5. **Disk snapshots:** EC2 → Lifecycle Manager → create a daily EBS snapshot policy for the instance's volume
   (keeps 7). This is your whole-server backup on top of the database dumps.
6. *(Optional, recommended)* **Close SSH to the internet.** Let GitHub open port 22 only to its own runner
   for the length of a deploy:
   * IAM → Identity providers → add OpenID Connect provider `https://token.actions.githubusercontent.com`,
     audience `sts.amazonaws.com`.
   * IAM → Roles → create a role for that provider with this trust condition
     `token.actions.githubusercontent.com:sub` = `repo:Inveon-Technologies/Jain-distributor:environment:production`
     and an inline policy allowing `ec2:AuthorizeSecurityGroupIngress` and `ec2:RevokeSecurityGroupIngress`
     on the instance's security group ARN.
   * Add the GitHub variables `AWS_DEPLOY_ROLE_ARN`, `AWS_REGION`, `AWS_SECURITY_GROUP_ID` (Part 3), then
     remove the `0.0.0.0/0` SSH rule.
7. *(Optional)* **Off-site DB backups:** create a private S3 bucket, give the instance an IAM role with
   `s3:PutObject` on `arn:aws:s3:::<bucket>/jain-distributor/*`, and set `BACKUP_S3_URI` in `.env`.

## Part 2 – On the server (once)

On **your own computer**, create the key GitHub Actions will deploy with:

```bash
ssh-keygen -t ed25519 -f jain-deploy -C "github-actions-deploy" -N ""
```

Copy this repository's `deploy/` folder to the server and run the setup script:

```bash
scp -i your-aws-key.pem -r deploy ubuntu@15.134.156.29:~/jain-deploy
ssh -i your-aws-key.pem ubuntu@15.134.156.29

# on the server; paste the ONE line from jain-deploy.pub between the quotes
sudo DEPLOY_PUBKEY="ssh-ed25519 AAAA... github-actions-deploy" bash ~/jain-deploy/setup-server.sh
```

The script is safe to re-run and keeps existing data and `.env`. It installs Docker, turns on automatic
security updates, the firewall (only 22 rate-limited, 80, 443) and fail2ban, disables SSH passwords and
root login (only after checking that `ubuntu` has a key, so you cannot lock yourself out), creates the
`deploy` user whose key can only run `deploy.sh`, and schedules the nightly verified backup at 02:30.

Fill in the settings (secrets for the database and JWT are already generated):

```bash
sudo -u deploy nano /opt/jain-distributor/.env
```

* Without a domain yet: `DOMAIN=:80` and `CORS_ORIGINS=http://15.134.156.29`
* With the domain (see Part 5): `DOMAIN=jaindistributor.in` and `ACME_EMAIL=you@example.com`
* `ADMIN_EMAIL`, `ADMIN_PASSWORD`: the first admin login (12+ characters)

Print the server's SSH host key for GitHub (run on **your computer**), and compare its fingerprint with the
one the server shows so you know it is really your server:

```bash
ssh-keyscan -t ed25519 15.134.156.29                              # -> DEPLOY_KNOWN_HOSTS
ssh ubuntu@15.134.156.29 ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub   # fingerprint to compare
ssh-keyscan -t ed25519 15.134.156.29 | ssh-keygen -lf -
```

**Already running the old setup?** Run the same `setup-server.sh` command: it keeps `.env`, the data volume
and backups, adds `IMAGE_PREFIX` to `.env`, and replaces the old unrestricted deploy key entry with the
restricted one. The next deploy switches the stack to the tested GHCR images.

## Part 3 – GitHub (once)

**Settings → Environments → New environment `production`:**

* *Deployment branches and tags:* **Selected** → add `main` and tag pattern `v*.*.*`.
* *Required reviewers* (optional): add yourself if every deploy should wait for a click.
* *Environment secrets:*

  | Secret | Value |
  | --- | --- |
  | `DEPLOY_HOST` | `15.134.156.29` (your Elastic IP) |
  | `DEPLOY_USER` | `deploy` |
  | `DEPLOY_SSH_KEY` | whole content of the **private** key file `jain-deploy` |
  | `DEPLOY_KNOWN_HOSTS` | the `ssh-keyscan` line from Part 2 |
  | `DEPLOY_PORT` | only if SSH is not on 22 |

* *Environment variable (or secret):* `APP_URL` = `http://15.134.156.29` (later `https://jaindistributor.in`).

Then delete the local `jain-deploy` private key, or keep it in a password manager.

**Settings → Secrets and variables → Actions → Variables (repository):**

| Variable | Value |
| --- | --- |
| `DEPLOY_DISABLED` | set to `true` only to pause automatic deploys (every green push to `main` deploys by default) |
| `AWS_DEPLOY_ROLE_ARN`, `AWS_REGION`, `AWS_SECURITY_GROUP_ID` | only for Part 1 step 6 |
| `SECURITY_STRICT` | `true` once the Next 16 / zod 4 upgrades are done, to make vulnerability findings block merges |
| `NEXT_PUBLIC_API_URL` | leave unset (the web app calls the API on its own origin) |

**Settings → Rules → Rulesets → New branch ruleset** for `main` (Default branch):

* Restrict deletions, Block force pushes, Require a pull request before merging
  (1 approval if someone else reviews; 0 if you work alone).
* Require status checks to pass, *Require branches to be up to date*, and add:
  `Web – lint, typecheck, unit tests, build`, `API – lint, typecheck, tests, build`,
  `Security – secrets, dependencies, scripts, Dockerfiles`, `Build, scan and end-to-end test images`.

**New tag ruleset** for `v*.*.*`: restrict creation, update and deletion to admins (bypass list).

**Settings → Code security:** turn on Dependabot alerts and Dependabot security updates (the weekly update
PRs are configured in `.github/dependabot.yml`), and secret scanning / push protection if your plan has it.

**Settings → Actions → General:** *Workflow permissions* = **Read repository contents and packages**
(each workflow asks for exactly the extra rights it needs).

Make sure every member of the GitHub organization uses two-factor authentication.

## Part 4 – First deploy

Merge the pull request. **Actions → CI/CD** runs; the *Deploy to production* job waits for your approval
if you added reviewers, then deploys and checks `APP_URL`. Afterwards:

```bash
curl -fsS http://15.134.156.29/health/ready      # {"status":"ready","database":"up"}
ssh ubuntu@15.134.156.29 sudo -u deploy /opt/jain-distributor/deploy.sh status
```

GHCR packages `jain-distributor-api` / `-web` appear under the organization's *Packages*; keep them
**private**. If the first image push fails with "permission denied", open each package → *Package settings*
→ *Manage Actions access* → add this repository with *Write*.

## Part 5 – Domain and HTTPS

1. At the registrar, create **A** records `@` and `www` → the Elastic IP; delete other `A`/`AAAA` records for
   them (a stale `AAAA` breaks the certificate). Check: `dig +short jaindistributor.in`.
2. On the server: `sudo -u deploy nano /opt/jain-distributor/.env` → `DOMAIN=jaindistributor.in`,
   `ACME_EMAIL=...`, and delete the `CORS_ORIGINS=` line.
3. In GitHub, set `APP_URL=https://jaindistributor.in`.
4. Redeploy the running version: **Actions → Deploy → Run workflow**, action `deploy`, tag = the `TAG`
   shown by `deploy.sh status`. Caddy gets the Let's Encrypt certificate within a minute, redirects HTTP to
   HTTPS and `www.` to the bare domain, and sends HSTS.

No image rebuild is needed: the web app calls `/api/v1` on whatever origin it is served from.

## Everyday operations

| Task | How |
| --- | --- |
| Deploy | Merge to `main` |
| Versioned release | Add `## [1.2.0]` to `CHANGELOG.md`, then `git tag v1.2.0 && git push origin v1.2.0` (promotes the tested images, creates the GitHub Release, deploys) |
| Roll back | **Actions → Deploy → Run workflow → rollback**, or on the server `sudo -u deploy /opt/jain-distributor/deploy.sh rollback` |
| Deploy an older build | **Actions → Deploy**, action `deploy`, tag `sha-<full commit id>` or `1.1.0` |
| Status / logs | `sudo -u deploy /opt/jain-distributor/deploy.sh status`; `cd /opt/jain-distributor && sudo -u deploy docker compose -f docker-compose.prod.yml logs -f --tail=100 api` |
| Backup now | `sudo -u deploy /opt/jain-distributor/deploy.sh backup` (files in `/opt/jain-distributor/backups`, 14 days) |
| Restore | `cd /opt/jain-distributor && sudo -u deploy ./restore-db.sh backups/<file>.sql.gz` (takes a safety backup first) |
| Rotate the JWT secret | new `JWT_SECRET` in `.env` (`openssl rand -hex 32`), redeploy; everyone signs in again |
| Rotate the deploy key | new key pair, re-run `setup-server.sh` with the new `DEPLOY_PUBKEY`, update `DEPLOY_SSH_KEY`, remove the old line from `/home/deploy/.ssh/authorized_keys` |
| Uptime alert | Point a free monitor (e.g. UptimeRobot) at `https://jaindistributor.in/health/ready` |

Rollback restores the previous images and config files, not the database schema. Migrations in this
project only add things, so the older version keeps working; if data has to go back too, restore the
backup that `deploy.sh` took at the start of the failed deploy.

## Security notes

* Secrets exist only in GitHub environment secrets and in `/opt/jain-distributor/.env` (mode 600). Nothing
  secret is in the repository; CI scans the full history for leaked secrets on every run.
* The GitHub deploy key cannot open a shell: `authorized_keys` and `sshd` both force `jd-ssh-gate`, which
  only accepts `deploy <tag>`, `rollback`, `status` and `backup`. The registry token it receives is valid
  for that one workflow run and is logged out right after the pull.
* The `deploy` user is in the `docker` group, which is root-equivalent on that machine. Protect the
  `production` environment (branch rules, reviewers) accordingly.
* Next.js 14 has published advisories that are only fixed in Next 16 (mostly in the image optimizer,
  server actions and middleware). The image optimizer is disabled and blocked at Caddy, and the app uses
  no server actions or middleware; upgrading to Next 16 (and zod 4 in the API) is the remaining fix.
