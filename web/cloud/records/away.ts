// What the site says to the Worker that writes the records about single folders (writer.ts).  The site has neither the key that signs them
// nor their store: it can only name a folder.  Neither call ever fails the request it's made in: the copier only begins later, and
// until its word is there the folder stays on its disk.  Not bound: nothing is said.

export interface Records { folderSoon(volume: string): Promise<boolean>; folderHeld(volume: string): Promise<boolean> }
export interface RecordsEnv { RECORDS?: Records }

/** This folder is about to be saved to be put away */
export const saySoon = async (env: RecordsEnv, volume: string): Promise<boolean> => !!env.RECORDS && (await env.RECORDS.folderSoon(volume).catch(() => false)) === true;
/** It's held.  true: it's written down for the copier.  Else it's to be said again at its computer's next look */
export const sayHeld = async (env: RecordsEnv, volume: string): Promise<boolean> => !!env.RECORDS && (await env.RECORDS.folderHeld(volume).catch(() => false)) === true;
