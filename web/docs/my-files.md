<!-- description: My files: the same files in every browser you use, encrypted so that only you can open them. Your recovery code, adding and removing browsers, earlier versions, what happens when two devices change a file, and what stays in one browser. -->
# My files

When you're signed in, and your account has it, **Files** shows **My files** instead of **This browser**. What's in it is the same in every browser where you use Sagebrush with that account. If you still see **This browser**, your files are only in that browser, and [Storage in this browser](storage) says how they're kept.

## What's in it {#what}

- **Every file and folder in My files:** notebooks with their outputs, boards, data files, code and text. A file that an agent makes there is in it too.
- **Files over 64 MiB** stay in the browser where they are, and the line beside My files says so.
- **Your chats with agents aren't in it yet.** They're kept in the browser where you had them, and so is the Linux disk of an agent that runs in the page.

You can go on working offline. Each change is saved in the browser first, and sent once you're online again. The line beside **My files** says how it stands: **saved**, how many changes are still waiting, or why they can't be sent.

## Only you can open it {#encryption}

Your files and their names are encrypted before they leave your browser, and only your own browsers hold the keys. Sagebrush's server can't read them. It does see how much you store, how large each stored piece is, and when which browser sent something.

What you publish as a link is a separate copy, and anyone with the link can read it: see [Sharing](sharing#publish).

## Your recovery code {#recovery}

The first browser makes the keys and shows you a **recovery code**. If you lose all your browsers, it's the only way back to your files. We can't make you another one then, because we don't have your keys.

- **Print it, or save it away from this browser.** It isn't your password: keep it as a note, not as this site's password.
- **Clearing the site's data in a browser deletes its keys,** and an iPhone or iPad can do that by itself when you haven't been there for a while. With another browser or the code, you get back in.
- **Lost the code, but still have a browser?** Open your account's menu, then **Browsers and recovery…**, and make a new one. The old one stops working.

## Another browser {#browsers}

Sign in there and choose **Approve this browser**. A browser that already has your files asks whether it's you; the new one shows six digits, and you type them into the other. Without one, use your recovery code.

**Browsers and recovery…** lists the browsers that can open your files. Remove one that you lost: it can't read anything you save from then on, but it may keep what it already had.

## Changed in two places {#two-places}

- **A notebook or text changed on two devices:** changes in different places are put together. Where that can't be done, both versions are kept, one of them with "conflict" and the device's name in its file name.
- **Any other file changed on two devices:** both versions are kept in the same way.
- **A file deleted on one device while it was renamed or changed on another** may come back. Delete it again if you don't want it: it's better than losing one you did.

## Earlier versions, and what you deleted {#versions}

A file's menu has **Earlier versions…**: look at one, or bring it back. **Trash…** has what you deleted, also on your other devices.

My files isn't a backup. It keeps your files the same everywhere, so a deletion reaches your other devices too. For a copy of your own, download the files you can't do without.

## Room {#room}

If a browser is short of space, or on a phone, files you haven't used for a while are only in Cloud, and come back when you open them. **Keep on this device** in a file's menu keeps one here for when you're offline. When your room in Cloud is full, nothing is lost: new changes stay in the browser, and the line beside My files says so.
