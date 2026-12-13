// Test-only page: runs the real photo queue/worker under the production CSP and reports results.
import { createPhotoQueue } from '../../src/lib/photos/queue';

const queue = createPhotoQueue();
const input = document.querySelector('input')!;

async function bytesHaveExif(blob: Blob) {
  const text = new TextDecoder('latin1').decode(await blob.arrayBuffer());
  return text.includes('Exif') || text.includes('GPS');
}

async function size(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  const out = [bitmap.width, bitmap.height];
  bitmap.close();
  return out;
}

input.addEventListener('change', async () => {
  const results = await Promise.all(
    [...input.files!].map(async (file) => {
      const r = await queue.process(file);
      if (!r.ok) return { name: file.name, code: r.code };
      const p = r.photo;
      return {
        name: file.name,
        mime: p.mime,
        width: p.width,
        height: p.height,
        takenAt: p.takenAt,
        display: await size(p.display),
        thumb: await size(p.thumb),
        exif: (await bytesHaveExif(p.display)) || (await bytesHaveExif(p.thumb)),
      };
    }),
  );
  document.body.dataset.results = JSON.stringify(results);
});
