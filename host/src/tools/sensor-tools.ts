// The sensor tools every agent on this host has (P7, part 2; sensors/sensors.ts). An agent proposes; only the person
// approves (in the Agents page), so nothing an agent writes runs until they've seen it. The conversation is the
// calling one (the tool endpoint's token).
//   sensor_propose {kind, title, ...}   a new sensor (or, with replaces, a new version of one): waits for the person
//   sensors {}                         this conversation's sensors: approved, waiting, their last runs
//   sensor_delete {id}                 end one of them
//   sensor_log {id}                    one's last runs
import { quote } from "../checks/checks.ts";
import type { Sensors } from "../sensors/sensors.ts";
import type { ToolTable } from "./table.ts";

export function registerSensorTools(t: ToolTable, ss: Sensors) {
  t.register({
    name: "sensor_propose",
    description: [
      "Propose a sensor: something that runs on a schedule and wakes you when there's news, without you checking. The person approves it in the Agents page first; nothing runs until then (don't wait for it).",
      "kind script: {title, purpose, language: sh | python | node, script, schedule, timeout_seconds?}. It runs with the system's interpreter (python isolated, -I), in a fresh folder of its own (its HOME, removed after), with a fresh environment (HOME, PATH: the system's, LANG, SB_SENSOR_STATE: a JSON file it may keep state in, SB_SENSOR_ID, SB_WORK: your folder; use it for your files). A node script loads node's own modules, or files by path. Most runs print nothing; to wake you it prints one line {\"wake\": true, \"summary\": \"...\", \"data\": {...}}.",
      "kind prompt: {title, prompt, schedule}: the prompt is sent to you on its schedule (at most every 5 minutes).",
      "schedule: {kind: \"interval\", minutes} or {kind: \"daily\", times: [\"07:30\"], timezone} or {kind: \"monthly\", dates: [1], times, timezone}.",
      "replaces: one of yours to change (the approved version keeps running until the person approves the change).",
    ].join(" "),
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["script", "prompt"] }, title: { type: "string" }, purpose: { type: "string" },
        language: { type: "string", enum: ["sh", "python", "node"] }, script: { type: "string" }, prompt: { type: "string" },
        schedule: { type: "object" }, timeout_seconds: { type: "number" }, replaces: { type: "string" },
      },
      required: ["kind", "title", "schedule"],
      additionalProperties: false,
    },
    handler: (chat, a) => { const { replaces, ...spec } = a; const r = ss.propose(chat, spec, replaces as string | undefined); return r.ok ? r.text : `Not proposed: ${r.why}`; },
    // (a script runs on this host: an open model is offered this only where the person allows it to run things)
    uses: ["run"],
  });
  t.register({
    name: "sensors",
    description: "This conversation's sensors: approved or waiting for the person, paused or ended, and each one's last run.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: (chat) => { const mine = ss.list(chat); return mine.length ? mine.map((s) => `- ${ss.describe(s)}`).join("\n") : "This conversation has no sensors. sensor_propose proposes one."; },
    uses: [],
  });
  t.register({
    name: "sensor_delete",
    description: "End one of this conversation's sensors, by its id.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    handler: (chat, a) => (ss.end(chat, String(a.id)) ? `Ended ${a.id}.` : `No live sensor ${String(a.id).slice(0, 20)} of this conversation.`),
    uses: [],
  });
  t.register({
    name: "sensor_log",
    description: "One of this conversation's sensors' last runs (all it keeps, up to 50): when, how long, the exit, whether it woke you, and the error if it failed (its stderr's end quoted).",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false },
    handler: (chat, a) => {
      const runs = ss.log(chat, String(a.id));
      if (!runs) return `No sensor ${String(a.id).slice(0, 20)} of this conversation.`;
      if (!runs.length) return "It hasn't run yet.";
      return runs.map((r) => `- ${new Date(r.at).toISOString().slice(0, 19)}Z ${r.by === "person" ? "(run by the person) " : ""}${r.ms} ms, exit ${r.exit ?? "none"}${r.timedOut ? " (timed out)" : ""}: ${r.error ? `failed: ${quote(r.error, 200)}${r.stderr ? `; stderr (quoted): ${quote(r.stderr.slice(-400), 400)}` : ""}` : r.woke ? `woke: ${quote(r.summary ?? "", 200)}` : "nothing to say"}`).join("\n");
    },
    uses: [],
  });
}
