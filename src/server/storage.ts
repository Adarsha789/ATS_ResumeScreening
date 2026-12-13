/**
 * Resume file storage. Private S3 when AWS_STORAGE_BUCKET_NAME is set (instance role credentials, no ACLs,
 * downloads through short-lived signed URLs), otherwise the local disk under MEDIA_ROOT. Files are never served
 * directly: only through the permission-checked download route.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import { config } from "@/lib/config";

/** Like Django's content_disposition_header(True, filename). */
export function contentDisposition(filename: string): string {
  if (/^[\t \x21-\x7e]*$/.test(filename)) return `attachment; filename="${filename.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  return `attachment; filename*=utf-8''${encodeURIComponent(filename).replace(/%2F/g, "/")}`;
}

export function newResumeKey(filename: string, now = new Date()): string {
  const ext = filename.includes(".") ? filename.split(".").pop()!.toLowerCase().slice(0, 5) : "bin";
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `resumes/${now.getUTCFullYear()}/${month}/${crypto.randomUUID().replaceAll("-", "")}.${ext}`;
}

const s3State = globalThis as unknown as { __s3?: S3Client };
export const s3Client = () => (s3State.__s3 ??= new S3Client({ region: config.s3Region }));
const s3Key = (key: string) => (config.s3Prefix ? `${config.s3Prefix}/${key}` : key);

function localPath(key: string): string {
  const root = resolve(config.mediaRoot);
  const path = resolve(join(root, key));
  if (!path.startsWith(root + "/")) throw new Error("invalid storage key");
  return path;
}

export async function saveFile(key: string, data: Uint8Array, contentType = "application/octet-stream") {
  if (config.s3Bucket) {
    await s3Client().send(new PutObjectCommand({ Bucket: config.s3Bucket, Key: s3Key(key), Body: data,
      ContentType: contentType }));
    return;
  }
  const path = localPath(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, data, { flag: "wx" });
}

export async function readFileBytes(key: string): Promise<Uint8Array> {
  if (config.s3Bucket) {
    const out = await s3Client().send(new GetObjectCommand({ Bucket: config.s3Bucket, Key: s3Key(key) }));
    return out.Body!.transformToByteArray();
  }
  return new Uint8Array(await readFile(localPath(key)));
}

export async function deleteFile(key: string) {
  if (config.s3Bucket) {
    await s3Client().send(new DeleteObjectCommand({ Bucket: config.s3Bucket, Key: s3Key(key) }));
    return;
  }
  await rm(localPath(key), { force: true });
}

/**
 * Serve a file after the caller has checked permissions. S3: redirect to a short-lived signed URL that downloads
 * under the original name. Local disk: send the bytes.
 */
export async function downloadResponse(key: string, filename: string): Promise<Response> {
  const headers = { "Cache-Control": "private, no-store" };
  if (config.s3Bucket) {
    const url = await getSignedUrl(s3Client(), new GetObjectCommand({ Bucket: config.s3Bucket, Key: s3Key(key),
      ResponseContentDisposition: contentDisposition(filename) }), { expiresIn: config.s3UrlExpire });
    return new Response(null, { status: 302, headers: { ...headers, Location: url } });
  }
  const data = await readFileBytes(key);
  return new Response(Buffer.from(data), { headers: { ...headers, "Content-Type": "application/octet-stream",
    "Content-Disposition": contentDisposition(filename), "Content-Length": String(data.length) } });
}
