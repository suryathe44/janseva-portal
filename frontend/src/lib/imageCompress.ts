export interface CompressedDocResult {
  fileName: string;
  mimeType: string;
  originalKb: number;
  compressedKb: number;
  dataUrl: string;
}

/**
 * Client-side pre-check & auto-compression using HTML5 Canvas.
 * Resizes large smartphone photos (3-8 MB) down to target government KB limits (e.g. 50KB / 200KB)
 * before upload, saving citizen mobile data and preventing gateway timeouts.
 */
export async function compressImageToLimit(
  file: File,
  maxKb: number,
  maxDimension = 1200
): Promise<CompressedDocResult> {
  const originalKb = Math.round(file.size / 1024);

  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a JPG, PNG, or WebP image file.');
  }

  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.drawImage(bitmap, 0, 0, width, height);

  let quality = 0.85;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  let byteSize = Math.ceil((dataUrl.length * 3) / 4);

  while (byteSize > maxKb * 1024 && quality > 0.25) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
    byteSize = Math.ceil((dataUrl.length * 3) / 4);
  }

  return {
    fileName: file.name.replace(/\.[^.]+$/, '.jpg'),
    mimeType: 'image/jpeg',
    originalKb,
    compressedKb: Math.round(byteSize / 1024),
    dataUrl,
  };
}
