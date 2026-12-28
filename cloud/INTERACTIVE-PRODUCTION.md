# Interactive pages in production

Prepared, not applied. Pages stay off until both parts below exist: the address
they open on (`INTERACTIVE_URL`) and a verifier. With only the first, nothing in
the chat changes.

## The pages' own address

`https://pages.48207316.xyz`, on a domain used for nothing else and never given a
cookie. A subdomain of learnbetter.dev isn't enough: browsers count it as the same
site and may run it in the app's process. Terraform refuses one.

`interactive_domain` in the ignored `terraform.tfvars` turns it on. It makes a
certificate and an API Gateway mapping to the existing API, and sets
`INTERACTIVE_URL` on the web and chat functions. On that host `proxy.ts` answers
`/interactive.html` with the loader, `/embed.html` with the frame for videos and
pages of other sites in notes (`NOTES.md`), and everything else, `/health`
included, with 404. On the app's hosts both are a 404. DNS stays at Namecheap.

In this order, from `cloud/terraform`, reviewing each plan before applying it:

1. Add `interactive_domain = "pages.48207316.xyz"` to `terraform.tfvars`.
2. Plan and apply `-target=aws_acm_certificate.interactive`. It makes only the
   certificate.
3. `terraform output -json interactive_certificate_dns` gives one CNAME. At
   Namecheap, in the Advanced DNS of 48207316.xyz, add:

   | Type | Host | Value | TTL |
   | --- | --- | --- | --- |
   | CNAME | `_<id>.pages` (the name without `.48207316.xyz.`) | `_<id>.<id>.acm-validations.aws` | Automatic |

   Keep it for good: AWS renews the certificate through it.
4. Release the app: `npm run package`, then plan and apply
   `-target=aws_cloudformation_stack.notes`. The stack changes in place. Doing
   this first keeps Terraform from replacing the mappings of learnbetter.dev.
5. A full plan now adds the validation, the domain name and its mapping. Apply it;
   it waits until AWS has seen the CNAME.
6. `terraform output -json interactive_dns_target` gives the second record:

   | Type | Host | Value | TTL |
   | --- | --- | --- | --- |
   | CNAME | `pages` | `d-<id>.execute-api.ap-southeast-2.amazonaws.com` | Automatic |

7. Check that `https://pages.48207316.xyz/interactive.html` answers 200, that
   `/` and `/health` there answer 404, and that
   `https://learnbetter.dev/interactive.html` answers 404.

Leave Namecheap's parking records for `@` and `www` out: nothing is served there.
A stored page is sealed, so the loader and old pages must stay compatible.

## The verifier

Not built yet. A Lambda of its own, because it runs untrusted code:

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

## Cost

The address costs nothing beyond the domain: certificate and mapping are free,
and a page load is one small request. The verifier at 3 GB costs about $0.00005 a
second, so $0.001 for a 20-second check, up to three a page. The model is what
costs: at most $0.50 a page, within `AiMonthlyUsd`.

## Still to do

- Build and deploy the verifier, and give `clients.ts` a `verify` that calls it.
- Decide who is told when many pages fail. The log has a line for each failure
  with its reason and cost, and no content.
