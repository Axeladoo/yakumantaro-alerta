// src/qrModule.js
// Carga diferida (lazy) de qrcode-generator para mantener el bundle inicial ligero (Green IT).

let qrFactory = null;

export async function renderQrSvg(payloadText) {
  if (!qrFactory) {
    const mod = await import('qrcode-generator');
    qrFactory = mod.default || mod;
  }
  const qr = qrFactory(0, 'M');
  qr.addData(payloadText);
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
}
