import JSZip from 'jszip';
import {
  ParsedTeachingSlide,
  TeachingFileType,
  VALIDATION_LIMITS,
} from '../types/ddl';

const MAX_SLIDE_DATA_URL_CHARS = 420_000;

export interface ParsedTeachingDocument {
  suggestedTitle: string;
  fileName: string;
  fileType: TeachingFileType;
  slides: ParsedTeachingSlide[];
  truncatedNotice?: string;
}

function clampText(text: string, max: number): string {
  return text.trim().slice(0, max);
}

function stripExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

function canvasToBoundedJpegDataUrl(canvas: HTMLCanvasElement): string {
  const qualities = [0.85, 0.72, 0.58, 0.45];
  for (const q of qualities) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= MAX_SLIDE_DATA_URL_CHARS) return url;
  }

  // Downscale gently if dense slide still exceeds cap
  const scale = 0.72;
  const smallCanvas = document.createElement('canvas');
  smallCanvas.width = Math.max(320, Math.round(canvas.width * scale));
  smallCanvas.height = Math.max(180, Math.round(canvas.height * scale));
  const ctx = smallCanvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, smallCanvas.width, smallCanvas.height);
    ctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
    for (const q of [0.72, 0.55, 0.4]) {
      const url = smallCanvas.toDataURL('image/jpeg', q);
      if (url.length <= MAX_SLIDE_DATA_URL_CHARS) return url;
    }
  }
  return smallCanvas.toDataURL('image/jpeg', 0.35).slice(0, MAX_SLIDE_DATA_URL_CHARS);
}

export function createBlankTeachingSlide(
  slideIndex: number = 0,
  title: string = 'Pizarra en blanco'
): ParsedTeachingSlide {
  return {
    slideIndex,
    title: clampText(title, VALIDATION_LIMITS.TEACHING_TITLE_MAX),
    bodyText: '',
    imageDataUrl: '',
  };
}

async function parsePdfToSlides(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ParsedTeachingDocument> {
  const [pdfjsLib, workerMod] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjsLib.GlobalWorkerOptions.workerSrc = workerMod.default;
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const totalPages = pdf.numPages;
  const maxPages = Math.min(totalPages, VALIDATION_LIMITS.TEACHING_MAX_SLIDES);
  const slides: ParsedTeachingSlide[] = [];

  for (let pageNum = 1; pageNum <= maxPages; pageNum += 1) {
    onProgress?.(pageNum, maxPages);
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetWidth = 1280;
    const scale = Math.min(2.2, Math.max(0.9, targetWidth / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('No se pudo inicializar el lienzo para renderizar el PDF.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      canvas,
      viewport,
    }).promise;

    let extractedText = '';
    try {
      const textContent = await page.getTextContent();
      extractedText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      extractedText = '';
    }

    slides.push({
      slideIndex: pageNum - 1,
      title: `Página ${pageNum}`,
      bodyText: clampText(extractedText, VALIDATION_LIMITS.TEACHING_SLIDE_BODY_MAX),
      imageDataUrl: canvasToBoundedJpegDataUrl(canvas),
    });
  }

  return {
    suggestedTitle: clampText(
      stripExtension(file.name) || 'Enseñanza PDF',
      VALIDATION_LIMITS.TEACHING_TITLE_MAX
    ),
    fileName: clampText(file.name, VALIDATION_LIMITS.TEACHING_FILE_NAME_MAX),
    fileType: 'pdf',
    slides: slides.length > 0 ? slides : [createBlankTeachingSlide(0, stripExtension(file.name))],
    truncatedNotice:
      totalPages > maxPages
        ? `El PDF tiene ${totalPages} páginas; se cargaron las primeras ${maxPages} diapositivas.`
        : undefined,
  };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function renderPptxSlideToDataUrl(
  slideNumber: number,
  totalSlides: number,
  slideTitle: string,
  paragraphs: string[],
  embeddedImage?: HTMLImageElement | null
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Clean light editorial slide background matching DDL Alas de Águila palette
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 1280, 720);

  // Top accent bar
  ctx.fillStyle = '#0B1136';
  ctx.fillRect(0, 0, 1280, 88);

  // Subtle right brand badge
  ctx.fillStyle = '#93C5FD';
  ctx.font = '600 18px system-ui, -apple-system, sans-serif';
  ctx.fillText('DDL ALAS DE ÁGUILA AD · ENSEÑANZA', 56, 36);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px system-ui, -apple-system, sans-serif';
  const headerTitle = slideTitle || `Diapositiva ${slideNumber}`;
  ctx.fillText(headerTitle.slice(0, 68), 56, 68);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 18px monospace';
  const counterLabel = `${slideNumber} / ${totalSlides}`;
  const counterW = ctx.measureText(counterLabel).width;
  ctx.fillText(counterLabel, 1224 - counterW, 56);

  // Divider line
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(56, 114, 1168, 2);

  const hasImg = Boolean(embeddedImage && embeddedImage.width > 0 && embeddedImage.height > 0);
  const textMaxWidth = hasImg ? 680 : 1160;

  let y = 165;
  ctx.fillStyle = '#0F172A';
  ctx.font = '500 28px system-ui, -apple-system, sans-serif';

  const bodyItems = paragraphs.length > 0 ? paragraphs : [slideTitle || `Diapositiva ${slideNumber}`];
  for (const para of bodyItems) {
    if (y > 650) break;
    const wrapped = wrapTextLines(ctx, para, textMaxWidth);
    if (wrapped.length === 0) continue;

    // Bullet indicator
    ctx.fillStyle = '#1D4ED8';
    ctx.beginPath();
    ctx.arc(64, y - 9, 5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1E293B';
    for (let i = 0; i < wrapped.length; i += 1) {
      if (y > 665) break;
      ctx.fillText(wrapped[i], 84, y);
      y += 40;
    }
    y += 12;
  }

  if (hasImg && embeddedImage) {
    const boxX = 780;
    const boxY = 140;
    const boxW = 444;
    const boxH = 510;
    const ratio = Math.min(boxW / embeddedImage.width, boxH / embeddedImage.height);
    const drawW = Math.round(embeddedImage.width * ratio);
    const drawH = Math.round(embeddedImage.height * ratio);
    const drawX = boxX + Math.round((boxW - drawW) / 2);
    const drawY = boxY + Math.round((boxH - drawH) / 2);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX, boxY, boxW, boxH);
    ctx.drawImage(embeddedImage, drawX, drawY, drawW, drawH);
  }

  return canvasToBoundedJpegDataUrl(canvas);
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function parsePptxToSlides(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ParsedTeachingDocument> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideEntries = Object.keys(zip.files)
    .map((path) => {
      const match = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
      return match ? { path, num: Number(match[1]) } : null;
    })
    .filter((entry): entry is { path: string; num: number } => Boolean(entry))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new Error('No se encontraron diapositivas válidas dentro del archivo .pptx.');
  }

  const maxSlides = Math.min(slideEntries.length, VALIDATION_LIMITS.TEACHING_MAX_SLIDES);
  const parser = new DOMParser();
  const slides: ParsedTeachingSlide[] = [];

  for (let idx = 0; idx < maxSlides; idx += 1) {
    const entry = slideEntries[idx];
    onProgress?.(idx + 1, maxSlides);
    const xmlStr = await zip.files[entry.path].async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');

    const pNodes = Array.from(doc.getElementsByTagName('a:p'));
    const paragraphs: string[] = [];
    for (const pNode of pNodes) {
      const textNodes = Array.from(pNode.getElementsByTagName('a:t'));
      const line = textNodes.map((n) => n.textContent ?? '').join('').trim();
      if (line) paragraphs.push(line);
    }

    // Attempt to find first referenced image for this slide
    let embeddedImg: HTMLImageElement | null = null;
    try {
      const relPath = `ppt/slides/_rels/slide${entry.num}.xml.rels`;
      const relFile = zip.files[relPath];
      if (relFile) {
        const relXml = await relFile.async('string');
        const relDoc = parser.parseFromString(relXml, 'application/xml');
        const rels = Array.from(relDoc.getElementsByTagName('Relationship'));
        for (const rel of rels) {
          const typeAttr = rel.getAttribute('Type') || '';
          const targetAttr = rel.getAttribute('Target') || '';
          if (typeAttr.endsWith('/image') && targetAttr) {
            const normalizedTarget = targetAttr.replace(/^\.\.\//, 'ppt/').replace(/^\/+/, '');
            const mediaFile =
              zip.files[normalizedTarget] ||
              zip.files[`ppt/media/${normalizedTarget.split('/').pop()}`];
            if (mediaFile && !/\.(emf|wmf)$/i.test(normalizedTarget)) {
              const blob = await mediaFile.async('blob');
              embeddedImg = await loadImageFromBlob(blob);
              if (embeddedImg) break;
            }
          }
        }
      }
    } catch {
      embeddedImg = null;
    }

    const slideTitle = paragraphs[0] || `Diapositiva ${idx + 1}`;
    const bodyParagraphs = paragraphs.length > 1 ? paragraphs.slice(1) : paragraphs;
    const bodyText = bodyParagraphs.join('\n');

    slides.push({
      slideIndex: idx,
      title: clampText(slideTitle, VALIDATION_LIMITS.TEACHING_TITLE_MAX),
      bodyText: clampText(bodyText, VALIDATION_LIMITS.TEACHING_SLIDE_BODY_MAX),
      imageDataUrl: renderPptxSlideToDataUrl(
        idx + 1,
        maxSlides,
        slideTitle,
        bodyParagraphs,
        embeddedImg
      ),
    });
  }

  return {
    suggestedTitle: clampText(
      stripExtension(file.name) || 'Presentación',
      VALIDATION_LIMITS.TEACHING_TITLE_MAX
    ),
    fileName: clampText(file.name, VALIDATION_LIMITS.TEACHING_FILE_NAME_MAX),
    fileType: 'pptx',
    slides,
    truncatedNotice:
      slideEntries.length > maxSlides
        ? `La presentación tiene ${slideEntries.length} diapositivas; se cargaron las primeras ${maxSlides}.`
        : undefined,
  };
}

async function parseImageToSlide(file: File): Promise<ParsedTeachingDocument> {
  const img = await loadImageFromBlob(file);
  if (!img) {
    throw new Error('No se pudo leer la imagen seleccionada.');
  }

  const maxW = 1280;
  const ratio = Math.min(1, maxW / Math.max(1, img.width));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(320, Math.round(img.width * ratio));
  canvas.height = Math.max(180, Math.round(img.height * ratio));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo preparar la imagen.');
  }
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const suggestedTitle = clampText(
    stripExtension(file.name) || 'Lámina de Enseñanza',
    VALIDATION_LIMITS.TEACHING_TITLE_MAX
  );

  return {
    suggestedTitle,
    fileName: clampText(file.name, VALIDATION_LIMITS.TEACHING_FILE_NAME_MAX),
    fileType: 'image',
    slides: [
      {
        slideIndex: 0,
        title: suggestedTitle,
        bodyText: '',
        imageDataUrl: canvasToBoundedJpegDataUrl(canvas),
      },
    ],
  };
}

export async function parseTeachingPresentationFile(
  file: File,
  onProgress?: (current: number, total: number) => void
): Promise<ParsedTeachingDocument> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
    return parsePdfToSlides(file, onProgress);
  }
  if (
    lower.endsWith('.pptx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    return parsePptxToSlides(file, onProgress);
  }
  if (lower.endsWith('.ppt')) {
    throw new Error(
      'El formato antiguo .ppt no es compatible directamente. Guárdalo como .pptx o .pdf desde PowerPoint y vuelve a cargarlo.'
    );
  }
  if (/\.(png|jpg|jpeg|webp)$/i.test(lower) || file.type.startsWith('image/')) {
    return parseImageToSlide(file);
  }
  throw new Error('Formato no compatible. Selecciona un archivo PDF (.pdf), PowerPoint (.pptx) o imagen (.png, .jpg).');
}

export interface NormalizedPoint {
  x: number; // 0..1
  y: number; // 0..1
}

export function encodeStrokePoints(points: NormalizedPoint[]): string {
  const encoded = points
    .map((pt) => {
      const ix = Math.max(0, Math.min(10000, Math.round(pt.x * 10000)));
      const iy = Math.max(0, Math.min(10000, Math.round(pt.y * 10000)));
      return `${ix},${iy}`;
    })
    .join(';');
  if (encoded.length <= VALIDATION_LIMITS.TEACHING_STROKE_POINTS_MAX) {
    return encoded;
  }
  // Subsample evenly if stroke is extremely long
  const step = Math.ceil(points.length / 1800);
  const reduced = points.filter((_, idx) => idx % step === 0 || idx === points.length - 1);
  return reduced
    .map((pt) => {
      const ix = Math.max(0, Math.min(10000, Math.round(pt.x * 10000)));
      const iy = Math.max(0, Math.min(10000, Math.round(pt.y * 10000)));
      return `${ix},${iy}`;
    })
    .join(';')
    .slice(0, VALIDATION_LIMITS.TEACHING_STROKE_POINTS_MAX);
}

export function decodeStrokePoints(pointsEncoded: string): NormalizedPoint[] {
  if (!pointsEncoded) return [];
  const pts: NormalizedPoint[] = [];
  for (const pair of pointsEncoded.split(';')) {
    if (!pair) continue;
    const [sx, sy] = pair.split(',');
    const ix = Number(sx);
    const iy = Number(sy);
    if (Number.isFinite(ix) && Number.isFinite(iy)) {
      pts.push({ x: ix / 10000, y: iy / 10000 });
    }
  }
  return pts;
}
