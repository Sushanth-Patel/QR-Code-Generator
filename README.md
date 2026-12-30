# QR Code Generator

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-F4D35E?style=for-the-badge&labelColor=18181B&logo=github)](https://sushanth-patel.github.io/QR-Code-Generator/)
[![Photo Backend](https://img.shields.io/badge/Photo%20Service-Cloud%20Run-7C90DB?style=for-the-badge&labelColor=18181B&logo=googlecloud)](https://qr-code-generator-755831889103.asia-south1.run.app)
[![License: MIT](https://img.shields.io/badge/License-MIT-84A98C?style=for-the-badge&labelColor=18181B)](./LICENSE)

A responsive **Soft Neobrutalist QR code studio** built for desktop and mobile. Paste a URL, contact detail, or note—or **attach a photo directly from your device**—to generate, customize, and export crisp, scannable QR codes in seconds.

- **Main App (GitHub Pages):** [sushanth-patel.github.io/QR-Code-Generator](https://sushanth-patel.github.io/QR-Code-Generator/) *(stays on GitHub Pages with no redirect; photo uploads stream via API)*
- **Photo Viewer & API Host (Cloud Run):** [qr-code-generator-755831889103.asia-south1.run.app](https://qr-code-generator-755831889103.asia-south1.run.app)

---

## Features

- **Smart Content Input & Photo Attachment**
  - Single unified input automatically detects **URLs** (including bare domains), **emails**, **phone numbers**, and **plain text**.
  - **Attach Photo (`PHOTO`) & Manual Crop:** Upload or drag-and-drop any image directly in Step 1 (`Content`). The browser automatically optimizes large images (`<= 750 KB`), stores them securely via the backend API, and encodes a direct `/p/<id>` photo-viewer URL into the QR code—so scanning the QR opens the photo view directly on any phone without redirects or sign-in walls. When a photo is attached, **Crop Photo** appears in place of **Download PNG** on Preview so you can manually adjust the border lines to crop your photo anytime.
- **Categorized Center Marks & Live Search**
  - **Stickers:** 10 original hand-inked acid-pop SVG stickers bundled inline (copyright-free).
  - **Figures:** 12 original geometric Soft Neobrutalist SVG emblems bundled inline (copyright-free).
  - **Brands:** Curated presets plus live search across 3,000+ brand logos via [Simple Icons](https://simpleicons.org/).
  - **Icons:** Curated presets plus live search via [Lucide](https://lucide.dev/).
  - **Emojis:** Curated presets plus live hand-drawn emoji search via [OpenMoji](https://openmoji.org/).
- **Custom Logo Upload & Square Crop** — Drag and drop or browse any PNG, JPG, or SVG, crop it 1:1 with [Cropper.js](https://github.com/fengyuanchen/cropperjs), and tune center emblem scale (`12%`–`30%`). All codes render with **Error Correction Level H** for reliable scanning.
- **Independent Foreground & Background Color Controls** — Switch between curated palettes or adjust **Foreground** and **Background** independently via color pickers or editable hex inputs (`#RRGGBB`), with automatic low-contrast warnings (`< 3.0:1`).
- **Optional Caption & Multi-Format Export** — Add a custom label below the code and export as high-resolution **PNG** (`1024px`, shown for URL/text/contact codes), **SVG**, or **PDF**, or copy the PNG image directly to your clipboard.
- **Responsive & Theme-Aware** — Adapts cleanly across mobile phones (`320px+`), tablets, and desktops—both on the QR studio and the scanned photo viewer—with light/dark mode persisted in `localStorage`.

---

## Supported Content Types

| Input / Action | Detected Type | Behavior on Scan |
| --- | --- | --- |
| `https://example.com` or `example.com` | `URL` | Opens the target webpage |
| `hello@example.com` or `mailto:...` | `EMAIL` | Opens default mail client |
| `+1 555 123 4567` or `tel:...` | `PHONE` | Prompts phone dialer |
| **Attach Photo** (browse or drag-and-drop) | `PHOTO` | Opens responsive photo viewer (`/p/<id>`) with download option |
| Any other text or note | `TEXT` | Displays plain text |

---

## Getting Started

### Local Frontend Development (Static Mode)

For UI, URL, text, and styling features without photo storage:

```bash
git clone https://github.com/Sushanth-Patel/QR-Code-Generator.git
cd QR-Code-Generator
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000) in your browser.

### Full-Stack Mode (With Local Backend & Photo Storage)

Requires Node.js `22+` and Google Cloud Application Default Credentials configured for Firestore access:

```bash
npm install
npm start
```

The Express server starts on `http://localhost:8080` and serves both the app (`/`) and photo endpoints (`POST /api/photos`, `GET /p/:id`, `GET /i/:id`).

---

## Project Structure

```text
QR-Code-Generator/
├── index.html                   # Single-file studio UI, styles, inline SVGs, and client logic
├── server.js                    # Express API & responsive photo-viewer server (Cloud Run)
├── package.json                 # Node.js runtime manifest (Express, CORS, Firebase Admin SDK)
├── firebase-blueprint.json      # Firestore schema plan for uploaded photos
├── firestore.rules              # Deny-all direct client rules (server-managed writes only)
├── .firebaserc                  # Firebase project binding
├── .gcloudignore                # Cloud Run deployment exclusions
├── .gitignore                   # Git exclusions (node_modules, env, local SDK config)
├── LICENSE                      # MIT License
└── README.md                    # Project documentation
```

---

## Tech Stack & Credits

| Component | Purpose | Source / Version |
| --- | --- | --- |
| Frontend UI | Semantic HTML5, Vanilla CSS, ES6+ JavaScript | `index.html` |
| Backend & Photo Viewer | Node.js, Express, CORS, HTML photo-viewer route | `server.js` |
| Cloud Hosting & Storage | Google Cloud Run + Firestore Enterprise (Free Tier) | [Google Cloud](https://cloud.google.com/) |
| QR Engine | QR code matrix, canvas rendering, and SVG generation | [qrcode](https://github.com/soldair/node-qrcode) `1.5.1` |
| Image Cropper | Interactive 1:1 square logo cropping | [Cropper.js](https://github.com/fengyuanchen/cropperjs) `1.5.13` |
| PDF Export | Client-side PDF document generation | [jsPDF](https://github.com/parallax/jsPDF) `2.5.1` |
| Icon & Logo APIs | Online searchable brands, icons, and emojis | [Iconify](https://iconify.design/), [Simple Icons](https://simpleicons.org/), [Lucide](https://lucide.dev/), [OpenMoji](https://openmoji.org/) |
| Typography | UI and monospace fonts | [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk), [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) |

---

## Privacy, Security & Export Notes

- **URL, text, email, phone, and logo cropping** run 100% locally in your browser without sending input to any server.
- **Attached photos** are optimized client-side, validated by image magic bytes on the server (`JPEG`, `PNG`, `WebP`, `GIF` up to `750 KB`), stored under unguessable random IDs, and locked against direct browser database access via [firestore.rules](./firestore.rules).
- **Export behavior:** PNG (`1024px`), PDF, and Copy Image outputs capture the full composite canvas (including center logo/sticker and optional caption). SVG downloads export a clean vector QR matrix using your chosen foreground and background colors.

---

## Contributing

Bug reports, UI refinements, and feature suggestions are welcome via [GitHub Issues](https://github.com/Sushanth-Patel/QR-Code-Generator/issues).

## License

Application code and original inline SVGs are released under the [MIT License](./LICENSE). Third-party icon collections remain under their respective open licenses ([Simple Icons](https://simpleicons.org/) CC0, [Lucide](https://lucide.dev/) ISC, [OpenMoji](https://openmoji.org/) CC BY-SA 4.0).
