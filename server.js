import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import admin from "firebase-admin";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseConfig() {
  const cfgPath = path.join(__dirname, "firebase-applet-config.json");
  try {
    if (fs.existsSync(cfgPath)) {
      return JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    }
  } catch (err) {
    console.warn("Could not read firebase-applet-config.json:", err.message);
  }
  return {};
}

const fileConfig = loadFirebaseConfig();
const projectId =
  process.env.GOOGLE_CLOUD_PROJECT ||
  process.env.GCP_PROJECT ||
  fileConfig.projectId;
const databaseId =
  process.env.FIRESTORE_DATABASE_ID ||
  fileConfig.firestoreDatabaseId ||
  "qr-photos-db";

if (!projectId) {
  console.error("Missing Google Cloud projectId configuration.");
  process.exit(1);
}

const adminApp = admin.apps.length
  ? admin.app()
  : admin.initializeApp({ projectId });
const db = getFirestore(adminApp, databaseId);

const app = express();
app.set("trust proxy", true);
app.disable("x-powered-by");

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "PUT", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
    maxAge: 86400,
  }),
);
app.use(express.json({ limit: "1.2mb" }));

const ALLOWED_MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_IMAGE_BYTES = 750 * 1024; // 750 KB binary safely within Firestore 1 MiB doc limit
const ID_REGEX = /^[A-Za-z0-9_-]{8,32}$/;

// Lightweight per-IP rate limiter for photo uploads
const uploadBuckets = new Map();
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 30;

function checkUploadRate(ip) {
  const now = Date.now();
  const key = ip || "unknown";
  const bucket = uploadBuckets.get(key);
  if (!bucket || now - bucket.start > RATE_WINDOW_MS) {
    uploadBuckets.set(key, { start: now, count: 1 });
    if (uploadBuckets.size > 5000) {
      for (const [k, v] of uploadBuckets) {
        if (now - v.start > RATE_WINDOW_MS) uploadBuckets.delete(k);
      }
    }
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count += 1;
  return true;
}

function detectImageMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38
  ) {
    return "image/gif";
  }
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function sanitizeFileName(raw, ext) {
  const base = String(raw || "photo")
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72);
  if (!base) return `photo.${ext}`;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return `${stem || "photo"}.${ext}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getBaseUrl(req) {
  const proto =
    (req.get("x-forwarded-proto") || req.protocol || "https")
      .split(",")[0]
      .trim();
  const host = (req.get("x-forwarded-host") || req.get("host") || "")
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

function hashEditToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function verifyEditToken(provided, expectedHash) {
  if (
    typeof provided !== "string" ||
    !provided ||
    typeof expectedHash !== "string" ||
    !expectedHash
  ) {
    return false;
  }
  const providedBuf = Buffer.from(hashEditToken(provided), "hex");
  const expectedBuf = Buffer.from(expectedHash, "hex");
  if (providedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function parsePhotoPayload(body) {
  const { mimeType, dataBase64, fileName, width, height } = body || {};
  if (
    typeof mimeType !== "string" ||
    !Object.prototype.hasOwnProperty.call(ALLOWED_MIME_EXT, mimeType)
  ) {
    return {
      error: "Unsupported image format. Use JPG, PNG, WebP, or GIF.",
    };
  }

  if (typeof dataBase64 !== "string" || !dataBase64.trim()) {
    return { error: "Image payload is required." };
  }

  const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/i, "").trim();
  const buffer = Buffer.from(cleanB64, "base64");
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return {
      error: "Image exceeds the 750 KB storage limit after optimization.",
    };
  }

  const detectedMime = detectImageMime(buffer);
  if (!detectedMime || !ALLOWED_MIME_EXT[detectedMime]) {
    return { error: "Invalid image file bytes." };
  }

  const ext = ALLOWED_MIME_EXT[detectedMime];
  const safeWidth =
    Number.isInteger(width) && width > 0 && width <= 10000 ? width : null;
  const safeHeight =
    Number.isInteger(height) && height > 0 && height <= 10000 ? height : null;

  return {
    detectedMime,
    ext,
    buffer,
    fileName,
    safeWidth,
    safeHeight,
  };
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/photos", async (req, res) => {
  if (!checkUploadRate(req.ip)) {
    return res
      .status(429)
      .json({ error: "Too many photo uploads. Please wait a few minutes." });
  }

  try {
    const parsed = parsePhotoPayload(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const safeName = sanitizeFileName(parsed.fileName, parsed.ext);
    const id = crypto.randomBytes(12).toString("base64url");
    const editToken = crypto.randomBytes(18).toString("base64url");
    const version = Date.now();

    await db.collection("photos").doc(id).set({
      mimeType: parsed.detectedMime,
      data: parsed.buffer,
      sizeBytes: parsed.buffer.length,
      fileName: safeName,
      width: parsed.safeWidth,
      height: parsed.safeHeight,
      version,
      editTokenHash: hashEditToken(editToken),
      createdAt: FieldValue.serverTimestamp(),
    });

    const baseUrl = getBaseUrl(req);
    return res.status(201).json({
      id,
      viewUrl: `${baseUrl}/p/${id}`,
      imageUrl: `${baseUrl}/i/${id}?v=${version}`,
      editToken,
      sizeBytes: parsed.buffer.length,
      width: parsed.safeWidth,
      height: parsed.safeHeight,
      version,
    });
  } catch (err) {
    console.error("Failed to save photo:", err);
    return res
      .status(500)
      .json({ error: "Could not store photo right now. Please try again." });
  }
});

app.put("/api/photos/:id", async (req, res) => {
  if (!checkUploadRate(req.ip)) {
    return res
      .status(429)
      .json({ error: "Too many photo updates. Please wait a few minutes." });
  }

  const { id } = req.params;
  if (!ID_REGEX.test(id)) {
    return res.status(400).json({ error: "Invalid photo ID." });
  }

  try {
    const parsed = parsePhotoPayload(req.body);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const docRef = db.collection("photos").doc(id);
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: "Photo not found." });
    }

    const existing = snap.data() || {};
    if (!verifyEditToken(req.body?.editToken, existing.editTokenHash)) {
      return res
        .status(403)
        .json({ error: "Not authorized to update this photo." });
    }

    const safeName = sanitizeFileName(
      existing.fileName || parsed.fileName || "photo",
      parsed.ext,
    );
    const prevVersion = Number(existing.version) || 0;
    const version = Math.max(Date.now(), prevVersion + 1);

    await docRef.update({
      mimeType: parsed.detectedMime,
      data: parsed.buffer,
      sizeBytes: parsed.buffer.length,
      fileName: safeName,
      width: parsed.safeWidth,
      height: parsed.safeHeight,
      version,
      updatedAt: FieldValue.serverTimestamp(),
    });

    const baseUrl = getBaseUrl(req);
    return res.json({
      id,
      viewUrl: `${baseUrl}/p/${id}`,
      imageUrl: `${baseUrl}/i/${id}?v=${version}`,
      sizeBytes: parsed.buffer.length,
      width: parsed.safeWidth,
      height: parsed.safeHeight,
      version,
    });
  } catch (err) {
    console.error("Failed to update photo:", err);
    return res
      .status(500)
      .json({ error: "Could not save cropped photo right now. Please try again." });
  }
});

app.get("/i/:id", async (req, res) => {
  const { id } = req.params;
  if (!ID_REGEX.test(id)) {
    return res.status(400).send("Invalid photo ID");
  }

  try {
    const snap = await db.collection("photos").doc(id).get();
    if (!snap.exists) {
      return res.status(404).send("Photo not found");
    }

    const doc = snap.data() || {};
    const mime = ALLOWED_MIME_EXT[doc.mimeType]
      ? doc.mimeType
      : "application/octet-stream";
    const ext = ALLOWED_MIME_EXT[doc.mimeType] || "bin";
    const raw = doc.data;
    const buf = Buffer.isBuffer(raw)
      ? raw
      : raw instanceof Uint8Array
        ? Buffer.from(raw)
        : raw?.toUint8Array
          ? Buffer.from(raw.toUint8Array())
          : null;

    if (!buf || buf.length === 0) {
      return res.status(404).send("Photo data unavailable");
    }

    res.setHeader("Content-Type", mime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    if (typeof req.query.v === "string" && /^\d+$/.test(req.query.v)) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      res.setHeader("Cache-Control", "no-cache, must-revalidate");
    }
    if (req.query.download === "1") {
      const safeName = sanitizeFileName(doc.fileName, ext);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeName.replace(/"/g, "")}"`,
      );
    }
    return res.send(buf);
  } catch (err) {
    console.error("Failed to read photo:", err);
    return res.status(500).send("Unable to load photo");
  }
});

app.get("/p/:id", async (req, res) => {
  const { id } = req.params;
  if (!ID_REGEX.test(id)) {
    return res.status(404).send(renderViewerErrorPage("Invalid photo link"));
  }

  try {
    const snap = await db.collection("photos").doc(id).get();
    if (!snap.exists) {
      return res
        .status(404)
        .send(renderViewerErrorPage("This photo could not be found."));
    }

    const doc = snap.data() || {};
    const fileName = escapeHtml(doc.fileName || "Shared Photo");
    const dims =
      doc.width && doc.height ? `${doc.width} × ${doc.height} px` : "";
    const sizeLabel = formatBytes(doc.sizeBytes);
    const metaParts = [dims, sizeLabel].filter(Boolean).join(" • ");
    const versionParam =
      Number.isFinite(doc.version) && doc.version > 0 ? `?v=${doc.version}` : "";
    const imageSrc = `/i/${escapeHtml(id)}${versionParam}`;

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com https://cdnjs.cloudflare.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; connect-src 'self';",
    );
    return res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${fileName} — Photo View</title>
  <link
    rel="icon"
    type="image/svg+xml"
    href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='6' y='6' width='52' height='52' rx='10' fill='%23F4D35E' stroke='%2318181B' stroke-width='5'/%3E%3Crect x='16' y='16' width='12' height='12' fill='%2318181B'/%3E%3Crect x='36' y='16' width='12' height='12' fill='%2318181B'/%3E%3Crect x='16' y='36' width='12' height='12' fill='%2318181B'/%3E%3Crect x='36' y='36' width='12' height='12' fill='%237C90DB'/%3E%3C/svg%3E"
  />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.5.13/cropper.min.css" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/cropperjs/1.5.13/cropper.min.js"></script>
  <style>
    :root {
      color-scheme: light;
      --bg: #f6f2ea;
      --bg-grid: rgba(24, 24, 27, 0.06);
      --surface: #fffdf8;
      --surface-alt: #efe9dc;
      --ink: #18181b;
      --muted: #52525b;
      --border: #18181b;
      --shadow: #18181b;
      --accent: #f4d35e;
      --accent-2: #7c90db;
      --accent-ink: #18181b;
    }
    body.dark {
      color-scheme: dark;
      --bg: #15151a;
      --bg-grid: rgba(244, 240, 230, 0.055);
      --surface: #1e1e25;
      --surface-alt: #282832;
      --ink: #f4f0e6;
      --muted: #a6a29a;
      --border: #e5dfd1;
      --shadow: #3f3d4c;
      --accent: #f4d35e;
      --accent-2: #8fa3ef;
      --accent-ink: #15151a;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      min-height: 100dvh;
      font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: var(--ink);
      background-color: var(--bg);
      background-image:
        linear-gradient(to right, var(--bg-grid) 1px, transparent 1px),
        linear-gradient(to bottom, var(--bg-grid) 1px, transparent 1px);
      background-size: 32px 32px;
      padding: clamp(14px, 3vw, 28px);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .viewer {
      width: 100%;
      max-width: 760px;
      background: var(--surface);
      border: 2.5px solid var(--border);
      border-radius: 16px;
      box-shadow: 5px 5px 0px var(--shadow);
      padding: clamp(16px, 3vw, 24px);
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 16px;
      flex-wrap: wrap;
    }
    .title-wrap {
      min-width: 0;
      flex: 1;
    }
    h1 {
      margin: 0;
      font-size: clamp(1.05rem, 2.5vw, 1.35rem);
      letter-spacing: -0.02em;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta {
      margin: 4px 0 0;
      font-size: 0.82rem;
      color: var(--muted);
      font-family: "JetBrains Mono", monospace;
    }
    .meta[hidden] {
      display: none;
    }
    .frame {
      background: var(--surface-alt);
      border: 2px solid var(--border);
      border-radius: 12px;
      padding: clamp(10px, 2vw, 16px);
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 16px;
    }
    .frame img {
      display: block;
      max-width: 100%;
      max-height: 70dvh;
      width: auto;
      height: auto;
      border-radius: 8px;
      object-fit: contain;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 44px;
      padding: 10px 18px;
      border-radius: 10px;
      border: 2px solid var(--border);
      font-family: inherit;
      font-size: 0.9rem;
      font-weight: 700;
      text-decoration: none;
      cursor: pointer;
      box-shadow: 3px 3px 0px var(--shadow);
      flex: 1 1 160px;
      color: var(--accent-ink);
      background: var(--accent);
      transition: transform 0.1s ease, box-shadow 0.1s ease;
    }
    .btn:active:not(:disabled) {
      transform: translate(2px, 2px);
      box-shadow: 1px 1px 0px var(--shadow);
    }
    .btn:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }
    .btn-alt {
      background: var(--surface-alt);
      color: var(--ink);
    }
    .viewer-status {
      margin: 12px 0 0;
      padding: 9px 12px;
      border-radius: 10px;
      border: 2px solid var(--border);
      background: var(--surface-alt);
      font-size: 0.84rem;
      font-weight: 600;
      color: var(--ink);
    }
    .viewer-status.error {
      border-color: #b91c1c;
      color: #b91c1c;
    }
    body.dark .viewer-status.error {
      border-color: #f87171;
      color: #fca5a5;
    }
    .viewer-status[hidden] {
      display: none;
    }
    .modal {
      position: fixed;
      inset: 0;
      z-index: 60;
      padding: clamp(10px, 2.5vw, 20px);
      background: rgba(24, 24, 27, 0.72);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .modal[hidden] {
      display: none;
    }
    .modal-card {
      width: 100%;
      max-width: 680px;
      max-height: calc(100dvh - 20px);
      background: var(--surface);
      border: 2.5px solid var(--border);
      border-radius: 16px;
      box-shadow: 5px 5px 0px var(--shadow);
      padding: clamp(14px, 2.5vw, 20px);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 6px;
    }
    .modal-title {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 700;
    }
    .modal-close {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 2px solid var(--border);
      background: var(--surface-alt);
      color: var(--ink);
      font-size: 1.15rem;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .crop-hint {
      margin: 0 0 12px;
      font-size: 0.84rem;
      color: var(--muted);
    }
    .cropper-stage {
      width: 100%;
      height: min(56dvh, 440px);
      min-height: 200px;
      background: #18181b;
      border: 2px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
      position: relative;
      touch-action: none;
    }
    .cropper-stage img {
      display: block;
      max-width: 100%;
    }
    .modal-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 14px;
    }
    .cropper-view-box {
      outline: 2.5px solid #f4d35e;
      outline-color: rgba(244, 211, 94, 0.95);
    }
    .cropper-line {
      background-color: #f4d35e;
      opacity: 0.95;
    }
    .cropper-point {
      width: 12px;
      height: 12px;
      background-color: #f4d35e;
      border: 1.5px solid #18181b;
      border-radius: 2px;
      opacity: 1;
    }
    .cropper-point.point-se {
      width: 14px;
      height: 14px;
    }
  </style>
</head>
<body>
  <main class="viewer">
    <div class="top">
      <div class="title-wrap">
        <h1 id="photoTitle">${fileName}</h1>
        <p class="meta" id="photoMeta"${metaParts ? "" : " hidden"}>${escapeHtml(metaParts)}</p>
      </div>
    </div>
    <div class="frame">
      <img id="viewerImage" src="${imageSrc}" alt="${fileName}" />
    </div>
    <div class="actions">
      <button type="button" class="btn" id="cropBtn">Crop</button>
      <a class="btn btn-alt" href="https://sushanth-patel.github.io/QR-Code-Generator/">Create a QR Code</a>
    </div>
    <p class="viewer-status" id="viewerStatus" role="status" aria-live="polite" hidden></p>
  </main>
  <div class="modal" id="cropperModal" role="dialog" aria-modal="true" aria-labelledby="cropModalTitle" hidden>
    <div class="modal-card">
      <div class="modal-head">
        <h2 class="modal-title" id="cropModalTitle">Crop Photo</h2>
        <button type="button" class="modal-close" id="closeCropModalBtn" aria-label="Close crop dialog">&times;</button>
      </div>
      <p class="crop-hint">Drag any border edge or corner handle to manually adjust your crop area.</p>
      <div class="cropper-stage">
        <img id="cropImage" alt="${fileName} crop workspace" />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn btn-alt" id="cancelCropBtn">Cancel</button>
        <button type="button" class="btn" id="applyCropBtn">Apply Crop</button>
      </div>
    </div>
  </div>
  <script>
    if (localStorage.getItem("darkMode") === "on" || (localStorage.getItem("darkMode") === null && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      document.body.classList.add("dark");
    }

    (function () {
      var photoId = ${JSON.stringify(id)};
      var viewerImage = document.getElementById("viewerImage");
      var photoMeta = document.getElementById("photoMeta");
      var viewerStatus = document.getElementById("viewerStatus");
      var cropBtn = document.getElementById("cropBtn");
      var cropModal = document.getElementById("cropperModal");
      var cropImage = document.getElementById("cropImage");
      var closeCropModalBtn = document.getElementById("closeCropModalBtn");
      var cancelCropBtn = document.getElementById("cancelCropBtn");
      var applyCropBtn = document.getElementById("applyCropBtn");
      var cropper = null;
      var isSaving = false;

      function getEditToken() {
        var hash = window.location.hash || "";
        if (hash.charAt(0) === "#") hash = hash.slice(1);
        return new URLSearchParams(hash).get("edit") || "";
      }

      function formatClientBytes(bytes) {
        if (!Number.isFinite(bytes) || bytes <= 0) return "";
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
        return (bytes / (1024 * 1024)).toFixed(1) + " MB";
      }

      function setStatus(message, isError) {
        if (!message) {
          viewerStatus.textContent = "";
          viewerStatus.classList.remove("error");
          viewerStatus.hidden = true;
          return;
        }
        viewerStatus.textContent = message;
        viewerStatus.classList.toggle("error", Boolean(isError));
        viewerStatus.hidden = false;
      }

      function updateMeta(width, height, sizeBytes) {
        var parts = [];
        if (width && height) parts.push(width + " × " + height + " px");
        var sizeStr = formatClientBytes(sizeBytes);
        if (sizeStr) parts.push(sizeStr);
        var text = parts.join(" • ");
        photoMeta.textContent = text;
        photoMeta.hidden = !text;
      }

      function destroyCropper() {
        if (cropper) {
          cropper.destroy();
          cropper = null;
        }
      }

      function closeModal() {
        if (isSaving) return;
        cropModal.hidden = true;
        document.body.style.overflow = "";
        destroyCropper();
        cropImage.onload = null;
        cropImage.onerror = null;
        cropImage.removeAttribute("src");
        cropBtn.focus();
      }

      function mountCropper() {
        destroyCropper();
        cropper = new Cropper(cropImage, {
          aspectRatio: NaN,
          viewMode: 1,
          dragMode: "move",
          autoCropArea: 0.85,
          responsive: true,
          restore: false,
          guides: true,
          center: true,
          highlight: true,
          cropBoxMovable: true,
          cropBoxResizable: true,
          toggleDragModeOnDblclick: false,
          background: false,
        });
      }

      function openCropModal() {
        if (typeof Cropper !== "function") {
          setStatus("Crop tool failed to load. Please refresh the page.", true);
          return;
        }
        setStatus("", false);
        destroyCropper();
        cropModal.hidden = false;
        document.body.style.overflow = "hidden";

        var currentSrc = viewerImage.currentSrc || viewerImage.src;
        cropImage.onload = function () {
          cropImage.onload = null;
          window.requestAnimationFrame(mountCropper);
        };
        cropImage.onerror = function () {
          cropImage.onerror = null;
          closeModal();
          setStatus("Unable to load photo into the crop editor.", true);
        };
        cropImage.src = currentSrc;
        if (cropImage.complete && cropImage.naturalWidth > 0) {
          cropImage.onload = null;
          window.requestAnimationFrame(mountCropper);
        }
      }

      function canvasToBlob(canvas, type, quality) {
        return new Promise(function (resolve) {
          canvas.toBlob(function (blob) {
            resolve(blob || null);
          }, type, quality);
        });
      }

      async function encodeCroppedCanvas(canvas) {
        var maxBytes = 720 * 1024;
        var current = canvas;
        var attempts = [
          { type: "image/webp", q: 0.92 },
          { type: "image/webp", q: 0.84 },
          { type: "image/jpeg", q: 0.88 },
          { type: "image/jpeg", q: 0.78 },
          { type: "image/jpeg", q: 0.68 },
          { type: "image/jpeg", q: 0.56 },
        ];

        for (var i = 0; i < attempts.length; i += 1) {
          var blob = await canvasToBlob(current, attempts[i].type, attempts[i].q);
          if (blob && blob.size <= maxBytes) {
            return { blob: blob, width: current.width, height: current.height };
          }
        }

        for (var round = 0; round < 3; round += 1) {
          var nextW = Math.max(320, Math.round(current.width * 0.8));
          var nextH = Math.max(320, Math.round(current.height * 0.8));
          var scaled = document.createElement("canvas");
          scaled.width = nextW;
          scaled.height = nextH;
          var ctx = scaled.getContext("2d");
          if (ctx) {
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(current, 0, 0, nextW, nextH);
          }
          current = scaled;
          var fallbackBlob = await canvasToBlob(current, "image/jpeg", 0.76);
          if (fallbackBlob && fallbackBlob.size <= maxBytes) {
            return { blob: fallbackBlob, width: current.width, height: current.height };
          }
        }

        var lastBlob = await canvasToBlob(current, "image/jpeg", 0.62);
        return lastBlob
          ? { blob: lastBlob, width: current.width, height: current.height }
          : null;
      }

      function blobToDataUrl(blob) {
        return new Promise(function (resolve, reject) {
          var reader = new FileReader();
          reader.onload = function () {
            resolve(String(reader.result || ""));
          };
          reader.onerror = function () {
            reject(new Error("Could not encode cropped photo."));
          };
          reader.readAsDataURL(blob);
        });
      }

      function setSavingState(saving) {
        isSaving = saving;
        applyCropBtn.disabled = saving;
        cancelCropBtn.disabled = saving;
        closeCropModalBtn.disabled = saving;
        applyCropBtn.textContent = saving ? "Saving..." : "Apply Crop";
      }

      cropBtn.addEventListener("click", openCropModal);
      closeCropModalBtn.addEventListener("click", closeModal);
      cancelCropBtn.addEventListener("click", closeModal);
      cropModal.addEventListener("click", function (event) {
        if (event.target === cropModal) closeModal();
      });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !cropModal.hidden) {
          closeModal();
        }
      });

      applyCropBtn.addEventListener("click", async function () {
        if (!cropper || isSaving) return;
        setSavingState(true);
        setStatus("", false);

        try {
          var croppedCanvas = cropper.getCroppedCanvas({
            maxWidth: 2048,
            maxHeight: 2048,
            imageSmoothingQuality: "high",
          });
          if (!croppedCanvas || !croppedCanvas.width || !croppedCanvas.height) {
            throw new Error("Please select a valid crop region.");
          }

          var encoded = await encodeCroppedCanvas(croppedCanvas);
          if (!encoded || !encoded.blob) {
            throw new Error("Unable to prepare cropped image.");
          }

          var dataUrl = await blobToDataUrl(encoded.blob);
          var editToken = getEditToken();

          if (editToken) {
            var response = await fetch("/api/photos/" + encodeURIComponent(photoId), {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                editToken: editToken,
                mimeType: encoded.blob.type || "image/jpeg",
                dataBase64: dataUrl,
                width: encoded.width,
                height: encoded.height,
              }),
            });

            var payload = {};
            try {
              payload = await response.json();
            } catch (_) {
              payload = {};
            }

            if (!response.ok) {
              throw new Error(payload.error || "Unable to save cropped photo.");
            }

            viewerImage.src = payload.imageUrl || dataUrl;
            updateMeta(payload.width || encoded.width, payload.height || encoded.height, payload.sizeBytes || encoded.blob.size);
            if (window.opener && !window.opener.closed) {
              try {
                window.opener.postMessage(
                  {
                    type: "qr-photo-updated",
                    id: payload.id || photoId,
                    imageUrl: payload.imageUrl || viewerImage.src,
                    sizeBytes: payload.sizeBytes || encoded.blob.size,
                  },
                  "*",
                );
              } catch (_) {}
            }
            setSavingState(false);
            closeModal();
            setStatus("Cropped photo saved.", false);
          } else {
            viewerImage.src = dataUrl;
            updateMeta(encoded.width, encoded.height, encoded.blob.size);
            setSavingState(false);
            closeModal();
            setStatus("Cropped locally on this screen.", false);
          }
        } catch (err) {
          setSavingState(false);
          setStatus(err && err.message ? err.message : "Could not crop photo.", true);
        }
      });
    })();
  </script>
</body>
</html>`);
  } catch (err) {
    console.error("Failed to render photo viewer:", err);
    return res
      .status(500)
      .send(renderViewerErrorPage("Unable to load this photo right now."));
  }
});

function renderViewerErrorPage(message) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Photo Not Found</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #f6f2ea;
      color: #18181b;
      padding: 20px;
    }
    .box {
      max-width: 420px;
      width: 100%;
      background: #fffdf8;
      border: 2.5px solid #18181b;
      border-radius: 16px;
      box-shadow: 5px 5px 0 #18181b;
      padding: 24px;
      text-align: center;
    }
    a {
      display: inline-block;
      margin-top: 14px;
      padding: 10px 18px;
      border: 2px solid #18181b;
      border-radius: 10px;
      background: #f4d35e;
      color: #18181b;
      font-weight: 700;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <div class="box">
    <h1>Photo Unavailable</h1>
    <p>${escapeHtml(message)}</p>
    <a href="https://sushanth-patel.github.io/QR-Code-Generator/">Open QR Code Generator</a>
  </div>
</body>
</html>`;
}

app.get("/favicon.ico", (_req, res) => {
  res.setHeader("Content-Type", "image/svg+xml");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.send(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect x='6' y='6' width='52' height='52' rx='10' fill='%23F4D35E' stroke='%2318181B' stroke-width='5'/><rect x='16' y='16' width='12' height='12' fill='%2318181B'/><rect x='36' y='16' width='12' height='12' fill='%2318181B'/><rect x='16' y='36' width='12' height='12' fill='%2318181B'/><rect x='36' y='36' width='12' height='12' fill='%237C90DB'/></svg>",
  );
});

app.get(["/", "/index.html"], (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? "0.0.0.0" : "127.0.0.1";

app.listen(port, host, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
