import Dexie, { type Table } from "dexie";

// Keep secrets out of localStorage and ordinary calendar backups. The device
// key is a non-extractable CryptoKey in this Kano installation's IndexedDB.
type Sealed = {
  id: string;
  device: CryptoKey;
  iv: Uint8Array;
  data: ArrayBuffer;
};
class Profiles extends Dexie {
  configs!: Table<Sealed, string>;
  constructor() {
    super("kano-oshi-profiles");
    this.version(1).stores({ configs: "id" });
  }
}
export const profiles = new Profiles();
export const profileIds = ["huiqi-ai-config", "huiqi-image-config"] as const;
const utf8 = new TextEncoder();

export async function sealProfile(id: string, json: string): Promise<Sealed> {
  const device = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(id) },
    device,
    utf8.encode(json),
  );
  return { id, device, iv, data };
}
export async function openProfile({ id, device, iv, data }: Sealed) {
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(id) },
    device,
    data,
  );
  return new TextDecoder().decode(bytes);
}
export async function loadProfiles(only?: (typeof profileIds)[number]) {
  const cache = window.oshiHost.keys;
  for (const record of await profiles.configs.toArray()) {
    if ((!only || only === record.id) && !cache.has(record.id))
      cache.set(record.id, await openProfile(record));
  }
}
export function readProfile(id: string) {
  return window.oshiHost.keys.get(id) ?? localStorage.getItem(id) ?? "{}";
}
let pending = Promise.resolve();
export function saveProfile<T extends { key: string; remember: boolean }>(
  id: string,
  config: T,
) {
  const cache = window.oshiHost.keys;
  const session = JSON.stringify(config);
  const persisted = config.remember
    ? session
    : JSON.stringify({ ...config, key: "" });
  const write = pending.then(async () => {
    await profiles.configs.put(await sealProfile(id, persisted));
    cache.set(id, session);
    localStorage.removeItem(id);
  });
  pending = write.catch(() => {});
  return write;
}
