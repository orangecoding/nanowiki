/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { config } from '../src/config.js';
import { build } from '../src/server.js';
import { initSearch, search } from '../src/services/search.js';
import { closeDb } from '../src/services/db.js';

let tmpDir, app;

beforeEach(async () => {
  tmpDir = mkdtempSync(join(tmpdir(), 'nanowiki-routes-'));
  config.dataDir = tmpDir;
  initSearch();
  app = await build();
});

afterEach(async () => {
  await app.close();
  closeDb();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe('GET /api/files', () => {
  it('returns empty array for empty dir', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/files' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual([]);
  });

  it('returns tree with files', async () => {
    writeFileSync(join(tmpDir, 'readme.md'), '# hi');
    const res = await app.inject({ method: 'GET', url: '/api/files' });
    const body = JSON.parse(res.body);
    expect(body[0].name).toBe('readme.md');
  });
});

describe('POST /api/files', () => {
  it('creates a file', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/files',
      payload: { type: 'file', path: 'new.md' },
    });
    expect(res.statusCode).toBe(201);
    const tree = JSON.parse((await app.inject({ method: 'GET', url: '/api/files' })).body);
    expect(tree.find((n) => n.name === 'new.md')).toBeTruthy();
  });

  it('creates a folder', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/files',
      payload: { type: 'folder', path: 'docs' },
    });
    expect(res.statusCode).toBe(201);
  });
});

describe('PUT /api/files/*', () => {
  it('renames a file', async () => {
    writeFileSync(join(tmpDir, 'old.md'), '');
    const res = await app.inject({
      method: 'PUT',
      url: '/api/files/old.md',
      payload: { newPath: 'new.md' },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('DELETE /api/files/*', () => {
  it('deletes a file', async () => {
    writeFileSync(join(tmpDir, 'bye.md'), '');
    const res = await app.inject({ method: 'DELETE', url: '/api/files/bye.md' });
    expect(res.statusCode).toBe(204);
  });
});

describe('GET /api/content/*', () => {
  it('returns file content', async () => {
    writeFileSync(join(tmpDir, 'note.md'), '# Hello');
    const res = await app.inject({ method: 'GET', url: '/api/content/note.md' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).content).toBe('# Hello');
  });

  it('returns 404 for missing file', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/content/missing.md' });
    expect(res.statusCode).toBe(404);
  });
});

describe('PUT /api/content/*', () => {
  it('saves file content', async () => {
    writeFileSync(join(tmpDir, 'note.md'), '');
    const res = await app.inject({
      method: 'PUT',
      url: '/api/content/note.md',
      payload: { content: '# Updated' },
    });
    expect(res.statusCode).toBe(200);
    const check = await app.inject({ method: 'GET', url: '/api/content/note.md' });
    expect(JSON.parse(check.body).content).toBe('# Updated');
  });
});

describe('search index updates', () => {
  it('indexes a newly created file by name', async () => {
    await app.inject({ method: 'POST', url: '/api/files', payload: { type: 'file', path: 'mypage.md' } });
    const results = search('mypage');
    expect(results.some((r) => r.path === 'mypage.md')).toBe(true);
  });

  it('updates index when a file is renamed', async () => {
    writeFileSync(join(tmpDir, 'before.md'), 'unique rename content');
    await app.inject({ method: 'PUT', url: '/api/files/before.md', payload: { newPath: 'after.md' } });
    expect(search('unique rename content').some((r) => r.path === 'after.md')).toBe(true);
    expect(search('unique rename content').some((r) => r.path === 'before.md')).toBe(false);
  });

  it('updates index when a folder is renamed', async () => {
    mkdirSync(join(tmpDir, 'olddir'));
    writeFileSync(join(tmpDir, 'olddir', 'page.md'), 'folder rename test');
    await app.inject({ method: 'PUT', url: '/api/files/olddir', payload: { newPath: 'newdir' } });
    expect(search('folder rename test').some((r) => r.path === 'newdir/page.md')).toBe(true);
    expect(search('folder rename test').some((r) => r.path === 'olddir/page.md')).toBe(false);
  });

  it('removes file from index on delete', async () => {
    writeFileSync(join(tmpDir, 'gone.md'), 'content to be deleted');
    await app.inject({ method: 'DELETE', url: '/api/files/gone.md' });
    expect(search('content to be deleted')).toHaveLength(0);
  });

  it('removes all folder files from index on folder delete', async () => {
    mkdirSync(join(tmpDir, 'todelete'));
    writeFileSync(join(tmpDir, 'todelete', 'a.md'), 'folder delete alpha');
    writeFileSync(join(tmpDir, 'todelete', 'b.md'), 'folder delete beta');
    await app.inject({ method: 'DELETE', url: '/api/files/todelete' });
    expect(search('folder delete alpha')).toHaveLength(0);
    expect(search('folder delete beta')).toHaveLength(0);
  });
});

const BOUNDARY = '----nanowikitest';

async function waitFor(check, timeout = 2000) {
  const until = Date.now() + timeout;
  while (!check()) {
    if (Date.now() > until) throw new Error('condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function postMultipart(url, partHeaders, content) {
  const payload =
    `--${BOUNDARY}\r\n` + partHeaders.map((h) => `${h}\r\n`).join('') + `\r\n${content}\r\n` + `--${BOUNDARY}--\r\n`;
  return app.inject({
    method: 'POST',
    url,
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
  });
}

function uploadImage(filename, content = 'png-bytes', note = 'note.md') {
  const url = `/api/images/${note.split('/').map(encodeURIComponent).join('/')}`;
  return postMultipart(
    url,
    [`Content-Disposition: form-data; name="file"; filename="${filename}"`, 'Content-Type: image/png'],
    content,
  );
}

describe('POST /api/images/*', () => {
  it('saves the image next to the note and serves it under /files/', async () => {
    const res = await uploadImage('pic.png');
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ relativePath: './pic.png', urlPath: '/files/pic.png' });
    const served = await app.inject({ method: 'GET', url: '/files/pic.png' });
    expect(served.statusCode).toBe(200);
  });

  it('puts the image in the folder of a nested note', async () => {
    const res = await uploadImage('pic.png', 'png-bytes', 'notes/deep/note.md');
    expect(JSON.parse(res.body).urlPath).toBe('/files/notes/deep/pic.png');
    expect(readFileSync(join(tmpDir, 'notes', 'deep', 'pic.png'), 'utf8')).toBe('png-bytes');
  });

  it('strips leading dots so the image is not hidden from /files/', async () => {
    const res = await uploadImage('.hidden.png');
    expect(JSON.parse(res.body)).toEqual({ relativePath: './hidden.png', urlPath: '/files/hidden.png' });
    const served = await app.inject({ method: 'GET', url: '/files/hidden.png' });
    expect(served.statusCode).toBe(200);
  });

  it('suffixes a counter when the name is taken', async () => {
    await uploadImage('Shot.PNG');
    const res = await uploadImage('Shot.PNG');
    expect(JSON.parse(res.body).relativePath).toBe('./Shot-1.png');
  });

  it('rejects names that are only dots and an extension', async () => {
    expect((await uploadImage('.png')).statusCode).toBe(415);
    expect((await uploadImage('..png')).statusCode).toBe(415);
    expect(readdirSync(tmpDir).filter((n) => n.endsWith('png'))).toEqual([]);
  });

  it('percent-encodes the URL so names with spaces and URL characters stay linkable', async () => {
    const note = 'My Notes/C# 100%.md';
    for (const name of [
      'Bildschirmfoto 2026-12-10 um 10.15.32.png',
      'bug #12.png',
      'what?.png',
      '100%.png',
      'a(1.png',
    ]) {
      const res = await uploadImage(name, `bytes of ${name}`, note);
      expect(res.statusCode).toBe(200);
      const { urlPath, relativePath } = JSON.parse(res.body);
      expect(urlPath).not.toMatch(/[\s#?()]/);
      expect(relativePath).not.toMatch(/[\s#?()]/);
      const served = await app.inject({ method: 'GET', url: urlPath });
      expect(served.statusCode).toBe(200);
      expect(served.body).toBe(`bytes of ${name}`);
    }
  });

  it('gives concurrent uploads of the same name separate files', async () => {
    const results = await Promise.all([
      uploadImage('dup.png', 'A'.repeat(300000)),
      uploadImage('.dup.png', 'B'.repeat(1000)),
    ]);
    const names = results.map((r) => JSON.parse(r.body).relativePath).sort();
    expect(names).toEqual(['./dup-1.png', './dup.png']);
    const sizes = names.map((n) => readFileSync(join(tmpDir, n.slice(2))).length).sort((a, b) => a - b);
    expect(sizes).toEqual([1000, 300000]);
  });

  it('rejects an image over 10 MB and keeps nothing on disk', async () => {
    const res = await uploadImage('huge.png', 'x'.repeat(10 * 1024 * 1024 + 100));
    expect(res.statusCode).toBe(413);
    expect(existsSync(join(tmpDir, 'huge.png'))).toBe(false);
  });

  it('removes the partial file when the upload breaks off', async () => {
    await app.listen({ port: 0, host: '127.0.0.1' });
    const socket = connect(app.server.address().port, '127.0.0.1');
    await new Promise((resolve) => socket.once('connect', resolve));
    socket.write(
      'POST /api/images/note.md HTTP/1.1\r\nHost: localhost\r\n' +
        `Content-Type: multipart/form-data; boundary=${BOUNDARY}\r\nContent-Length: 200000\r\n\r\n` +
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="cut.png"\r\n` +
        'Content-Type: image/png\r\n\r\n' +
        'x'.repeat(50000),
    );
    await waitFor(() => existsSync(join(tmpDir, 'cut.png')));
    socket.destroy();
    await waitFor(() => !existsSync(join(tmpDir, 'cut.png')));
  });

  it('refuses a note path that resolves to the data dir itself', async () => {
    // Unique, because a regression would leave the file in the shared temp folder
    const name = `escape-${process.pid}-${Date.now()}.png`;
    for (const note of ['', '.', 'a/..']) {
      const res = await postMultipart(
        `/api/images/${note}`,
        [`Content-Disposition: form-data; name="file"; filename="${name}"`, 'Content-Type: image/png'],
        'x',
      );
      expect(res.statusCode).toBe(400);
    }
    expect(existsSync(join(tmpDir, '..', name))).toBe(false);
  });

  it('answers 400 for a file part without a name', async () => {
    const res = await postMultipart(
      '/api/images/note.md',
      ['Content-Disposition: form-data; name="file"', 'Content-Type: application/octet-stream'],
      'x',
    );
    expect(res.statusCode).toBe(400);
  });

  it('shortens long names to fit the file name limit', async () => {
    const long = 'a'.repeat(251) + '.png';
    const first = await uploadImage(long);
    const second = await uploadImage(long);
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    const name = decodeURIComponent(JSON.parse(second.body).relativePath.slice(2));
    expect(Buffer.byteLength(name)).toBeLessThanOrEqual(255);
    expect(name.endsWith('-1.png')).toBe(true);
  });
});

describe('GET /files/*', () => {
  it('serves images with a leading dot saved by older versions', async () => {
    writeFileSync(join(tmpDir, '.old.png'), 'old');
    mkdirSync(join(tmpDir, '.assets'));
    writeFileSync(join(tmpDir, '.assets', 'pic.png'), 'pic');
    expect((await app.inject({ method: 'GET', url: '/files/.old.png' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/files/.assets/pic.png' })).statusCode).toBe(200);
  });

  it('keeps other dotfiles private', async () => {
    mkdirSync(join(tmpDir, '.git'));
    writeFileSync(join(tmpDir, '.git', 'config'), 'token');
    expect((await app.inject({ method: 'GET', url: '/files/.nanowiki.db' })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: '/files/.git/config' })).statusCode).toBe(404);
  });

  it('sandboxes files a browser would run scripts from', async () => {
    writeFileSync(join(tmpDir, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    writeFileSync(join(tmpDir, 'pic.png'), 'png');
    const svg = await app.inject({ method: 'GET', url: '/files/x.svg' });
    expect(svg.headers['content-security-policy']).toMatch(/sandbox/);
    expect(svg.headers['x-content-type-options']).toBe('nosniff');
    const png = await app.inject({ method: 'GET', url: '/files/pic.png' });
    expect(png.headers['content-security-policy']).toBeUndefined();
    expect(png.headers['x-content-type-options']).toBe('nosniff');
  });
});

describe('DELETE /api/images/*', () => {
  it('deletes an image no note links to', async () => {
    writeFileSync(join(tmpDir, 'pic.png'), 'png');
    writeFileSync(join(tmpDir, 'a.md'), 'no images here');
    const res = await app.inject({ method: 'DELETE', url: '/api/images/pic.png' });
    expect(res.statusCode).toBe(204);
    expect(existsSync(join(tmpDir, 'pic.png'))).toBe(false);
  });

  it('keeps an image another note still links to, in any spelling', async () => {
    mkdirSync(join(tmpDir, 'My Notes'));
    writeFileSync(join(tmpDir, 'My Notes', 'a b.png'), 'png');
    writeFileSync(join(tmpDir, 'My Notes', 'my_pic.png'), 'png');
    writeFileSync(
      join(tmpDir, 'other.md'),
      '![x](/files/My%20Notes/a%20b.png)\n\n<img src="/files/My Notes/my\\_pic.png" width="200" />',
    );
    for (const url of ['/api/images/My%20Notes/a%20b.png', '/api/images/My%20Notes/my_pic.png']) {
      const res = await app.inject({ method: 'DELETE', url });
      expect(res.statusCode).toBe(409);
    }
    expect(existsSync(join(tmpDir, 'My Notes', 'a b.png'))).toBe(true);
    expect(existsSync(join(tmpDir, 'My Notes', 'my_pic.png'))).toBe(true);
  });
});

describe('folder rename', () => {
  it('points image links in all notes at the new folder', async () => {
    mkdirSync(join(tmpDir, 'notes'));
    mkdirSync(join(tmpDir, 'notes2'));
    writeFileSync(join(tmpDir, 'notes', 'pic 1.png'), 'png');
    writeFileSync(join(tmpDir, 'notes', 'a.md'), '![p](/files/notes/pic%201.png)\n\n![q](/files/notes2/keep.png)');
    writeFileSync(join(tmpDir, 'index.md'), 'see <img src="/files/notes/pic%201.png" width="10" />');
    const res = await app.inject({ method: 'PUT', url: '/api/files/notes', payload: { newPath: 'journal' } });
    expect(res.statusCode).toBe(200);
    expect(readFileSync(join(tmpDir, 'journal', 'a.md'), 'utf8')).toBe(
      '![p](/files/journal/pic%201.png)\n\n![q](/files/notes2/keep.png)',
    );
    expect(readFileSync(join(tmpDir, 'index.md'), 'utf8')).toBe(
      'see <img src="/files/journal/pic%201.png" width="10" />',
    );
    expect((await app.inject({ method: 'GET', url: '/files/journal/pic%201.png' })).statusCode).toBe(200);
  });
});

describe('cross-origin requests', () => {
  it('does not let other websites read the API', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/files', headers: { origin: 'https://evil.example' } });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
