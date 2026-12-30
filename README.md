# QR Code Generator

[![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-F4D35E?style=for-the-badge&labelColor=18181B&logo=github)](https://sushanth-patel.github.io/QR-Code-Generator/)
[![License: MIT](https://img.shields.io/badge/License-MIT-7C90DB?style=for-the-badge&labelColor=18181B)](./LICENSE)
[![Zero Build](https://img.shields.io/badge/Build-None%20(Vanilla%20JS)-84A98C?style=for-the-badge&labelColor=18181B)](#tech-stack--credits)

A responsive, privacy-first **Soft Neobrutalist QR code generator** that runs directly in your browser. Paste a link, contact detail, Wi-Fi string, or note into a single smart input to generate, customize, and export crisp, scannable QR codes in seconds.

**Live App:** [sushanth-patel.github.io/QR-Code-Generator](https://sushanth-patel.github.io/QR-Code-Generator/)

---

## Features

- **Single Smart Input & Auto-Detection** — Automatically classifies URLs (including bare domains), email addresses, phone numbers, `WIFI:` strings, and plain text as you type.
- **Categorized Center Marks & Live Search**
  - **Stickers:** 10 original hand-inked acid-pop SVG stickers bundled inline (copyright-free).
  - **Figures:** 12 original geometric Soft Neobrutalist SVG emblems bundled inline (copyright-free).
  - **Brands:** Curated presets plus live search across 3,000+ brand logos via [Simple Icons](https://simpleicons.org/).
  - **Icons:** Curated presets plus live search via [Lucide](https://lucide.dev/).
  - **Emojis:** Curated presets plus live hand-drawn emoji search via [OpenMoji](https://openmoji.org/).
- **Custom Logo Upload & Square Crop** — Drag and drop or browse any PNG, JPG, or SVG, crop it 1:1 with [Cropper.js](https://github.com/fengyuanchen/cropperjs), and tune the center emblem scale (`12%`–`30%`). All codes render with **Error Correction Level H** for reliable scanning.
- **Color Presets & Contrast Guardrail** — Switch between curated palettes, pick custom foreground/background hex colors, swap colors with one click, and receive an automatic warning when contrast falls below `3.0:1`.
- **Optional Caption & Multi-Format Export** — Add a custom label below the code and export as high-resolution **PNG** (`1024px`), **SVG**, or **PDF**, or copy directly to your clipboard.
- **Responsive & Theme-Aware** — Adapts cleanly across mobile phones, tablets, and desktop screens, with light/dark mode persisted in `localStorage`.

---

## Supported Input Formats

| Input Example | Detected Type | Encoded Payload |
| --- | --- | --- |
| `https://example.com` or `example.com` | `URL` | `https://example.com` |
| `hello@example.com` or `mailto:hello@example.com` | `EMAIL` | `mailto:hello@example.com` |
| `+1 555 123 4567` or `tel:+15551234567` | `PHONE` | `tel:+15551234567` |
| `WIFI:T:WPA;S:MyNetwork;P:Secret;;` | `WI-FI` | `WIFI:T:WPA;S:MyNetwork;P:Secret;;` |
| Any other text or note | `TEXT` | Raw text |

---

## Getting Started

No package installation or build step is required.

### Option 1: Serve Locally (Recommended)

Serving over HTTP ensures full browser Clipboard API support and clean local testing:

```bash
git clone https://github.com/Sushanth-Patel/QR-Code-Generator.git
cd QR-Code-Generator
python3 -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser.

### Option 2: Open Directly

1. Clone or download this repository.
2. Open `index.html` in any modern desktop or mobile browser.

---

## Project Structure

```text
QR-Code-Generator/
├── index.html   # Complete single-file web application (markup, styles, SVGs, and JS)
├── LICENSE      # MIT License
└── README.md    # Project documentation
```

---

## Tech Stack & Credits

| Component | Purpose | Source / Version |
| --- | --- | --- |
| Core Application | Semantic HTML5, Vanilla CSS, ES6+ JavaScript | `index.html` |
| QR Engine | QR code matrix, canvas rendering, and SVG generation | [qrcode](https://github.com/soldair/node-qrcode) `1.5.1` |
| Image Cropper | Interactive 1:1 square logo cropping | [Cropper.js](https://github.com/fengyuanchen/cropperjs) `1.5.13` |
| PDF Export | Client-side PDF document generation | [jsPDF](https://github.com/parallax/jsPDF) `2.5.1` |
| Icon & Logo APIs | Online searchable brands, icons, and emojis | [Iconify](https://iconify.design/), [Simple Icons](https://simpleicons.org/), [Lucide](https://lucide.dev/), [OpenMoji](https://openmoji.org/) |
| Typography | UI and monospace fonts | [Space Grotesk](https://fonts.google.com/specimen/Space+Grotesk), [JetBrains Mono](https://fonts.google.com/specimen/JetBrains+Mono) |

---

## Privacy & Export Notes

- **Client-side processing:** QR generation, custom image cropping, and PNG/SVG/PDF exports are processed entirely in your browser; uploaded images never leave your device. Network requests are only used to load CDN dependencies and optional online logos/icons via Iconify and Simple Icons.
- **Export behavior:** PNG, PDF, and Copy Image outputs capture the full composite canvas (including center logo/sticker and optional caption). SVG downloads export a clean vector QR matrix with your chosen foreground and background colors.

---

## Contributing

Bug reports, UI refinements, and feature suggestions are welcome via [GitHub Issues](https://github.com/Sushanth-Patel/QR-Code-Generator/issues).

## License

Application code and original inline SVGs are released under the [MIT License](./LICENSE). Third-party icon collections remain under their respective open licenses ([Simple Icons](https://simpleicons.org/) CC0, [Lucide](https://lucide.dev/) ISC, [OpenMoji](https://openmoji.org/) CC BY-SA 4.0).
