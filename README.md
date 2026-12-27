# QR Code Generator

Live demo: [qr-code-image-generator.netlify.app](https://qr-code-image-generator.netlify.app)

A lightweight, privacy-friendly QR code studio that runs completely in your browser. Nothing you enter or upload leaves your device.

## Features

- **Multiple content types:** URL, plain text, Wi-Fi, email, and phone numbers
- **Live preview:** updates instantly as you type or tweak styling
- **Built-in fun figures:** original inline SVG icons (smile, star, cat, coffee, rocket, bolt, heart, music, shield) you can drop into the center with one click, all copyright free
- **Custom logo upload and crop:** drag and drop any image and crop it square with CropperJS
- **Color presets and contrast check:** pick a preset palette, swap foreground/background colors, and get a heads-up if contrast gets too low to scan reliably
- **Optional caption:** add a short label underneath the QR code (for example, `Scan me!`)
- **Export options:** download PNG (1024px), vector SVG, or PDF, or copy the image straight to your clipboard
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
