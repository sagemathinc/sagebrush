// Linux in a tab (web/cloud/linux: Claude and Codex in the browser) has an origin of its own in each deployment, apart
// from the app's: the guest's disk, with the agents' sign-ins on it, is out of the app's reach. The two origins of each,
// here once: the Linux Worker's domain and settings (web/cloud/linux/deployments.ts) are made from these.
export type LinuxDeployment = "dev" | "prod";
export const LINUX_ORIGINS = Object.freeze({
  dev: Object.freeze({ app: "https://dev.sagebrush.space", linux: "https://linux-dev.sagebrush.space" }),
  prod: Object.freeze({ app: "https://sagebrush.space", linux: "https://linux.sagebrush.space" }),
});
