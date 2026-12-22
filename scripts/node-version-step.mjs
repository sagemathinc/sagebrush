// The Node version step of a job that checks out a commit which may predate .node-version (a rollback, a break-glass
// deploy, an old ref by hand; issue 13213): before actions/setup-node, this step reads the checkout's .node-version,
// else (a commit from before it has none) the fallback, which is .node-version's own content, so the two can't
// drift.  Inline in the workflow, which comes from the current ref, so it never depends on the old tree.  setup-node
// then takes node-version: ${{ steps.node.outputs.node }}.  scripts/test-ci-runners.mjs and
// scripts/check-release-toolchain.mjs check every such step against this text; web/cloud/deploy/check-workflow.mjs
// keeps its own copy for cloud-prod.yml's deploy job.
export const NODE_STEP_ID = "node";
export const NODE_STEP_OUTPUT = "${{ steps.node.outputs.node }}";
export const NODE_STEP_NAME = "the Node version, this checkout's .node-version, else (a commit from before it) the fallback";
export const nodeStepRun = (fallback) =>
  `if [ -f .node-version ]; then v=$(cat .node-version); else v=${fallback}; fi\n` +
  `[[ "$v" =~ ^[0-9]+\\.[0-9]+\\.[0-9]+$ ]] || { echo "::error::not one exact Node version: $v"; exit 1; }\n` +
  `echo "node=$v" >> "$GITHUB_OUTPUT"\n`;
