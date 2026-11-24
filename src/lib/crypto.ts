import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * AES-256-GCM for users' AI keys. The database only ever holds ciphertext;
 * the secret lives in the server's environment, so a leaked table is useless on its own.
 */
function secret(): Buffer {
  const raw = process.env.LEAN_LENS_KEY_SECRET ?? "";
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("LEAN_LENS_KEY_SECRET must be 32 bytes, base64-encoded.");
  return key;
}

export function keyStorageConfigured(): boolean {
  try {
    secret();
    return true;
  } catch {
    return false;
  }
}

/** Returns `v1.<iv>.<tag>.<data>`, all base64url. */
export function seal(plain: string, userId: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", secret(), iv);
  c.setAAD(Buffer.from(userId)); // a row copied to another user will not decrypt
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv, c.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function unseal(sealed: string, userId: string): string {
  const [v, iv, tag, data] = sealed.split(".");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("Unreadable key.");
  const d = createDecipheriv("aes-256-gcm", secret(), Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(userId));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}
