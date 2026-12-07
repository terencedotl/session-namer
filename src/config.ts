import { readFile, mkdir, rename, writeFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";

export class SessionNamerError extends Error {}

export const CONFIG_FILE = "terencel-session-namer.json";
const PREVIOUS_CONFIG_FILE = "terencel-pi-session-namer.json";
const LEGACY_CONFIG_FILE = "session-namer.json";
const LEGACY_KEYS = ["enabled", "template", "maxLength", "renameAt"];
export const DEFAULTS = {
  enabled: true,
  template: "{icon} {task} | {summary}",
  maxLength: 24,
  renameAt: [2, 4, 10],
  renameEvery: 0,
  model: "inherit",
  language: "auto",
};
export type Config = typeof DEFAULTS;
export const FIELD_PATTERN = /\{(icon|task|topic|summary|type|progress|project|date)\}/g;
export const MODEL_FIELDS = ["icon", "task", "summary", "type", "progress"] as const;
export function templateFields(template: string): string[] {
  return [...new Set(Array.from(template.matchAll(FIELD_PATTERN), ([, field]) => field === "topic" ? "task" : field))];
}
export const graphemes = (value: string): string[] =>
  Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(value), part => part.segment);

export function parseConfig(value: unknown): Config {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new SessionNamerError("Configuration must be a JSON object.");
  const config = { ...DEFAULTS, ...value };
  if (Object.keys(value).some(key => !Object.hasOwn(DEFAULTS, key))) throw new SessionNamerError("Configuration contains an unknown option.");
  if (typeof config.enabled !== "boolean") throw new SessionNamerError("enabled must be a boolean.");
  if (typeof config.template !== "string" || !config.template.trim() || /[\r\n\p{Cc}]/u.test(config.template)) {
    throw new SessionNamerError("template must be a non-empty, single-line string.");
  }
  if (/[{}]/.test(config.template.replace(FIELD_PATTERN, "")) || !templateFields(config.template).some(field => MODEL_FIELDS.some(name => name === field))) {
    throw new SessionNamerError("The template must include at least one model-generated field. Supported fields are {icon}, {task}, {topic}, {summary}, {type}, {progress}, {project}, and {date}.");
  }
  if (!Number.isInteger(config.maxLength) || config.maxLength < 8 || config.maxLength > 200 ||
      graphemes(config.template.trim().replace(FIELD_PATTERN, (_, field) => field === "date" ? "0000" : "字")).length > config.maxLength) {
    throw new SessionNamerError("maxLength must be an integer from 8 to 200 and fit the template with at least one character for each field.");
  }
  if (!Array.isArray(config.renameAt) ||
      config.renameAt.some(round => !Number.isInteger(round) || round < 1 || round > 10000)) {
    throw new SessionNamerError("renameAt must be an array of integers from 1 to 10000. An empty array is allowed.");
  }
  if (!Number.isInteger(config.renameEvery) || config.renameEvery < 0 || config.renameEvery > 10000) {
    throw new SessionNamerError("renameEvery must be an integer from 0 to 10000. Use 0 to disable recurring naming.");
  }
  if (typeof config.model !== "string" || (config.model !== "inherit" && !/^[^/\s]+\/[^/\s]\S*$/.test(config.model))) {
    throw new SessionNamerError("model must be inherit or use the provider/model format.");
  }
  if (typeof config.language !== "string" || !config.language) throw new SessionNamerError("language must be auto or a valid language tag.");
  let language: string;
  try { language = config.language === "auto" ? "auto" : new Intl.Locale(config.language).toString(); }
  catch { throw new SessionNamerError("language must be auto or a valid language tag."); }
  return { ...config, language, template: config.template.trim(), renameAt: [...new Set(config.renameAt)].sort((a, b) => a - b) };
}

export async function readConfig(path: string): Promise<Record<string, unknown> | undefined> {
  try {
    const value: unknown = JSON.parse(await readFile(path, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new SessionNamerError("Configuration must be a JSON object.");
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw new SessionNamerError(`Could not read configuration from ${path}.`, { cause: error });
  }
}

async function readScopedConfig(directory: string): Promise<Record<string, unknown>> {
  const current = await readConfig(join(directory, CONFIG_FILE)) ?? await readConfig(join(directory, PREVIOUS_CONFIG_FILE));
  if (current) return current;
  // 仅兼容本插件旧配置的字段，避免读取同名 npm 插件的配置。
  const legacy = await readConfig(join(directory, LEGACY_CONFIG_FILE)).catch(() => undefined);
  return legacy && Object.keys(legacy).every(key => LEGACY_KEYS.includes(key)) ? legacy : {};
}

export async function loadConfig(agentDir: string, cwd: string, trusted: boolean): Promise<Config> {
  const global = await readScopedConfig(agentDir);
  parseConfig(global);
  const local = trusted ? await readScopedConfig(join(cwd, ".pi")) : {};
  return parseConfig({ ...global, ...local });
}

export async function saveConfig(path: string, value: unknown): Promise<void> {
  const config = parseConfig(value);
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
