// (test-cloud-volume.mjs's bundle: the browser's sync adapter, its client and the core's stand-in, as one module so
// their classes are shared)
export { VolumeSync, EARLIER, conflictName, inOrder, sha256, INDEX, small } from "../../workspace/cloud-volume.ts";
export { RecordStore } from "../../workspace/record-store.ts";
export { IndexStore, INDEX_STORE } from "../../workspace/index-store.ts";
export { CloudClient, CloudError } from "../../workspace/cloud-client.ts";
export { mockCore } from "../../workspace/cloud-core-mock.ts";
export { CoreError } from "../../workspace/cloud-core.ts";
export { mountCloud, cloudParam, passphraseProblem, PASSPHRASE_COPY } from "../../workspace/cloud-mount.ts";
export { myFilesFiles } from "../../workspace/my-files-ws.ts";
export { claimFor } from "../../workspace/my-files-bind.ts";
export { Given } from "../../workspace/given.ts";
export { volumeFetch } from "../../workspace/cloud-volume.ts";
export { tokenOf } from "../../workspace/cloud-marks.ts";
export { DriveHistory } from "../../workspace/cloud-history.ts";
export { mergeBoth } from "../../workspace/merge-both.ts";
