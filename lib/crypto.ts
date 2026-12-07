import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const PREFIX = "v1";

function deriveKey(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  const b64 = Buffer.from(trimmed, "base64");
  if (b64.length === 32 && trimmed.length >= 43) {
    return b64;
  }
  return createHash("sha256").update(trimmed, "utf8").digest();
}

function getEncryptionKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw?.trim()) {
    throw new Error("Falta la variable de entorno ENCRYPTION_KEY para encriptar tokens.");
  }
  return deriveKey(raw);
}

function getSigningKey(): Buffer {
  const raw = process.env.ENCRYPTION_KEY?.trim() || process.env.AUTH_SECRET?.trim();
  if (!raw) {
    throw new Error("Falta ENCRYPTION_KEY o AUTH_SECRET para firmar solicitudes.");
  }
  return deriveKey(raw);
}

/** Encripta un secreto con AES-256-GCM usando ENCRYPTION_KEY. */
export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

/** Desencripta un secreto generado por `encryptSecret`. */
export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Formato de token encriptado inválido.");
  }
  const [, ivPart, tagPart, dataPart] = parts;
  const iv = Buffer.from(ivPart, "base64url");
  const tag = Buffer.from(tagPart, "base64url");
  const ciphertext = Buffer.from(dataPart, "base64url");

  if (iv.length !== IV_LENGTH || tag.length !== 16) {
    throw new Error("Token encriptado corrupto.");
  }

  const decipher = createDecipheriv(ALGORITHM, getEncryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function signHmac(message: string): string {
  return createHmac("sha256", getSigningKey()).update(message, "utf8").digest("base64url");
}

export function verifyHmac(message: string, signature: string): boolean {
  const expected = signHmac(message);
  const left = Buffer.from(expected, "utf8");
  const right = Buffer.from(signature, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}
