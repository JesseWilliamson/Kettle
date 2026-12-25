# Fillament account pilot

This optional server runs the web client on a separate HTTPS origin. The existing private preview and Linux package still use the original private host. No AWS resources have been created. The Cognito configuration and service files are templates for a pilot and have not been applied to AWS.

## First launch

Use one Linux Lightsail instance in Sydney with a static address, a dedicated DNS name, Caddy, Node 24 and a persistent disk. Start with invited testers and a small vault. Set a billing alert and a transfer alert before allowing inbound traffic. Monitor free disk space, memory and backup age. Budget alerts do not cap spending. Keep public signup off until abuse controls and account deletion are in place.

1. In ap-southeast-2, validate and create the identity stack from accounts/cognito.yaml. Supply the new origin such as https://notes.example.org and an available Cognito prefix. Keep this origin separate from previews or any previous service worker. The template retains the user pool if the stack is deleted. Invite pilot users by email and confirm email ownership before granting verified status. Test the temporary password, verified email claim and forgot-password flow. Cognito account recovery cannot recover a lost vault key.
2. Build with npm ci and npm run build. Run npm ci --prefix accounts and npm test --prefix accounts, then node accounts/browser-test.mjs. Deploy dist/index.html, hosted/worker.mjs and accounts/ under /opt/slate. Install server dependencies with npm ci --prefix /opt/slate/accounts --omit=dev. No operator AWS keys are needed on this server.
3. Configure /etc/slate.env with the public origin and stack outputs. Replace the examples below. Install accounts/slate.service as a systemd unit and verify the Node binary path. Start one process. The SQLite database lives in /var/lib/slate. Session restart requires a fresh login.
4. Replace notes.example.org in accounts/Caddyfile, validate the proxy configuration and route the domain to the instance. Expose only HTTP and HTTPS publicly. Restrict administration to a trusted network. The Node listener is loopback-only. Keep request bodies, cookies, OAuth callbacks and vault headers out of logs. Apply per-client request limits at the edge before opening registration.
5. Sign in with two test accounts and test the same folder name, account switching, expiry while editing, recovery and concurrent sync. Exercise real iOS, Android and Linux browsers. Export a vault ZIP from the preview before switching hosts. Use a separate copy, import into a folder, create a fresh encrypted vault and compare the files after a second client joins. Existing preview data and credentials do not migrate automatically.

```ini
SLATE_ORIGIN=https://notes.example.org
COGNITO_ISSUER=https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_EXAMPLE
COGNITO_CLIENT_ID=replace-with-ClientId
COGNITO_DOMAIN=https://replace-with-prefix.auth.ap-southeast-2.amazoncognito.com
```

## What is protected

Cognito handles passwords. The server uses an authorization code, PKCE, single-use state, a nonce and signature checks. It requires a verified email. The account key derives from the issuer and subject. A secure HttpOnly cookie references an in-memory session lasting at most one hour. The service overwrites the preview identity header before invoking the sync handler. The user ID sent by the client only detects a session switch. It grants no authority.

Sync encrypts file paths and content on the client. The server stores encrypted snapshots, account and vault identifiers, a verification digest and revisions. It can observe size and timing. Manual sync currently allows eight snapshots for distinct vaults per account, each with at most 12 MiB encoded plaintext. Each successful write replaces that vault's previous snapshot. Local device storage is partitioned by account in the UI but remains readable by someone with access to the browser profile. Use separate OS or browser profiles on shared machines. The account build needs a live session for a cold start. An already open vault can be edited during network loss.

## Operational limits and rollback

This is a single-node pilot. Sessions and pending login flows are memory-only. Move encrypted blobs to object storage with conditional writes before scaling out. Consider Postgres for memberships, billing and shared workspaces when those are needed. Keep the current account namespace and revision checks during migration.

Create regular encrypted off-host backups with SQLite's online backup API. Copying just the main database file while WAL mode is active can miss recent changes. Restore into an isolated directory and test integrity, account separation and decryption with test keys. Old revisions can trigger rollback protection. Preserve affected clients and backups before reconciling. Roll back the application by restoring the previous code and compatible schema. Never automatically replace user data on rollback.

Before a public launch, verify real provider email delivery and logout, add rate limiting and storage monitoring, implement user deletion and retention controls, test disaster recovery and arrange an independent review of account isolation and encryption. The Electron broker remains restricted to the original private host. A separate desktop authorization flow and packaging are required for the new host.

## References

- [Lightsail plans](https://aws.amazon.com/lightsail/pricing/)
- [Cognito pricing](https://aws.amazon.com/cognito/pricing/)
- [User pool app clients](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cognito-userpoolclient.html)
- [Neon plans](https://neon.com/pricing)
