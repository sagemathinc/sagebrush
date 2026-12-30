<!-- description: Publishing a notebook or a talk as a link that anyone can open, run and copy; your shares; quick links. -->
# Sharing

Open **File ▸ Share…** to share a notebook. The window has three tabs: **Link** publishes it as a link, **Download** saves it as a file, and **Quick link** puts its code and text in the link itself.

## Publish a link {#publish}

On the **Link** tab, **Publish link** puts this notebook on a page of its own at sagebrush.space/s/…, with its outputs and the data files you choose. Anyone with the link can view it, run it in their own browser and copy it. The link is copied for you.

- Publishing needs you to be signed in: **Sign in** appears in the dialog when you aren't.
- What you publish counts against your plan's storage, which sync uses too, and a notebook larger than your plan's largest file can't be published.
- The **Download** tab saves the notebook as an .ipynb file, or with the files it uses as one .zip, to send any way you like; Jupyter or Sagebrush opens it. It needs no account and works on every site.
- A site that can't publish, such as `sagebrush notebook` on your own computer, says so in the dialog and still offers a quick link. Publish from [sagebrush.space](https://sagebrush.space/) instead. In the desktop app, **Share…** isn't available: upload the notebook and the files it uses to sagebrush.space and share it there.
- **Options** holds the title, the byline, the license, the edit history and the files; its summary line shows what you'll share. The files the notebook's code uses are included for you when Sagebrush can find them. **Add files…** shows them, and its search finds any other file to include.
- **Author(s)** is shown on the page as "by …", exactly as you type it: one name, several, or none. Leave it empty for no byline. Sagebrush never fills it in from your account.
- **License** starts as "None given": what you share is then governed by [CoCalc's policies](https://cocalc.ai/policies). Choose a license if you want one to apply.
- Each publish is a version. The window says which version the link shows and whether you've changed the notebook since; when you have, **Publish version 2** (and so on) puts the new version at the same link, with the title and byline you gave last time unless you change them. Someone who opens the link sees the newest version.
- Every version also has a link of its own that never changes: **Copy a link to this version only** in the link's **⋯** menu, or under **Your shares ▸ Versions**.
- **Include edit history (TimeTravel)** publishes the notebook's history up to this version, so readers can play it back with **▶ History**. It's off unless you check it, and it can contain text you later deleted.
- Anyone who has the link can open the page, run it and copy it, and can pass the link on. A public link isn't private: what keeps it from strangers is only that they don't have it.
- **Publishing is separate from your own files.** What you publish is a copy made from this browser, and anyone with the link can read it. If the link is public, so can Sagebrush's server and the people who run it. Where a site offers sync, your synced files are end-to-end encrypted ([Storage](storage#encryption)), and stay that way: publishing never reads them from the server.
- Shared pages ask search engines not to list them. Search engines may ignore that request; anyone with the link can still open the page.
- Before you publish, check everything that goes with it: the code and text, the outputs, the data files you chose (for a folder or a talk, the files left ticked), and the edit history if you include it.
- Nothing runs on its own: a visitor's browser runs the notebook's code only when they run it (with **Run all**, for example), in a sandboxed frame apart from the page.

## Private and public links {#kinds}

In the Agents page's Share window you choose what the link is before anything is sent, and the link says it afterwards.

- **Private link:** anyone with the link can read this. Sagebrush's servers can't. The page encrypts the notebook, its files, the title, the authors and the license before they are uploaded. The key is in the link itself, after the `#`, and isn't sent to Sagebrush. Sagebrush does learn that there is a private link, whose it is, how many files it has and how large each is, and when it is opened and from which address. Private links come with a plan or a trial.
- **Public link:** anyone with the link can read this, and so can Sagebrush.
- **What a private link rests on:** the page that encrypts and opens it comes from Sagebrush each time you load it, so you trust that page. Whoever has the whole link can read it and can pass it on.
- **Keep a private link.** Only the browser you made it in can show it again or give it a new version, until you sign out there. Signing out says so first, with **Copy the links** beside it. If another account signs in there, the page asks before it removes them. If the link is lost, nobody can bring back its key, Sagebrush included.
- **A link stays what it is.** To change from one to the other, choose **Make a private link instead…** or **Make a public link instead…** in the link's **⋯** menu. That makes a new link, and then asks whether to end the one you had. What was public may already have been copied.
- **If a private link can't be made, nothing is shared:** the window says why, and never makes a public one in its place.
- When your plan or trial ends, your private links go on opening for others for 30 days. After that they open for nobody else, and never become public. They get no new versions until you have a plan again; then they open again at the same address. You can delete them at any time.

## Copy to my workspace {#copy}

On a published notebook's page, **Copy to my workspace** puts the notebook, with its data files, in your own files in this browser and opens it, ready to edit. Your first change on the page makes this copy too. A data file you already have there is kept. No account is needed. Next time, the button reads **Open my copy**.

Code brought in from a link can't change your files until you allow it.

## Share a talk {#talk}

In the LaTeX editor, **File ▸ Share…** shares a talk with the files it uses, because the talk's code can read them. The dialog lists the files it uses, ticked, and the other files in its folder, unticked; a file that looks like it holds a key or password is never ticked for you. Tick any the talk needs that weren't found, and untick any you don't want to publish. Each talk or notebook left ticked gets its own link, and the one you shared from is listed first.

On the shared page, a visitor sees the slides with your results. **Run** runs the talk's code in their own browser, and **Copy to my workspace** copies the talk's folder into their files.

## Share a folder {#folder}

In the file browser, **⋯ ▸ Share folder…** on a folder shares the notebooks and data files in it, ticked; a file that looks like it holds a key or password is never ticked for you. Untick any you don't want to publish. Each notebook or LaTeX document left ticked gets its own link. **Download as .zip** downloads the ticked files instead, to send any way you like. **Share folder…** isn't offered in the desktop app or under `sagebrush notebook`.

## Your shares {#your-shares}

**File ▸ Your shares…**, or the **Your shares** link at the bottom of the Share window, lists everything you've shared, newest first, with **Versions**, **Copy link**, **Open** and **Delete**. **Versions** lists each version with its time and its own link. Deleting a share stops its links working for everyone, and can't be undone. Its files are deleted from Sagebrush's storage too, unless another of your shares uses them. Copies people already made stay theirs. A private link that Sagebrush's server doesn't find is listed as not found: its key stays in this browser until you choose **Forget this key**. If you then share that notebook or folder again, it gets a new link.

## Quick link {#quick-link}

On the **Quick link** tab, **Copy link** makes a link with the cells' code and text inside the link itself: no outputs or files, no account, and nothing sent to a server. It is copied, and the Share window says so, with the link's length. Some apps, such as email and chat, may cut off a very long link; publishing gives a short one.
