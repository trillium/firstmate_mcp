/**
 * Validators for the first-mate function set (task-fm-mcp-full): spawn
 * options, wake acknowledgement, brief fill, bounded checkpoint.
 *
 * Each bounds one argv position or one written value. The owning fm-*.sh
 * script re-validates everything; these exist so nothing shell-shaped or
 * unbounded reaches it.
 */
export const SPAWN_KINDS = ["ship", "scout", "secondmate"] as const;
export type SpawnKind = (typeof SPAWN_KINDS)[number];

/**
 * Harness adapters fm-spawn.sh resolves by name. A closed list on purpose:
 * --harness also accepts a raw launch command, which would be arbitrary
 * execution, so anything outside this list is refused before the script runs.
 */
export const SPAWN_HARNESSES = [
  "claude", "codex", "opencode", "pi", "pi-signed", "grok", "kimi", "cursor",
  "gemini", "muse", "rovo", "omp", "agy", "devin",
] as const;

export const SPAWN_EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultra"] as const;

export const WATCH_CHECKPOINT_DEFAULT_S = 20;
export const WATCH_CHECKPOINT_MAX_S = 170;
export const BRIEF_FILL_MAX_CHARS = 16000;
export const INBOX_REPLY_MAX_CHARS = 2000;
export const INBOX_ACK_MAX_IDS = 50;
export const SECONDMATE_PROJECTS_MAX = 16;

const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/\[\]-]{0,99}$/;
const BRANCH_PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/;
// Same character class the script accepts, but never flag-shaped: a
// generation the script prints always starts with an alphanumeric.
const RECOVERY_GENERATION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function validSpawnKind(value: unknown): value is SpawnKind {
  return typeof value === "string" && (SPAWN_KINDS as readonly string[]).includes(value);
}

export function validSpawnHarness(value: unknown): value is string {
  return typeof value === "string" && (SPAWN_HARNESSES as readonly string[]).includes(value);
}

export function validSpawnEffort(value: unknown): value is string {
  return typeof value === "string" && (SPAWN_EFFORTS as readonly string[]).includes(value);
}

/** Model name: one bounded token, no whitespace, never flag-shaped. */
export function validSpawnModel(value: unknown): value is string {
  return typeof value === "string" && MODEL_RE.test(value);
}

/** Ship-branch prefix such as `fm/`: bounded, no traversal, never flag-shaped. */
export function validBranchPrefix(value: unknown): value is string {
  return typeof value === "string" && BRANCH_PREFIX_RE.test(value) && !value.includes("..");
}

/** Recovery generation token printed by fm-wake-drain.sh (same class it accepts). */
export function validRecoveryGeneration(value: unknown): value is string {
  return typeof value === "string" && RECOVERY_GENERATION_RE.test(value);
}

/** Checkpoint bound in whole seconds, 1..WATCH_CHECKPOINT_MAX_S. */
export function validCheckpointSeconds(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= WATCH_CHECKPOINT_MAX_S
  );
}

/**
 * Brief fill text: bounded, no NUL, and never carrying a scaffold
 * placeholder itself (a fill that re-introduces one would leave the brief
 * unspawnable while reporting success).
 */
export function validBriefFillText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length >= 1 &&
    value.length <= BRIEF_FILL_MAX_CHARS &&
    !value.includes("\0") &&
    !value.includes("{TASK}") &&
    !value.includes("{FIRSTMATE_SPEC}")
  );
}
