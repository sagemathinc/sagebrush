// (test-cloud-volume.mjs's bundle: the browser's sync adapter, its client and the core's stand-in, as one module so
// their classes are shared)
export { VolumeSync, conflictName, inOrder, sha256, holding, INDEX, small } from "../../workspace/cloud-volume.ts";
export { CloudClient, CloudError } from "../../workspace/cloud-client.ts";
export { mockCore } from "../../workspace/cloud-core-mock.ts";
export { CoreError } from "../../workspace/cloud-core.ts";
export { mountCloud, cloudParam, passphraseProblem, PASSPHRASE_COPY } from "../../workspace/cloud-mount.ts";
export { myFilesFiles } from "../../workspace/my-files-ws.ts";
export { claimFor } from "../../workspace/my-files-bind.ts";
export { Given } from "../../workspace/given.ts";
export { whole, withoutHistories, takesHistories } from "../../workspace/tt-hidden.ts";
export { HISTORY_FOLDER } from "../../workspace/tt-logs.ts";
export { NOT_OURS } from "../../workspace/my-files-ws.ts";
