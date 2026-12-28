<!-- description: Where Sagebrush keeps your files in this browser, what leaves it and when, what the Storage panel shows, exporting everything, sync, and who can read what sync keeps. -->
# Storage in this browser

Sagebrush keeps your notebooks, boards and files in this browser, on this device. Open the Storage panel from the meter at the foot of the file browser.

## What leaves this browser {#leaves}

By default your notebook code runs in this browser: Sagebrush doesn't upload its code, its outputs or your files to run it. The page does make ordinary requests to the site, for Sagebrush's own program and libraries and for signing in. Beyond that, these send document contents, contact other sites, or count use:

- **Sync**, when you turn it on: your notebooks' code and text, pictures attached to their text cells, and their TimeTravel history, which includes a record of each run (which cells ran, when and for how long, a fingerprint of each output, the values of controls, the interpreter's random seed and clock readings, the names and fingerprints of the files present when it started and of those it wrote or deleted, code typed in its console, and the code of another notebook that ran in the same interpreter); your data files' names, contents, sizes and fingerprints; the names of your notebooks, boards and folders, and their moves, renames and deletions; when each change was made, and the name of the agent that made it, if one did; and this device's id and name. They go to Sagebrush's server, under your account, and from there to your other browsers and devices, encrypted so that only your devices can read them (see [Encryption](#encryption)). Cell outputs don't. A self-hosted site doesn't sync: none of this goes to its server. See [Sync](#sync).
- **Publish a link**, **Share folder…** or **share a talk**, each time you publish: each notebook you publish as a file, with its outputs and metadata (such as when each cell last ran), the data files you chose (for a folder or a talk, every file left ticked, subfolders included), the title, byline and license, and the edit history if you include it go to Sagebrush's server (on a self-hosted site, that site's own server), where anyone with the link can open them. See [Sharing](sharing#publish).
- **Push to GitHub**, a test feature offered only on dev.sagebrush.space and on a Sagebrush running on this computer, and off unless it's turned on by hand: the folder's notebooks, without their outputs, its boards and its data files, and the files you delete, go through the push proxy the setting names, with your GitHub token, to a `sagebrush/…` branch of the GitHub repository you chose. After that, while a Sagebrush page is open in that browser, changes are pushed again about every 10 minutes; your GitHub token is saved only in that browser, and sent to the proxy with each push.
- **A computer you connected earlier**, with `sagebrush remote login`: Sagebrush's server still keeps the name it was given then (the computer's hostname, unless you chose one), its public key and the kinds of agent it offered, until you delete your account's data. Nothing goes to that computer through Sagebrush any more.
- **An agent you connect**, through sagebrush-mcp on this computer: in the folders you grant it (**Everything** is ticked to start with), it can list and read your files, their history and earlier versions, which can hold text you later deleted. **May change files**, ticked to start with when the agent asks to change files, lets it write, create, rename, duplicate, delete and restore files and folders, and edit a notebook's cells. **May run code**, ticked to start with, lets it run notebooks and files. It also sees what you type to it. Whether the agent sends what it reads on to an AI service depends on the agent and how it's set up. With **Tasks** on in the Agents page, the documents you give a task are copied to the agent's computer, in `~/.sagebrush/tasks`, and stay there.
- **Pictures from other sites:** showing an image from another site requests it from that site, with its whole URL, which can itself carry information from the document, and, from most of Sagebrush's pages, with this site's address as the referrer. Some Markdown loads such images as soon as it's shown: a board's step captions and introduction in its tour, wherever the board came from, and the preview of your comment on a board; a board's notes, on a board made here; and text cells of a notebook that started empty in this browser (one made with **New notebook** in the File menu, or the Untitled one Sagebrush opens for you). Elsewhere, such as a notebook from another place, one made in the file browser, or a published page, a **Load picture** button appears instead. Cell outputs never load images from other sites.
- **Fallback runtimes** run in a sandboxed frame that can connect to the pinned Pyodide and webR directories and to `https://repo.r-wasm.org/`. R (GNU R) downloads binary packages from that repository when you call `install.packages()`. Unlike standard R, `library()`, `require()`, `pkg::name` and `pkg:::name` also install missing packages listed there, with a "Downloading webR package" message naming each one. They share one attempt per package per session. This includes notebook arguments evaluated by package functions. Lookups in package code and in environments rooted at the base environment keep R's usual behavior. Restart R to retry a failed download. With an explicit library path, an unavailable package or an offline repository, R behaves as usual. `requireNamespace()` and `loadNamespace()` never install packages. Stop during an install restarts R and clears its session, including installed packages.
- **Opening from another site:** a GitHub page in Sagebrush (`/gh/…`) reads the repository from api.github.com and raw.githubusercontent.com, and from data.jsdelivr.com when GitHub limits it. A Sagebrush link that names a notebook, data file or board at another address (`?open=`, `?file=` or `?doc=`) fetches it from that address, and anything a data file's parts list (`.parts.json`) names. A board downloaded as HTML and set to use the latest engine fetches it from the site it came from when you open it.
- **Other sites from a fallback runtime:** When a URL read, download or package installation fails, the notebook can explain that network access to other sites is off if the browser recorded the blocked request. Errors you catch in R keep their original messages. Upload the file to the notebook folder, or run the code in desktop R.
- **A board shown in another site's page** (a course's, say) that takes answers: **Submit** sends that page your answers, the words you typed and your comment, and **Get feedback on my words** sends it your words so it can choose among the question's options. A page that lets you edit its board is sent each change you make, as you make it.
- **Counting use**, on sagebrush.space and dev.sagebrush.space:
  - When you're signed in, the first time each day (UTC) that a page checks your sign-in (each notebook page does when it opens), or you use sharing, counts your account as active that day, and whether it's new that week and month, in a daily total and in a daily total by country (the country Cloudflare reports for the request). Your account also records when it was last active, to the hour. Global Privacy Control doesn't turn this off. A self-hosted site running Sagebrush's server counts its own signed-in accounts the same way.
  - When you're not signed in, this browser tells Sagebrush's server, at most once a day (by the server's UTC day), that it was used that day, week and month. If the server doesn't answer, or refuses, a later page load tries again. The count carries none of your code or files, and is added to a daily total and a daily total by country. It's on by default; your browser's Global Privacy Control turns it off.
  - The desktop app and the command line don't send these counts.

A quick link sends nothing to a server: the cells' code and text are in the link itself, after the `#`, so whoever gets the link can read them. Signing in while the address holds a quick link leaves the cells out of what goes to the server. **Download** and **Export** save to this device only.

## Project files in Python (CPython) and R (GNU R) {#fallback-files}

A cell in either language gets a fresh copy of the data files beside its notebook and in the folders below it. Use relative names such as `data.csv` and `sub/x.csv`. Both runtimes see this folder as `/project` in their private filesystems. The copy excludes hidden names, names containing a colon or backslash, notebooks, boards, Trash and symbolic links. The runtime can read the whole copy, including files your cell doesn't open.

The copy fits up to **64 MiB in total and 10,000 files and folders**, using the project file transfer limits. If the folder is too large the cell reports an error. Move the notebook and the files it needs to a smaller folder.

Close output files before the cell ends. Hidden files and folders stay private. New and changed data files are saved with the notebook's write permissions before the next run. A failed save is a cell error. An external edit wins over a conflicting save. Deletions, empty folders and paths outside this copy stay private to the runtime. Use existing subfolders for output in a connected project.

Every copied file counts as a read for reactive updates, so an edit may rerun extra cells. A check for a missing file has no dependency until the file is present. Rerun after uploading a new file. In Python, rerun the import to pick up a changed helper.

## What the panel shows {#panel}

- **The bar:** how much space Sagebrush uses in this browser, out of what the browser allows.
- **Notebooks and boards**, and **data files:** how many, and how large.
- **Old versions:** the earlier versions of your data files. **Free…** deletes them all, after asking. The files as they are now stay.
- **Trash:** what you deleted. **Show** opens it; **Empty…** deletes it for good, after asking.

## What can be cleared {#kept}

Sagebrush clears only caches it can fetch or compute again. Old versions and Trash go only when you delete them.

A browser may clear a site's storage when the device runs short of space, unless it has agreed to keep it. When the panel shows **Keep**, this browser hasn't agreed yet: press it to ask. A browser may say no until the site is used more, or installed. When it has agreed, the panel says **kept**. Sagebrush also asks once, at your first edit.

## Export everything {#export}

**Export all current files (.zip)** downloads one zip of your current notebooks, boards, data files and folders.

It doesn't include TimeTravel, old file versions, Trash, or this device's settings.

The line beside it says when you last exported on this device. When that was more than 7 days ago, or there's something to export and you never have, it reminds you, with **Export now**.

## Sync {#sync}

With sync on, your notebooks and data files sync between your own browsers and devices, through Sagebrush's server, signed in with your account. Everything is encrypted before it leaves your browser: the server can't read it (see [Encryption](#encryption)). (A self-hosted site doesn't sync: your notebooks and files stay in this browser.) It isn't peer-to-peer, and nothing is shared with other people.

Sync is offered in browsers that have synced before: **Turn on sync…** in the Storage panel turns it on again there. In a browser that never synced, the Storage panel doesn't offer it. Where an account has no keys yet, turning it on makes them: on your first device it makes this browser's keys and shows a recovery code, once: save it. On every other device you approve the new browser from one that already syncs, or use the recovery code. While a new browser waits to be approved, a browser that already syncs asks you about it by itself, once Sagebrush is open and in view there. Where a site doesn't offer sync yet, the panel says so.

- **Data files**, such as CSV tables and images, sync with their contents.
- **Notebooks:** cells' code and text, and pictures attached to text cells, sync; their outputs don't. Outputs aren't kept in TimeTravel or included in a push to GitHub either.
- If the same cell is edited on two devices before they sync, the edits are merged. Both are kept.
- If a data file is changed on two devices before they sync, the version that reaches the server first keeps the name on every device. The other device's version is kept beside it, as a copy with "conflict" in its name.
- TimeTravel shows every version since the notebook first synced, on every device, including ones added later.
- Clearing TimeTravel isn't available yet for a synced notebook.
- If a notebook can't sync (the server refuses its changes, or a change is too large), the Sync line says so, its changes stay in this browser, and the panel lists them.
- Boards' contents don't sync yet. A board made on another device is listed, but can't be opened until boards sync.

**Turn off sync here** stops syncing in this browser. Your files here stay. You can turn it on again there.

When your plan has a storage limit, the Storage panel shows how much of it you've used. Synced files and what you publish count against the same storage.

## Encryption {#encryption}

**Sync is end-to-end encrypted.** There's one kind of sync, with no setting to turn the encryption off.

**Not yet end-to-end encrypted:** agents' conversation logs kept on the server. They're encrypted on the way and at rest, but Sagebrush's server can read them, and so could someone with access to the server, or a legal demand made to it. Making them end-to-end is planned.

What sync's encryption means for you:

- **Only your devices hold the keys.** The server stores what they send, but can't read your files, notebooks or their names. It still sees how much you store, when your devices sync, which device sent what, and whom you share with.
- **A recovery code,** shown once when you set sync up, is the only way back in without one of your devices. Nobody stores it: not Sagebrush, and not your devices. **If you lose every device and the recovery code, your synced data is gone,** and nobody can recover it, not Sagebrush and not support.
- **A browser can lose its keys** when its site data is cleared. It then asks to be set up again, from another of your devices or with the recovery code.
- **Removing a lost device** stops it reading what your devices write afterwards, under new keys. It can't make it forget what it already had. A share someone sends you can lag behind: their Sagebrush may use your previous key for up to 30 days, until it fetches the new one.
- **A GPU machine you start joins your devices.** Pressing **Start** on a GPU machine adds that machine to your end-to-end workspace: while it's there, it can read and change everything in the workspace, and it can keep a copy of what it read. The machine's administrators, the provider's and Sagebrush's, can read its keys and your files while you use it. It can't add or remove devices or change your recovery code. It's removed, under new keys, when its reservation ends; to remove it earlier, choose **Remove** on the notice that appears after Start, or in your list of devices. To check the machine first, choose **Approve it myself**: Start then waits until you compare the fingerprint the machine shows in its terminal with the one on the page, and approve it. If the machine reports that its sign-in token was already used somewhere else, Sagebrush removes the device that used it, changes the keys and warns you.
- **The limit of any web page:** a page served by a compromised or compelled server could use the keys while it's open. The desktop app has the stronger guarantee, because its signed builds don't come from the server.
- **"Delete my synced data" keeps your keys' record:** the chain of your account's keys, your encrypted keys, and each device's name and public key stay on the server. They identify your devices and let you set sync up again; your synced files and history are deleted. Deleting your account (**Delete account…** in the account's menu on the Agents page) removes these records too.
- **Exceptions are explicit:** a link you publish is public, and anyone, the server included, can read it ([Sharing](sharing#publish)); a support bundle is only what you choose to send; and class work opened from a school's course site stays readable by the course's instructors and graders, and the editor says so. Who else may read class work, and how long it's kept, will be decided before that part is built.

Exactly what end-to-end encryption hides, and what the server can still see, is on its own page: [What end-to-end encryption hides](encryption). The design is in Sagebrush's source, in design/e2e-encryption.md.

## Same name on two devices {#sync-same-name}

A notebook, board or file made on two devices before sync was on is two separate documents, even with the same name. When the second device turns sync on, nothing is overwritten or lost: the first one keeps its name, and the second device's own copy is renamed with a number, for example `spiral (2).ipynb`. If its title was still its old file name, the title changes to match; a title you set yourself stays. Both devices list both. The Storage panel lists what was renamed. Edits sync within each document, not between the two: open the one you want to keep working on, on every device.

## Delete my synced data {#sync-delete}

**Delete my synced data** deletes your synced files and notebooks, with their history, from the server, for all your browsers. It can't be undone. What you share and your keys stay. Every browser's own copy stays too, but one browser may not have everything: what none of your browsers has is lost, so look in the others first. You confirm by typing "delete".

## When sync is off in this browser {#sync-off}

- **This browser has sync data from an older version of Sagebrush:** sync can't start here until you reset it. Choose **Reset sync on this browser…** and confirm. The reset forgets how this browser was linked to sync. Your files, notebooks and boards here stay, with their TimeTravel history, and nothing on the server is deleted. What sync alone was keeping here is let go: bytes and old versions held back for upload are released, and old versions are then cleaned up as usual. Then **Turn on sync…** again: this browser joins as a new device. If a file here has the same name as one of your synced files, both are kept: see [Same name on two devices](#sync-same-name). A file you deleted on another device may be back, if this browser hadn't synced since. Instead of a reset, you can also clear this site's data in your browser's settings. Export everything first (**Export all current files (.zip)**), because clearing site data deletes this browser's copy of your files.
- **Sync now encrypts your files. Turn it on again to go on.** This browser synced with an earlier test version of sync, which wasn't encrypted. Choose **Turn on sync…**: your files here stay as they are, and go up again, encrypted. Do it on each device. A file you deleted on another device may be back, if this browser hadn't synced since; delete it again. If two devices had different versions of a file, both are kept, one of them as a copy with "conflict" in its name. A file whose row says **not here: open Sagebrush on the device that has it** was never downloaded to this browser: it arrives once the device that has it syncs again. A browser that already synced encrypted goes on without any of this.
- **Not available for this account:** sync isn't open to the account you're signed in as. If this browser synced before, the account you're signed in as is shown beside it ("signed in as …"). Check that you are signed in as the account you used for sync, and that sync is still available for it.
- **Sync data couldn't be read:** reload the page and try again. No reset is offered, because nothing is known to be wrong with the data.
- **Sign in to use sync:** press its **Sign in** button, or **Sign in** at the top right of the page.
