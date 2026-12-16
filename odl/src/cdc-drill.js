import { setTimeout as delay } from "node:timers/promises";

export function sourceState({ connector, tasks = [] }) {
  if (tasks.some((task) => task.state === "FAILED")) return "FAILED";
  if (!tasks.length || tasks.some((task) => task.state !== connector?.state)) return "TRANSITION";
  return connector?.state ?? "UNKNOWN";
}

export function lagByMember(members) {
  const primary = members.find((member) => member.stateStr === "PRIMARY");
  if (!primary?.optimeDate) return {};
  return Object.fromEntries(members
    .filter((member) => member.stateStr === "SECONDARY" && member.optimeDate)
    .map((member) => [member.name, Math.max(0, primary.optimeDate - member.optimeDate)]));
}

function conflict(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

export async function pauseWindow({ state, setPaused }, work) {
  if (await state() !== "RUNNING") conflict("Source is not running. Check Kafka Connect before the drill.");
  const waitFor = async (target) => {
    for (let i = 0; i < 20; i++) {
      if (await state() === target) return;
      await delay(500);
    }
    conflict(`Could not confirm ${target}. Check the source in Kafka Connect.`);
  };
  try {
    await setPaused(true);
    await waitFor("PAUSED");
    return await work();
  } finally {
    await setPaused(false);
    await waitFor("RUNNING");
  }
}
