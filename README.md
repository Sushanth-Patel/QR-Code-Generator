# QR Code Generator

Live demo: [qr-code-image-generator.netlify.app](https://qr-code-image-generator.netlify.app)

A clean Soft Neobrutalist QR code generator that runs entirely in your browser. Paste anything into one box and get a sharp, scannable QR code immediately.

## Features

- **One smart input:** paste a URL, plain text, email, phone number, or `WIFI:` string in one box; type is detected automatically
- **Geometric vector marks:** 9 original copyright-free Soft Neobrutalist emblems (`Bauhaus`, `Orbit`, `Prism`, `Hex`, `Split`, `Arch`, `Pulse`, `Axis`, `Vector`) ready to drop into the center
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

## License

Licensed under the [MIT License](./LICENSE).
