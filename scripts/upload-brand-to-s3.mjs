#!/usr/bin/env node
/**
 * Upload the brand logo assets to the Atlas CDN S3 bucket.
 *
 * Run this ON YOUR SERVER, where your .env already holds the real AWS keys.
 * No npm packages are required — it signs the S3 request itself (AWS SigV4)
 * using only Node's built-in `crypto` and `https`.
 *
 *   node --env-file=.env scripts/upload-brand-to-s3.mjs
 *
 * By default it uploads every image (png, svg, …) in brand-assets/ to
 * s3://<bucket>/atlas-techtrack/brand/ — a folder dedicated to this project
 * inside the shared atlas-web-cdn bucket. The source images live in brand-assets/
 * (not public/), so the app ships no local copies and the site loads the logos
 * only from S3.
 * Pass explicit paths to override:  node --env-file=.env scripts/upload-brand-to-s3.mjs brand-assets/atlas-techtrack-light.png
 *
 * Environment variables it reads (from your .env):
 *   AWS_ACCESS_KEY_ID      (required)
 *   AWS_SECRET_ACCESS_KEY  (required)
 *   AWS_SESSION_TOKEN      (optional — only for temporary credentials)
 *   AWS_S3_BUCKET          (default: atlas-web-cdn)
 *   AWS_S3_REGION          (default: ap-south-1)
 *   S3_PREFIX              (default: atlas-techtrack/brand — this project's folder)
 *   S3_PUBLIC_READ         (default: false — set "true" to send a public-read ACL,
 *                           which only works if the bucket has ACLs enabled)
 */

import { createHash, createHmac } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { request } from "node:https";
import path from "node:path";

const {
  AWS_ACCESS_KEY_ID,
  AWS_SECRET_ACCESS_KEY,
  AWS_SESSION_TOKEN,
  AWS_S3_BUCKET = "atlas-web-cdn",
  AWS_S3_REGION = "ap-south-1",
  S3_PREFIX = "atlas-techtrack/brand",
  S3_PUBLIC_READ = "false",
} = process.env;

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

if (!AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
  fail(
    "AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY are not set.\n" +
      "Make sure your .env has them and run:\n" +
      "  node --env-file=.env scripts/upload-brand-to-s3.mjs",
  );
}

const CONTENT_TYPES = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
};

const sha256hex = (buf) => createHash("sha256").update(buf).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

function signingKey(secret, dateStamp, region, service) {
  const kDate = hmac("AWS4" + secret, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, "aws4_request");
}

// Encode each path segment but keep the "/" separators.
const encodeKey = (key) => key.split("/").map(encodeURIComponent).join("/");

function putObject({ key, body, contentType }) {
  return new Promise((resolve, reject) => {
    const host = `${AWS_S3_BUCKET}.s3.${AWS_S3_REGION}.amazonaws.com`;
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, ""); // YYYYMMDDTHHMMSSZ
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256hex(body);

    const headers = {
      host,
      "cache-control": "public, max-age=86400",
      "content-type": contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    };
    if (AWS_SESSION_TOKEN) headers["x-amz-security-token"] = AWS_SESSION_TOKEN;
    if (S3_PUBLIC_READ === "true") headers["x-amz-acl"] = "public-read";

    const signedNames = Object.keys(headers).sort();
    const canonicalHeaders = signedNames.map((h) => `${h}:${headers[h]}\n`).join("");
    const signedHeaders = signedNames.join(";");
    const canonicalUri = "/" + encodeKey(key);
    const canonicalRequest = [
      "PUT",
      canonicalUri,
      "", // no query string
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n");

    const scope = `${dateStamp}/${AWS_S3_REGION}/s3/aws4_request`;
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      sha256hex(canonicalRequest),
    ].join("\n");

    const signature = createHmac(
      "sha256",
      signingKey(AWS_SECRET_ACCESS_KEY, dateStamp, AWS_S3_REGION, "s3"),
    )
      .update(stringToSign)
      .digest("hex");

    const authorization =
      `AWS4-HMAC-SHA256 Credential=${AWS_ACCESS_KEY_ID}/${scope}, ` +
      `SignedHeaders=${signedHeaders}, Signature=${signature}`;

    const req = request(
      {
        host,
        method: "PUT",
        path: canonicalUri,
        headers: { ...headers, authorization, "content-length": body.length },
      },
      (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve();
          else reject(new Error(`HTTP ${res.statusCode}\n${data.trim()}`));
        });
      },
    );
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function resolveFiles() {
  const args = process.argv.slice(2);
  if (args.length) return args;
  const dir = "brand-assets";
  const entries = await readdir(dir);
  return entries
    .filter((f) => CONTENT_TYPES[path.extname(f).toLowerCase()])
    .map((f) => path.join(dir, f));
}

async function main() {
  const files = await resolveFiles();
  if (!files.length) fail("No image files found to upload.");

  const baseUrl = `https://${AWS_S3_BUCKET}.s3.${AWS_S3_REGION}.amazonaws.com/${S3_PREFIX}`;
  console.log(
    `Uploading ${files.length} file(s) to s3://${AWS_S3_BUCKET}/${S3_PREFIX}/ ` +
      `(region ${AWS_S3_REGION})\n`,
  );

  for (const file of files) {
    const body = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    const contentType = CONTENT_TYPES[ext] || "application/octet-stream";
    const key = `${S3_PREFIX}/${path.basename(file)}`;
    try {
      await putObject({ key, body, contentType });
      console.log(`  ✓ ${file}  →  ${baseUrl}/${path.basename(file)}`);
    } catch (err) {
      fail(`Failed to upload ${file}:\n${err.message}`);
    }
  }

  console.log(`\n✔ Done. Logo base URL: ${baseUrl}`);
  if (S3_PUBLIC_READ !== "true") {
    console.log(
      "\nNote: uploaded without a public-read ACL. If the logo does not open\n" +
        "in a browser, either serve the bucket via a bucket policy / CloudFront,\n" +
        "or re-run with S3_PUBLIC_READ=true (requires bucket ACLs enabled).",
    );
  }
}

main().catch((err) => fail(err.message));
