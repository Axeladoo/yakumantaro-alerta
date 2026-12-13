// src/imageCompressor.js
// Compresión real en navegador mediante HTML5 Canvas -> WebP <= 150 KB
// Re-codificar en Canvas elimina automáticamente todos los metadatos EXIF/GPS del archivo original.

export async function compressPhotoToWebP(file, maxBytes = 150 * 1024) {
  const originalBytes = file.size;
  const originalKb = Number((originalBytes / 1024).toFixed(1));

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      el.src = bitmapUrl;
    });

    const maxDim = 1024;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;

    if (width > maxDim || height > maxDim) {
      const scale = Math.min(maxDim / width, maxDim / height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    let quality = 0.8;
    let blob = null;
    let attempts = 0;

    while (attempts < 7) {
      blob = await new Promise((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/webp', quality)
      );
      if (!blob) {
        // Fallback to JPEG if browser lacks WebP canvas encoder
        blob = await new Promise((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
        );
      }
      if (blob && blob.size <= maxBytes) break;
      quality = Math.max(0.25, quality - 0.12);
      if (attempts >= 3 && (width > 640 || height > 640)) {
        width = Math.round(width * 0.78);
        height = Math.round(height * 0.78);
        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);
      }
      attempts += 1;
    }

    const compressedBytes = blob ? blob.size : originalBytes;
    const compressedKb = Number((compressedBytes / 1024).toFixed(1));
    const savedKb = Number(Math.max(0, originalKb - compressedKb).toFixed(1));
    const savingsPercent =
      originalBytes > 0
        ? Math.max(0, Math.round(((originalBytes - compressedBytes) / originalBytes) * 100))
        : 0;

    const dataUrl = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });

    return {
      dataUrl,
      mimeType: blob?.type || 'image/webp',
      width,
      height,
      originalKb,
      compressedKb,
      savedKb,
      savingsPercent,
      exifStripped: true,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function formatKbLabel(kb) {
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MB`;
  return `${Math.round(kb)} KB`;
}
