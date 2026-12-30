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
    methods: ["GET", "POST", "OPTIONS"],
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
    const { mimeType, dataBase64, fileName, width, height } = req.body || {};
    if (
      typeof mimeType !== "string" ||
      !Object.prototype.hasOwnProperty.call(ALLOWED_MIME_EXT, mimeType)
    ) {
      return res
        .status(400)
        .json({ error: "Unsupported image format. Use JPG, PNG, WebP, or GIF." });
    }

    if (typeof dataBase64 !== "string" || !dataBase64.trim()) {
      return res.status(400).json({ error: "Image payload is required." });
    }

    const cleanB64 = dataBase64.replace(/^data:[^;]+;base64,/i, "").trim();
    const buffer = Buffer.from(cleanB64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      return res.status(400).json({
        error: "Image exceeds the 750 KB storage limit after optimization.",
      });
    }

    const detectedMime = detectImageMime(buffer);
    if (!detectedMime || !ALLOWED_MIME_EXT[detectedMime]) {
      return res
        .status(400)
        .json({ error: "Invalid image file bytes." });
    }

    const ext = ALLOWED_MIME_EXT[detectedMime];
    const safeName = sanitizeFileName(fileName, ext);
    const safeWidth =
      Number.isInteger(width) && width > 0 && width <= 10000 ? width : null;
    const safeHeight =
      Number.isInteger(height) && height > 0 && height <= 10000 ? height : null;

    const id = crypto.randomBytes(12).toString("base64url");
    await db.collection("photos").doc(id).set({
      mimeType: detectedMime,
      data: buffer,
      sizeBytes: buffer.length,
      fileName: safeName,
      width: safeWidth,
      height: safeHeight,
      createdAt: FieldValue.serverTimestamp(),
    });

    const baseUrl = getBaseUrl(req);
    return res.status(201).json({
      id,
      viewUrl: `${baseUrl}/p/${id}`,
      imageUrl: `${baseUrl}/i/${id}`,
      sizeBytes: buffer.length,
    });
  } catch (err) {
    console.error("Failed to save photo:", err);
    return res
      .status(500)
      .json({ error: "Could not store photo right now. Please try again." });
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
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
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

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; script-src 'self' 'unsafe-inline';",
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
    }
    .btn-alt {
      background: var(--surface-alt);
      color: var(--ink);
    }
  </style>
</head>
<body>
  <main class="viewer">
    <div class="top">
      <div class="title-wrap">
        <h1>${fileName}</h1>
        ${metaParts ? `<p class="meta">${escapeHtml(metaParts)}</p>` : ""}
      </div>
    </div>
    <div class="frame">
      <img src="/i/${escapeHtml(id)}" alt="${fileName}" />
    </div>
    <div class="actions">
      <a class="btn" href="/i/${escapeHtml(id)}?download=1" download="${fileName}">Download Photo</a>
      <a class="btn btn-alt" href="https://sushanth-patel.github.io/QR-Code-Generator/">Create a QR Code</a>
    </div>
  </main>
  <script>
    if (localStorage.getItem("darkMode") === "on" || (localStorage.getItem("darkMode") === null && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      document.body.classList.add("dark");
    }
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
