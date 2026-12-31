// Check-in photos: shrunk on the phone before saving, so they send quickly on a weak
// connection and don't fill the phone (about 100–200 KB each).
const MAX_SIDE = 1280;     // pixels, longest side
const MAX_BYTES = 200000;

/** Image file from the camera → JPEG data URL, at most MAX_SIDE px and about MAX_BYTES. */
export async function compressPhoto(file) {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(img, 0, 0, w, h);
  if (img.close) img.close();
  let url = '';
  for (const q of [0.7, 0.55, 0.42, 0.3]) {
    url = canvas.toDataURL('image/jpeg', q);
    if (url.length * 0.75 <= MAX_BYTES) break;
  }
  return url;
}

/** Decodes the photo the right way up (phone photos carry their rotation in EXIF). */
async function loadImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { /* fall back */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(img.src); resolve(img); };
    img.onerror = () => reject(new Error('Could not read the photo'));
    img.src = URL.createObjectURL(file);
  });
}

/** Approximate size of a data URL in KB. */
export const photoKb = (url) => Math.round((url.length * 0.75) / 1024);
