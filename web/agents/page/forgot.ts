import type { HostRecord } from "../../workspace/hostlink/hosts";

/** Told of a host forgotten by the person, once it is. (A module of its own: hosts.ts and those who listen need each other.) */
export const onForgot = new Set<(h: HostRecord) => void>();
