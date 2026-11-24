import { VALIDATION_LIMITS } from '../types/ddl';

/**
 * Compresses an uploaded image File into a clean JPEG data URL within Firestore size bounds.
 */
export async function compressImageToDataUrl(
  file: File,
  maxDimension: number = 960
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
      image.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo procesar la imagen en el navegador.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const qualities = [0.78, 0.64, 0.5, 0.38];
    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      if (dataUrl.length <= VALIDATION_LIMITS.IMAGE_DATA_URL_MAX) {
        return dataUrl;
      }
    }

    // Final smaller resize fallback if image is exceptionally dense
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = Math.max(1, Math.round(targetWidth * 0.6));
    fallbackCanvas.height = Math.max(1, Math.round(targetHeight * 0.6));
    const fallbackCtx = fallbackCanvas.getContext('2d');
    if (!fallbackCtx) {
      throw new Error('No se pudo reducir el tamaño de la imagen.');
    }
    fallbackCtx.drawImage(canvas, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
    const compactDataUrl = fallbackCanvas.toDataURL('image/jpeg', 0.55);
    if (compactDataUrl.length > VALIDATION_LIMITS.IMAGE_DATA_URL_MAX) {
      throw new Error('La fotografía sigue excediendo el límite permitido después de comprimirse.');
    }
    return compactDataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
