// On-device vision with Google MediaPipe models bundled in the app (Apache 2.0).
// Nothing is downloaded at run time and no frame ever leaves this computer.
import type { FaceDetector, ImageSegmenter, ImageSource } from '@mediapipe/tasks-vision';
import type { Project } from '../model/types';

export interface PersonMask { data: Uint8Array; w: number; h: number; }
/** Face box: centre and size, as fractions of the source frame. */
export interface FaceBox { x: number; y: number; w: number; h: number; score: number; }

type Vision = typeof import('@mediapipe/tasks-vision');
type Fileset = Awaited<ReturnType<Vision['FilesetResolver']['forVisionTasks']>>;

// The library loads the first time a smart tool needs it, so startup stays quick.
let library: Promise<Vision> | null = null;
const lib = () => (library ??= import('@mediapipe/tasks-vision'));
let fileset: Promise<Fileset> | null = null;
let segmenter: ImageSegmenter | null = null;
let detector: FaceDetector | null = null;
let segLoading: Promise<void> | null = null;
let faceLoading: Promise<void> | null = null;
let failure = '';

const asset = (p: string) => new URL(p, location.href).href;
const files = () => (fileset ??= lib().then((m) => m.FilesetResolver.forVisionTasks(asset('./mediapipe'))));
const ready = () => window.dispatchEvent(new Event('fl-ai-ready'));

/** GPU first for speed; the CPU path works everywhere if the GPU one is refused. */
async function withDelegate<T>(make: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> {
  try { return await make('GPU'); } catch (e) { console.warn('GPU inference unavailable, using CPU', e); return make('CPU'); }
}

export function loadSegmenter() {
  segLoading ??= (async () => {
    const [m, fs] = await Promise.all([lib(), files()]);
    segmenter = await withDelegate((delegate) => m.ImageSegmenter.createFromOptions(fs, {
      baseOptions: { modelAssetPath: asset('./models/selfie_segmenter.tflite'), delegate },
      runningMode: 'IMAGE', outputCategoryMask: false, outputConfidenceMasks: true,
    }));
    ready();
  })().catch((e) => { failure = `Person cutout could not start: ${e.message}`; console.error(e); });
  return segLoading;
}

export function loadFaceDetector() {
  faceLoading ??= (async () => {
    const [m, fs] = await Promise.all([lib(), files()]);
    detector = await withDelegate((delegate) => m.FaceDetector.createFromOptions(fs, {
      baseOptions: { modelAssetPath: asset('./models/face_detector.tflite'), delegate },
      runningMode: 'IMAGE', minDetectionConfidence: 0.45,
    }));
    ready();
  })().catch((e) => { failure = `Face detection could not start: ${e.message}`; console.error(e); });
  return faceLoading;
}

export const visionError = () => failure;

/** Load whatever the project needs before an export, so the first frames are right too. */
export async function prepareVision(p: Project) {
  const jobs: Promise<void>[] = [];
  if (p.clips.some((c) => c.cutout?.enabled)) jobs.push(loadSegmenter());
  if (p.clips.some((c) => c.faceBlur?.enabled)) jobs.push(loadFaceDetector());
  await Promise.all(jobs);
  if (failure) throw new Error(failure);
}

const maskCache = new Map<string, PersonMask>();
const faceCache = new Map<string, FaceBox[]>();
const lastFaces = new Map<string, { t: number; boxes: FaceBox[] }>();

function remember<V>(cache: Map<string, V>, key: string, value: V) {
  cache.set(key, value);
  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  return value;
}

/** Person-versus-background confidence for one frame, or null while the model loads. */
export function personMask(key: string, src: TexImageSource): PersonMask | null {
  const hit = maskCache.get(key);
  if (hit) return hit;
  if (!segmenter) { loadSegmenter(); return null; }
  const result = segmenter.segment(src as ImageSource);
  const m = result.confidenceMasks?.[0];
  if (!m) { result.close(); return null; }
  const f = m.getAsFloat32Array();
  const data = new Uint8Array(f.length);
  for (let i = 0; i < f.length; i++) data[i] = Math.round(Math.min(1, Math.max(0, f[i])) * 255);
  const out = { data, w: m.width, h: m.height };
  result.close();
  return remember(maskCache, key, out);
}

/**
 * Faces in one frame. A face missed for a moment keeps its last box briefly, so a
 * blur does not flicker off when the detector blinks.
 */
export function detectFaces(key: string, clipId: string, t: number, src: TexImageSource, w: number, h: number): FaceBox[] | null {
  const hit = faceCache.get(key);
  if (hit) return hit;
  if (!detector) { loadFaceDetector(); return null; }
  const found = detector.detect(src as ImageSource).detections
    .filter((d) => d.boundingBox)
    .map((d) => {
      const b = d.boundingBox!;
      return { x: (b.originX + b.width / 2) / w, y: (b.originY + b.height / 2) / h, w: b.width / w, h: b.height / h, score: d.categories?.[0]?.score ?? 1 };
    });
  const prev = lastFaces.get(clipId);
  const boxes = !found.length && prev && Math.abs(prev.t - t) < 0.4 ? prev.boxes : found;
  if (found.length) lastFaces.set(clipId, { t, boxes: found });
  return remember(faceCache, key, boxes);
}

/** Faces in a still frame, loading the model first. Used by tools such as auto reframe. */
export async function facesInFrame(src: TexImageSource, w: number, h: number): Promise<FaceBox[]> {
  await loadFaceDetector();
  if (!detector) throw new Error(failure || 'Face detection is unavailable');
  return detector.detect(src as ImageSource).detections.filter((d) => d.boundingBox).map((d) => {
    const b = d.boundingBox!;
    return { x: (b.originX + b.width / 2) / w, y: (b.originY + b.height / 2) / h, w: b.width / w, h: b.height / h, score: d.categories?.[0]?.score ?? 1 };
  });
}
