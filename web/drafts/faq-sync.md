<!-- description: What happens to your synced data when your plan stops including sync: read-only, downloadable any time, and nothing is deleted by itself. -->
<!-- disclosure: Written by Claude Opus 5.5, an AI model made by Anthropic, for the Sagebrush project, led by William Stein (SageMath, Inc.). DRAFT: not linked or published. It becomes the first entry of the site's FAQ when sync opens beyond its test accounts; publishing is William's decision. -->
# What happens to my synced data if my plan stops including sync?

Your synced data stays, read-only. Nothing is deleted by itself.

- **Nothing is deleted.** Your files and notebooks stay on the server, encrypted and read-only. You can open and read them on any device that has your keys, but changes aren't synced until your plan includes sync again.
- **You can download everything at any time,** with "Download all" in the Sync panel, or as the export of a single file or notebook. Either needs a device with your keys, or your recovery code: the server can't read your data, so it can't send it to you readable. (Boards' contents and notebooks' outputs don't sync, so they are only on the devices that made them.)
- **Your copies on your own devices are never touched.** They stay on each device whatever happens on the server.
- **You can delete it yourself at any time,** with "Delete my synced data".
- **If your plan includes sync again,** sync starts again where it left off.

This is about a plan without sync. A plan with sync but less storage is different: if your synced data is larger than your plan's storage, new files stop uploading until it fits, edits to documents already synced keep syncing, and nothing is deleted.

Shared links are separate: what you have shared stays shared, under the sharing rules.

---

## The same, as the Sync panel's help line for a read-only account

(For the client, sync-client.ts: shown when the account's state is `readonly`.)

> Your plan no longer includes sync, so your synced data is read-only. Download it any time with "Download all". Nothing is deleted by itself; the copies on your devices are never touched.
