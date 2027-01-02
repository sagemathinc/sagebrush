// Every domain-separation label of the end-to-end encryption, in one frozen table (design: e2e-encryption.md §2, §3,
// §6, §11). A label names its purpose and its version (the ".v1"): a new derivation gets a new label beside the old,
// never in its place (§11.1). test-e2e-crypto.mjs checks the table: every label distinct, and none a prefix of another
// (each is followed by its inputs, so a prefix could make two derivations' inputs equal).
export const LABELS = Object.freeze({
  // ---- from an epoch's secret S[e] (§2): HKDF-SHA256, each key under its own label (keys.ts)
  epochIndex: "sagebrush.e2e.epoch.index.v1",
  epochAddr: "sagebrush.e2e.epoch.addr.v1",
  epochBlob: "sagebrush.e2e.epoch.blob.v1",
  epochWrap: "sagebrush.e2e.epoch.wrap.v1",
  // ---- blobs (§3.3): the wire address, the file key, the chunk key (keys.ts); the chunk's AAD (chunks.ts)
  blobAddress: "sagebrush.blob.v1",
  blobFile: "sagebrush.blob.file.v1",
  blobChunk: "sagebrush.blob.chunk.v1",
  blobChunkAad: "sagebrush.e2e.blob.chunk.aad.v1",
  // ---- a document's, snapshot's or index snapshot's chunks (§3.2): the per-sealing key, and the AAD (chunks.ts)
  objectKey: "sagebrush.e2e.object.key.v1",
  objectChunkAad: "sagebrush.e2e.object.chunk.aad.v1",
  // ---- a document's payloads (§4): where a patch or a presence message belongs, its header's first field (doc-payload.ts)
  docPatch: "sagebrush.e2e.doc.patch.v1",
  docPresence: "sagebrush.e2e.doc.presence.v1",
  // ---- a document key generation's CEK, wrapped under K_wrap[e] for its declaration: the wrapping's AAD (doc-cek.ts)
  docCekWrap: "sagebrush.e2e.doc.cek-wrap.v1",
  // ---- a storage volume's master key: the signed bytes of a device's PUT of one wrap, and the key's commitment
  // (spelled in volume-key.mjs, the server's and the client's; the wrap's own AAD is host/src/protocol.ts's wrapAad)
  volumeKeyRowPut: "sagebrush.e2e.volume-key-row.put.v1",
  volumeKeyCommit: "sagebrush.e2e.volume.key-commit.v1",
  // (retired before any client used them: the first encoding of that wrap and of its PUT. Never opened or signed, and
  //  kept here so that neither label is given another meaning)
  volumeKeyWrap: "sagebrush.e2e.volume.key-wrap.v1",
  volumeKeyPut: "sagebrush.e2e.volume-key.put.v1",
  // ---- the key chain's (keys and devices, §11.1 and §11.2): here so that one table covers every label
  keyring: "sagebrush.keyring.v1",
  kemPop: "sagebrush.kem-pop.v1",
  epochCommit: "sagebrush.e2e.epoch-commit.v1",
  // the key chain's envelopes, wrappers and probes (e2e/core/, keys and devices): spelled there for now, registered
  // here so that the one collision check covers them
  chainEnvelope: "sagebrush.e2e.chain.v1",
  wrapEnvelope: "sagebrush.e2e.wrap.v1",
  preEntry: "sagebrush.e2e.pre-entry.v1",
  publicKeyProbe: "sagebrush.e2e.public-key-probe.v1",
  keySalt: "sagebrush.e2e.v1",
  // ---- a sealed index op's signed bytes (§4.1; e2e PR 5b): spelled in sealed-op.mjs (the server's and the client's),
  // registered here so that the one collision check covers it
  sealedOp: "sagebrush.e2e.sealed-op.v2",
  // ---- the account's own record: the signed bytes of one version, and what its data is bound to (spelled in
  // account-record.mjs, the server's and the client's; the wrap of its key has host/src/protocol.ts's wrapAad)
  accountRecord: "sagebrush.e2e.account-record.v1",
  accountRecordData: "sagebrush.e2e.account-record-data.v1",
  // ---- what a browser signs for its own entries in that list: a host it adds, and the key it signs with what the person
  // says to their agents (spelled in ../account-list.ts)
  accountHost: "sagebrush.e2e.account-host.v1",
  accountSigner: "sagebrush.e2e.account-signer.v1",
  // ---- what a device signs to get its cloud token: spelled in cloud-token.mjs (the server's and the client's)
  cloudToken: "sagebrush.e2e.cloud-token.v1",
  // ---- a command-line device's sign-in: what it signs for its token (cli-token.mjs), and the hash its token carries of
  // its key and the chain's generation (the server's, web/sync/e2e-chain.ts)
  cliToken: "sagebrush.e2e.cli-token.v1",
  cliBind: "sagebrush.e2e.cli-bind.v1",
  // ---- a command-line device joining an account (cli-join.mjs): the salt of what its one-time code gives, the code's
  // check characters, the MAC on each message, and the running hash of the messages before it
  cliInvite: "sagebrush.e2e.cli-invite.v1",
  cliCode: "sagebrush.e2e.cli-code.v1",
  cliJoinMac: "sagebrush.e2e.cli-join-mac.v1",
  cliJoinPrev: "sagebrush.e2e.cli-join-prev.v1",
  // ---- a device's fingerprint, as the devices list and the approval card show it (page-keys.ts)
  deviceFingerprint: "sagebrush.e2e.device-fp.v1",
  // ---- what a browser signs for one of the person's hosts: that a channel key there is its own, and that another browser
  // of the account may come in (spelled in host/src/link/vouch.ts, the host's and the page's)
  hostChannel: "sagebrush.e2e.host-channel.v1",
  hostVoucher: "sagebrush.e2e.host-voucher.v1",
  hostFoldersYes: "sagebrush.e2e.host-folders-yes.v1",
  // ---- the site's one recovery derivation (site-recovery.mjs, beside e2e/): registered here so that the one collision
  // check covers it
  siteRecovery: "sagebrush.site-recovery.v1",
  // ---- named by the design for later work (§6.2): listed so that nothing else takes them
  logSegment: "sagebrush.logseg.v1",
  remote: "sagebrush.remote.v1",
});

export type Label = (typeof LABELS)[keyof typeof LABELS];
