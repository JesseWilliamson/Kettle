# Kettle web entry points

The hosted Worker serves the public homepage at `/`, the notebook at `/app`, and the privacy and support pages at `/privacy` and `/help`. Keep the notebook on the same origin to retain access to local browser storage. Legacy sample links still work. The installed app keeps its original manifest ID and opens the editor directly.

The interactive tour in `home/` uses fictional notes and prepared replies. It has no access to a user’s vault and makes no AI calls. The editor and signed-in sync keep their existing permission boundaries.

## Verification

From the repository root with Node 24, run these commands.

```sh
node --test hosted/home.test.mjs
node sync-server-test.mjs
```

The first suite builds a temporary Worker using a small client fixture when no compiled client is present. The second checks sync behaviour with synthetic users and an in-memory bucket.

## Updating the hosted site

Copy `home/`, `home.test.mjs`, `build.mjs`, `worker.mjs`, `sw.js` and `slate.svg` together to the site checkout. Keep its hosting manifest and current compiled `client.html`. When updating the editor itself, build it from the repository root and use the resulting single-file `dist/index.html` as `client.html` in that checkout. Run `node build.mjs` and `node --test home.test.mjs` there before publishing. Review the tour and privacy notice whenever provider behaviour changes.
