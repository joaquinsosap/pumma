import { getStore, newId } from "@/lib/store/memory";
import { settingsToDto as toDtoSealed, type Settings, settingsSchema } from "@/lib/schemas";
import { openMeetingWords } from "@/lib/meeting-words-server";
import type { SettingsDoc } from "@/lib/schemas";

/** The DTO with the meeting words opened, which only the server can do. */
function settingsToDto(doc: SettingsDoc): Settings {
  return toDtoSealed(doc, openMeetingWords(doc.hiddenMeetingWordsEnc));
}

export async function getSettings(userId: string): Promise<Settings | null> {
  const store = getStore();
  const doc = store.settings.find((s) => s.userId === userId);
  return doc ? settingsToDto(settingsSchema.parse(doc)) : null;
}

/** Created once at signup (auth bootstrap). Idempotent per user. */
export async function insertSettings(
  doc: Omit<SettingsDoc, "_id"> & { _id?: string },
): Promise<Settings> {
  const store = getStore();
  const existing = store.settings.find((s) => s.userId === doc.userId);
  if (existing) return settingsToDto(settingsSchema.parse(existing));
  const full = { ...doc, _id: doc._id ?? newId() } as SettingsDoc;
  store.settings.push(full);
  return settingsToDto(settingsSchema.parse(full));
}

export async function updateSettings(
  userId: string,
  patch: Partial<SettingsDoc>,
): Promise<Settings | null> {
  const store = getStore();
  const idx = store.settings.findIndex((s) => s.userId === userId);
  if (idx < 0) return null;
  store.settings[idx] = { ...store.settings[idx], ...patch };
  return settingsToDto(settingsSchema.parse(store.settings[idx]));
}

/** Server-only: the raw encrypted API key blob, or null. */
export async function getAiApiKeyEnc(userId: string): Promise<string | null> {
  const store = getStore();
  const doc = store.settings.find((s) => s.userId === userId);
  return doc?.aiApiKeyEnc ?? null;
}

/** Server-only: the Jira connection as stored, still encrypted. */
export async function getJiraSecretsEnc(
  userId: string,
): Promise<{ baseUrlEnc: string | null; tokenEnc: string | null }> {
  const store = getStore();
  const doc = store.settings.find((s) => s.userId === userId);
  return {
    baseUrlEnc: doc?.jiraBaseUrlEnc ?? null,
    tokenEnc: doc?.jiraTokenEnc ?? null,
  };
}

/** Server-only: the Jira status map as stored, still encrypted. */
export async function getJiraStatusMapEnc(userId: string): Promise<string | null> {
  const store = getStore();
  const doc = store.settings.find((s) => s.userId === userId);
  return doc?.jiraStatusMapEnc ?? null;
}
