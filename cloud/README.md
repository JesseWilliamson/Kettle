# Kettle Notes on AWS and Neon

Build the local archive first following Rebuild below. This package supports staged deployments. If NeonAuthUrl is empty, /health stays available, / displays a setup page and account and vault operations return 503. To activate the app, update the existing stack with the branch auth URL after trusting its exact Site origin in Neon. The build creates the Lambda archive used by the Sydney CloudFormation template. Nothing in the archive is a live AWS credential, Neon key or user vault.

## Optional hosted AI

[Enable Neon AI Gateway and account limits](AI.md) for signed-in chat and Study. The provider stays disabled until the operator supplies a secret ARN. Enabling it requires a quota database and prepaid credits.

## How it works

- API Gateway HTTP API forwards the app, sign-in and sync requests to one ARM64 Lambda. Lambda serves a compressed HTML bundle with a verified account scope. No always-on server, NAT gateway, load balancer or separate auth database is needed on AWS.
- Neon Auth handles email OTP sign-in, account creation and sessions. Sign-in and sync only require the public branch auth URL. Each protected request checks the upstream session and requires a verified email. Browser-visible login responses omit tokens. Session cookies use Secure, HttpOnly and SameSite=Lax.
- Sync is manual. The client encrypts the vault with the existing Kettle protocol. The server checks the user, vault proof and revision, then signs an S3 transfer for 90 seconds. The upload signature binds the length, checksum, metadata and write condition. URLs are bearer credentials until expiry and must stay out of logs. The bucket retains noncurrent versions for seven days. The app checks for eight vaults per account before creating another. This check is not a transactional quota.
- Notes on the existing site stay there. Moving to a new origin creates new browser storage. Back up notes and attachments and test importing a copy. Keep the recovery key outside the vault. Signing out leaves device files and recovery history on disk. FSRS scheduling state remains local. The iOS project and desktop app have not been migrated to this login.

## Deploy from the local archive

1. Create a dedicated Neon project, enable Managed Better Auth on its production branch and check that email OTP sign-in and sign-up are enabled. Record the branch auth URL ending in /auth. Start with a test account. Configure a production mail sender and limits before broad use.
2. Upload cloud/lambda.zip to a private deployment bucket in ap-southeast-2 using a unique key containing its SHA256. The bucket is for releases, separate from the user vault bucket created by the stack.
3. In CloudFormation in ap-southeast-2, deploy cloud/stack.yaml as kettle-notes. Supply ArtifactBucket, ArtifactKey and NeonAuthUrl. The IAM role permits Lambda to log and access its own snapshot bucket. Review the IAM changes before granting CAPABILITY_IAM.
4. Add the exact Site output to the Neon Auth trusted domains. No wildcard. Check /health, then sign in from the root URL. A live OTP, cross-account denial, logout and browser-to-browser encrypted sync test are required before migrating data. API throttles are best-effort, not a spending cap. Configure billing alerts and abuse monitoring before onboarding other users.
5. Roll back code by deploying the previous immutable artifact key. Never switch Neon projects without an identity migration. Stack deletion retains the vault bucket and Neon project. These can incur ongoing charges.

## Rebuild

From the source root with Node 24 and zip installed, run npm ci --ignore-scripts and npm run build. In cloud run npm ci --ignore-scripts, node build.mjs, then npm test. Run cfn-lint stack.yaml -r ap-southeast-2. The tests use synthetic identities and storage. Rebuild after editing the web client. The standalone web build without the server has no Neon session.
