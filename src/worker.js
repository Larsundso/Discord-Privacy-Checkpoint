import { ZipReader, BlobReader, BlobWriter, TextWriter, configure } from '@zip.js/zip.js';
import { analyze } from './analyze.js';

configure({ useWebWorkers: false }); // already inside a worker

onmessage = async ({ data }) => {
  try {
    const files = data.zip ? await zipFiles(data.zip) : data.files.map(({ path, file }) => ({
      path,
      size: file.size,
      text: () => file.text(),
      blob: async () => file,
      stream: () => file.stream().pipeThrough(new TextDecoderStream()),
    }));
    let last = 0;
    const result = await analyze(files, { ...data.opts, gameNames: await loadGameNames() }, (p) => {
      if (Date.now() - last < 200) return;
      last = Date.now();
      postMessage({ progress: p });
    });
    postMessage({ result });
  } catch (err) {
    postMessage({ error: err.message || String(err) });
  }
};

async function zipFiles(file) {
  const entries = await new ZipReader(new BlobReader(file)).getEntries();
  return entries.filter((e) => !e.directory).map((e) => ({
    path: e.filename,
    size: e.uncompressedSize,
    text: () => e.getData(new TextWriter()),
    blob: () => e.getData(new BlobWriter()),
    stream() {
      const pipe = new TransformStream();
      e.getData(pipe.writable).catch(() => {}); // failure surfaces as an errored readable below
      return pipe.readable.pipeThrough(new TextDecoderStream());
    },
  }));
}

// IGDB snapshot shipped with the site (scripts/igdb-snapshot.mjs). Same-origin static file, nothing about the user is sent.
async function loadGameNames() {
  try {
    const r = await fetch(new URL('../igdb-games.txt', import.meta.url));
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return new Set((await r.text()).split('\n'));
  } catch (err) {
    console.warn('Game list unavailable, counting every detected app as a game:', err);
    return undefined;
  }
}
