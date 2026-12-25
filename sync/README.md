# Fillament encrypted sync preview

Use the packaged desktop application or the private hosted app. The standalone HTML file has no sync connection. Sync is manual and uses Fillament's own protocol. It does not connect to Obsidian Sync.

## First connection

1. Make a separate backup of each device's local folder. Start with a small test vault.
2. Open a folder and choose **Settings → Sync → Encrypted sync**. In the desktop app, click **Sign in** and finish the private site's sign-in flow. Both devices need the same private account.
3. On one device, choose **Create new**. Copy the generated recovery key to a password manager. Confirm it is saved and click **Create encrypted vault**.
4. On the next device, open an empty folder, choose **Join existing**, enter that same key and select **Join and sync**. Joining a non-empty folder can upload local files.
5. Click **Sync now** after editing and again on the receiving device. The lock button forgets the key from memory. Keep the recovery key safe between sessions. There is no server-side key recovery.

The desktop sign-in window uses a separate, temporary Electron session. Sign out to discard its local session. Disconnecting a folder removes its local sync checkpoint and leaves local documents and the remote snapshot intact. Disconnecting also removes that device's rollback protection until it establishes a new trusted checkpoint.

## What gets merged

- Markdown notes, canvases, bases and new supported attachments are included. Hidden files and folders, app settings, plugins and empty folders are excluded. Do not put secrets in this folder that you do not want uploaded in encrypted form.
- Matching versions transfer without duplicate files. Two different edits keep the server version at the original path and retain the local version in a conflict copy. If one device deletes a note while another edits it, the original is removed and the edited version is retained as a conflict copy.
- Ordinary note deletions propagate. Existing attachments must be reconciled manually if changed or removed. Restore the original attachment, then import a second copy under a different name.
- The encoded plaintext snapshot can occupy up to 12 MiB. Attachment wrapping, JSON, paths, deletion records and history all count. The encrypted payload cap is 17 MiB. No more than 50,000 paths including deletion records are allowed. A changed snapshot transfers the whole vault.
- On an interrupted sync, verify both copies before editing. Review **File recovery** for interrupted moves. Keep the same recovery key. If an initial creation was accepted by the server before a local failure, use **Join existing** with that key.

## Security and failure boundaries

Web Crypto generates 32 random key bytes. HKDF-SHA-256 separates routing, server authorization, snapshot encryption and checkpoint encryption. Each encrypted packet uses a fresh random 16-byte salt, a 12-byte nonce and AES-256-GCM with a 16-byte authentication tag. The format, purpose, vault identifier and revision are authenticated. File names and file contents are encrypted before transfer. The server sees the private account, opaque vault identifier, authorization proof, timing, revision and ciphertext size.

The local checkpoint pins the revision, digest and encrypted per-file hash baseline. A linked device checks for missing records, older revisions, mismatched history and divergent snapshots. The lineage covers 4,096 preceding revisions. A device farther behind must verify a current backup before rejoining. A first join cannot detect a stale but valid snapshot presented by the server. Separate devices cannot independently rule out a server maintaining multiple histories.

The client retries compare-and-swap conflicts up to three attempts. Remote publication and local filesystem changes are separate operations. A failed local commit can leave the remote vault ahead. Local files and recovery snapshots remain readable in the user's device profile. The key and plaintext are accessible to a compromised client or malicious replacement app. This preview has no independent cryptographic audit.

## Local verification

- Run `node sync/model-test.cjs` for cryptography, endpoint validation, rollback, contention, conflicting changes and size limits.
- Run `node sync/ui-test.cjs` for manual activation, key handling and interrupted sync.
- Build with `npm run build`, then run `node sync/app-test.cjs` for two Chromium profiles and temporary origin-private folders.
- Run `npx electron sync/desktop-test.cjs` in a graphical session to test sign-in isolation and redirect handling with a synthetic HTTPS service.

These tests do not use your credentials, exercise live single sign-on or establish production readiness.
