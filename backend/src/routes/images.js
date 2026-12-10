/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { safePath } from '../services/fileSystem.js';
import { IMAGE_EXTENSIONS, encodeUrlPath, filesUrl, isFileReferenced } from '../services/imageFiles.js';
import { pipeline } from 'node:stream/promises';
import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname, extname, basename, join, relative } from 'node:path';
import { config } from '../config.js';

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_NAME_BYTES = 255; // file name limit of common file systems, counted in bytes

// Shortens the stem (never the extension) until `stem + suffix` fits the file name limit
function fitName(stem, suffix) {
  const chars = [...stem];
  while (chars.length > 0 && Buffer.byteLength(chars.join('') + suffix) > MAX_NAME_BYTES) chars.pop();
  return chars.join('') + suffix;
}

// Creates the file exclusively, so concurrent uploads of the same name never share one file
async function createUnique(dir, stem, ext, originalExt) {
  for (let counter = 0; ; counter++) {
    const name = fitName(stem, counter === 0 ? originalExt : `-${counter}${ext}`);
    const dest = join(dir, name);
    try {
      return { name, dest, handle: await open(dest, 'wx') };
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
    }
  }
}

export default async function imagesRoutes(fastify) {
  fastify.post('/api/images/*', async (req, reply) => {
    const mdAbs = safePath(req.params['*']);
    // The image goes next to the note, so the path must name something inside the data dir
    if (mdAbs === config.dataDir) return reply.status(400).send({ error: 'Note path required' });
    const dir = dirname(mdAbs);

    const data = await req.file({ limits: { fileSize: MAX_BYTES } });
    if (!data) return reply.status(400).send({ error: 'No file' });
    if (typeof data.filename !== 'string') return reply.status(400).send({ error: 'No file name' });

    // Leading dots would turn the image into a hidden dotfile
    const filename = basename(data.filename).replace(/^\.+/, '');
    const ext = extname(filename).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) return reply.status(415).send({ error: 'Unsupported type' });
    const stem = filename.slice(0, -ext.length);

    await mkdir(dir, { recursive: true });
    const { name, dest, handle } = await createUnique(dir, stem, ext, filename.slice(stem.length));
    try {
      await pipeline(data.file, handle.createWriteStream());
    } catch (err) {
      await unlink(dest).catch(() => {});
      throw err;
    }
    // Over the limit multipart just stops reading, it does not fail the stream
    if (data.file.truncated) {
      await unlink(dest).catch(() => {});
      return reply.status(413).send({ error: 'Image is larger than 10 MB' });
    }

    return { relativePath: `./${encodeUrlPath(name)}`, urlPath: filesUrl(relative(config.dataDir, dest)) };
  });

  fastify.delete('/api/images/*', async (req, reply) => {
    const relPath = req.params['*'];
    const abs = safePath(relPath);
    const ext = extname(abs).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) return reply.status(415).send({ error: 'Not an image' });
    // Another note (or this one, written in a form the editor did not recognise) may still show it
    if (await isFileReferenced(relative(config.dataDir, abs))) {
      return reply.status(409).send({ error: 'Image is still used by a note' });
    }
    try {
      await unlink(abs);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    return reply.status(204).send();
  });
}
