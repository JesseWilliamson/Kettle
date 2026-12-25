# Interactive pages in production

A draft. Nothing here has been bought, registered or deployed.

## A domain for the pages

Its own registrable domain, used for nothing else and never given a cookie. A
subdomain of fillament.xyz isn't enough: browsers count it as the same site and
may run it in the app's process.

It serves one static file, `/interactive.html` (`LOADER_HTML`), from a private
bucket behind a CDN, with exactly the headers from
`loaderHeaders("https://fillament.xyz")`. Everything else is a 404. All of the
headers matter; `Origin-Agent-Cluster: ?1` and the policy most. Keep the CDN
from adding scripts or rewriting HTML. Turn access logs off, or keep them short.

The file changes only with `loader.ts`. A page is stored sealed, so the loader
and old pages must stay compatible.

The app's policy gains `frame-src https://<domain>/interactive.html`: the full
address, not the origin, and nothing else in that directive.

## The verifier

A Lambda of its own, because it runs untrusted code:

| | |
| --- | --- |
| Input, output | `{ html, checks }` in; the report, with screenshots as base64, out |
| Permissions | Its own role, allowed only to write its log. No S3, secrets or model access |
| Network | A VPC subnet with no route out and a security group with no outbound rules. A function outside a VPC can reach the internet |
| Environment | No secrets. `verify` starts the browser with a clean environment regardless |
| Memory, time | 3 GB and 60 seconds to begin with. `verify` stops itself at 45 seconds and 1.2 GB |
| `/tmp` | 1 GB: Chromium unpacks to 194 MB |
| Concurrency | A low reserved number, such as 5, to cap cost |
| Reuse | A warm function keeps its files and memory. The browser is killed and its folder deleted each time; to be stricter, end the process after each call |

Chromium's own sandbox can't run in Lambda, so a page that breaks out of the
renderer lands in the function as its user. It would find the role's temporary
credentials there, which is why the role must be able to do nothing.

Size: `@sparticuz/chromium` holds 66 MB of compressed files, over the 50 MB
direct upload limit, so publish the layer through S3. It fits the 250 MB unpacked
limit for a function with its layers. A container image also works.

The chat function gets one new permission: `lambda:InvokeFunction` on the
verifier. The answer must stay under Lambda's 6 MB; five screenshots of a normal
page are well below 1 MB.

## The chat function

A page takes up to 180 seconds, and the reply still has to be written after it.
The chat function's timeout is already 300 seconds; that leaves two minutes for
the teacher, which is enough but not generous. The progress event every ten
seconds keeps the connection open.

## Still to decide

- The domain.
- Whether $0.50 a page stays, after measuring.
- Who is told when many pages fail. The log has a line for each failure with its
  reason and cost, and no content.
