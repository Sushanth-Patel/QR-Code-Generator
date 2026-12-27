# QR Code Generator

Live demo: [qr-code-image-generator.netlify.app](https://qr-code-image-generator.netlify.app)

A Soft Neobrutalist QR code generator that runs entirely in your browser. Paste anything into one box and get a crisp, scannable QR code immediately.

## Features

- **One smart input:** paste a URL, plain text, email, phone number, or `WIFI:` string in one box; type is detected automatically
- **Categorized center logos and figures:**
  - **Stickers:** 10 original hand-inked acid-pop SVG stickers (copyright free)
  - **Figures:** 12 original geometric Soft Neobrutalist SVG emblems (copyright free)
  - **Brands:** curated + live searchable logos from [Simple Icons](https://simpleicons.org/) (CC0)
  - **Icons:** curated + live searchable icons from [Lucide](https://lucide.dev/) via [Iconify](https://iconify.design/)
  - **Emojis:** curated + live searchable hand-drawn emojis from [OpenMoji](https://openmoji.org/) (CC BY-SA 4.0)
- **Custom logo upload and crop:** drag and drop any PNG, JPG, or SVG and crop it square with CropperJS
- **Color presets and contrast check:** pick a palette, swap foreground and background colors, and get warned if contrast is too low to scan reliably
- **Optional caption:** add a short label under the QR code
- **Export options:** download PNG (1024px), vector SVG, or PDF, or copy the image directly to your clipboard
- **Light and dark mode:** remembers your preference in `localStorage`

## Run Locally

No build step or install needed:

1. Clone this repository:
   ```bash
   git clone https://github.com/Sushanth-Patel/QR-Code-Generator.git
   ```
2. Open `index.html` in any modern browser.

## Tech Stack

- Plain HTML, CSS, and JavaScript
- [qrcode](https://github.com/soldair/node-qrcode) for QR rendering
- [CropperJS](https://github.com/fengyuanchen/cropperjs) for square logo cropping
- [jsPDF](https://github.com/parallax/jsPDF) for PDF export
- [Iconify](https://iconify.design/), [Simple Icons](https://simpleicons.org/), [Lucide](https://lucide.dev/), and [OpenMoji](https://openmoji.org/) for online searchable logos and emojis

## License

Code and original SVGs are licensed under the [MIT License](./LICENSE). Third-party icons remain under their respective open licenses (Simple Icons CC0, Lucide ISC, OpenMoji CC BY-SA 4.0).
