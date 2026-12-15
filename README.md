<p align="center">
  <img src="docs/banner.svg" alt="NanoWiki: a small self-hosted wiki for a folder of Markdown files" width="100%">
</p>

<p align="center">
  <a href="https://github.com/orangecoding/nanowiki/actions/workflows/test.yml"><img src="https://github.com/orangecoding/nanowiki/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/orangecoding/nanowiki/actions/workflows/docker.yml"><img src="https://github.com/orangecoding/nanowiki/actions/workflows/docker.yml/badge.svg" alt="Docker image"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#features">Features</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#login">Login</a> ·
  <a href="#mcp-server">MCP server</a> ·
  <a href="#ai-rewrite">AI rewrite</a> ·
  <a href="#development">Development</a>
</p>

![NanoWiki showing a page with a Mermaid diagram, a table, the file tree and the page outline](docs/screen.png)

NanoWiki turns a folder of Markdown files into a wiki. Every `.md` file in it is a page, and in the browser you get an editor, full-text search and a file tree. There are no accounts and nothing goes to a cloud. Your notes stay plain Markdown on disk, so you can still edit them in your IDE, keep them in git or sync them with Syncthing.

## Quick start

All you need is Docker:

```bash
docker run -d --name nanowiki -p 3000:3000 -v /path/to/your/wiki:/data ghcr.io/orangecoding/nanowiki:latest
```

Replace `/path/to/your/wiki` with the folder that holds your notes, then open [http://localhost:3000](http://localhost:3000) and start writing.

> [!WARNING]
> Login is off until you turn it on. Until then anyone who can reach the port can read and edit every page. Keep NanoWiki on your own machine or network, or turn on [Login](#login) first.

## How it works

<p align="center">
  <img src="docs/how-it-works.svg" alt="NanoWiki in the browser reads and saves the Markdown files in your folder. Your editor, git or Syncthing work on the same files, and their changes show up in NanoWiki right away." width="100%">
</p>

Your folder is the source of truth. NanoWiki reads and saves the `.md` files in it and keeps your content nowhere else. Change a file outside the app, in your editor or with a `git pull`, and NanoWiki shows the change right away. If it's the page you have open, it asks before reloading.

NanoWiki adds two things to the folder:

- `.nanowiki.db`, a SQLite file with the search index, your settings, the passkeys and the MCP token. Add it to `.gitignore` if the folder is a git repo.
- Images you drop into a page. They're stored next to that page's `.md` file.

> [!IMPORTANT]
> Sync the Markdown, not the database. Keep `.nanowiki.db` out of Syncthing, Dropbox or iCloud: two NanoWiki instances sharing one live SQLite file would share their settings at best and corrupt the file at worst.

Deleting `.nanowiki.db` is safe. The search index is rebuilt on the next start. It also turns Login and MCP off and drops all passkeys and the MCP token, which makes it the way back in if you ever lose every passkey. Stop NanoWiki first, delete the file, then start it again (a running NanoWiki keeps using the file it has open).

## Features

### Writing

- WYSIWYG editor. Type `/` for the block menu, select text for the formatting toolbar.
- Tables with controls to add and remove rows and columns.
- Code blocks with syntax highlighting.
- Mermaid diagrams (flowchart, sequence, mind map, Gantt) with a live preview while you type.
- Raw mode for when you'd rather edit the Markdown directly.
- Drop an image into a page and it's saved next to the `.md` file.
- Link to another page from the `/` menu, or drag a page from the tree into the text.

### Finding things

- `⌘K` / `Ctrl+K` opens the command palette: recent pages, file names and full-text search over every page (SQLite FTS5). Start with `>` to get actions instead.
- An "On this page" outline that follows along as you scroll.

<p align="center">
  <img src="docs/search.png" alt="Command palette with full-text search results" width="760">
</p>

### Files

- A file tree to create, rename, delete and move pages and folders, with drag and drop.
- Auto-save half a second after you stop typing.
- Edits made outside the app show up right away, see [How it works](#how-it-works).

### Extras

- Appearance settings for accent color, reading width and density.
- Optional [AI rewrite](#ai-rewrite) for a selection or a whole page, using OpenAI, Anthropic or a local Ollama model.
- Optional [Login](#login) with passkeys.
- Optional [MCP server](#mcp-server), so AI agents like Claude Code can read your pages and, if you allow it, write them.

### Keyboard shortcuts

| Keys                                   | Action                              |
| -------------------------------------- | ----------------------------------- |
| `⌘K` / `Ctrl+K` (also `⌘F` / `Ctrl+F`) | Open the command palette and search |
| `Ctrl+N` (macOS)                       | New page in the current folder      |
| `/`                                    | Block menu inside the editor        |
| `Esc`                                  | Close menus and dialogs             |

## Installation

### Docker Compose

```bash
git clone https://github.com/orangecoding/nanowiki.git
cd nanowiki
docker compose up -d
```

Without a `.env` file this serves `./data` on port 3000. For another folder or port, copy `.env.example` to `.env` and set `NANOWIKI_DATA_DIR` and `PORT`. The keys for [AI rewrite](#ai-rewrite) go into the same file.

### Docker

```bash
docker run -d \
  --name nanowiki \
  --restart unless-stopped \
  -p 3000:3000 \
  -v /path/to/your/wiki:/data \
  ghcr.io/orangecoding/nanowiki:latest
```

Images are built for `linux/amd64` and `linux/arm64`, so a Raspberry Pi with a 64-bit OS works too.

### From source

Needs Node.js 22.22.2 or newer and Yarn.

```bash
git clone https://github.com/orangecoding/nanowiki.git
cd nanowiki
yarn install
cp .env.example .env   # then set NANOWIKI_DATA_DIR
yarn start
```

`yarn start` builds the frontend and serves everything on `PORT` from `.env` (3001 in the example file).

## Configuration

Everything is set with environment variables. Outside Docker they're read from `.env` in the project root.

| Variable            | Default                       | Description                                                         |
| ------------------- | ----------------------------- | ------------------------------------------------------------------- |
| `NANOWIKI_DATA_DIR` | `/data` in Docker, else none  | Folder with your Markdown files. Must exist.                        |
| `PORT`              | `3000` in Docker, else `3001` | HTTP port.                                                          |
| `LOG_LEVEL`         | `info`                        | `debug`, `info`, `warn` or `error`.                                 |
| `TRUST_PROXY`       | off                           | Address of your reverse proxy, see [reverse proxy](#reverse-proxy). |

The variables for the AI providers are listed under [AI rewrite](#ai-rewrite).

## Login

Open **Settings** at the bottom of the sidebar and turn on **Login**. NanoWiki signs you in with a passkey (Touch ID, Windows Hello, your phone or a security key), so there are no passwords and no user names. The first time you turn it on, NanoWiki asks for a name and creates your first passkey right there. That way you can't lock yourself out. Passkeys for your other devices are added in the same place.

<p align="center">
  <img src="docs/login.png" alt="Sign-in screen with the Sign in with passkey button" width="480">
</p>

Two things to know about passkeys:

- They only work over HTTPS or on `localhost`, not on a plain IP address such as `192.168.1.10`. If you open NanoWiki from other devices, give it a domain name and a certificate.
- A passkey belongs to the address it was created on. One made on `http://localhost:3001` won't sign you in on `https://wiki.example.com`, so add a passkey on each address you use.

Lost all of them? Deleting `.nanowiki.db` gets you back in, see [How it works](#how-it-works).

### Reverse proxy

With Login on it's fine to put NanoWiki on the internet behind an HTTPS reverse proxy (Caddy, Traefik, nginx). Two settings matter:

- The proxy has to pass the `Host` header through. Caddy and Traefik do that by default, nginx needs `proxy_set_header Host $host;`.
- Set `TRUST_PROXY` to the address of your proxy so NanoWiki sees the real client address. Sign-in attempts are rate limited per client: after 5 failed sign-ins a client is locked out for 15 minutes. Without `TRUST_PROXY` every request looks like it comes from the proxy, and one attacker could lock you out.

| Proxy runs                               | Set                                          |
| ---------------------------------------- | -------------------------------------------- |
| on the same machine                      | `TRUST_PROXY=loopback`                       |
| in another container of a Docker network | `TRUST_PROXY=uniquelocal`, or the proxy's IP |
| somewhere else                           | its IP or CIDR, several separated by commas  |

<details>
<summary>What about <code>TRUST_PROXY=true</code> or a hop count?</summary>
<br>

`TRUST_PROXY=true` and a hop count such as `TRUST_PROXY=1` work too, but only if NanoWiki's port can't be reached except through the proxy and the proxy replaces `X-Forwarded-For` instead of adding to it. nginx's usual `$proxy_add_x_forwarded_for` adds to it, so a client could pick the address it gets counted under. Prefer the address.

</details>

## MCP server

NanoWiki can act as an [MCP](https://modelcontextprotocol.io) server. An agent such as Claude Code can then look things up in your wiki or write pages for you.

1. Open **Settings** and turn on **MCP server**.
2. The page shows the endpoint (`https://<your-host>/mcp`) and a token. **Show** or **Copy** gets you the token.
3. Add NanoWiki to your agent. For Claude Code, copy the ready command from the **Claude Code** row in Settings, or write it yourself:

   ```bash
   claude mcp add --transport http nanowiki https://wiki.example.com/mcp --header "Authorization: Bearer <token>"
   ```

**Rotate** makes a new token. Connected clients stop working until they get the new one.

<p align="center">
  <img src="docs/settings.png" alt="Settings page with Login and MCP server turned on, showing passkeys, endpoint, token and the Claude Code command" width="760">
</p>

| Tool           | Access | Default | What it does                                           |
| -------------- | ------ | ------- | ------------------------------------------------------ |
| `list_pages`   | read   | on      | Lists folders and pages, optionally inside one folder. |
| `read_page`    | read   | on      | Returns the Markdown of one page.                      |
| `search_pages` | read   | on      | Full-text search, up to 20 matches.                    |
| `create_page`  | write  | off     | Creates a new page. Missing folders are created.       |
| `update_page`  | write  | off     | Replaces the whole content of an existing page.        |

Each tool can be switched on or off in Settings. Hidden files and folders, symlinks and paths outside the wiki are refused.

> [!WARNING]
> With MCP on and Login off, anyone who can reach NanoWiki can open Settings, copy the token and use the tools, write tools included. Only run it like that on your own machine. Settings shows a warning while this is the case.

## AI rewrite

Select text and click **AI Rewrite**, or type `/` and pick **Rewrite page**. Choose a tone (Neutral, Formal, Casual, Friendly) and a style (Professional, Creative, Concise, Detailed), then accept or revert the result.

It's optional and needs one provider. If none is configured, the AI buttons are hidden.

| Provider  | Variables                              | Default model       |
| --------- | -------------------------------------- | ------------------- |
| OpenAI    | `OPENAI_API_KEY`, `OPENAI_MODEL`       | `gpt-4o-mini`       |
| Anthropic | `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | `claude-sonnet-4-6` |
| Ollama    | `OLLAMA_BASE_URL`, `OLLAMA_MODEL`      | `llama3`            |

```bash
# .env, local Ollama example
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3
```

If more than one provider is set, OpenAI wins, then Anthropic, then Ollama.

> [!NOTE]
> With Docker Compose, put the variables in `.env` and they're passed into the container. With plain `docker run`, add them as `-e OPENAI_API_KEY=...`. To reach Ollama on the host from inside a container, use `http://host.docker.internal:11434` instead of `localhost`.

## Development

```bash
yarn install
cp .env.example .env   # set NANOWIKI_DATA_DIR
```

Run the backend and the Vite dev server in two terminals:

```bash
node --env-file=.env backend/src/server.js
```

```bash
yarn dev
```

The frontend runs at [http://localhost:5173](http://localhost:5173) with hot reload and proxies API calls to the backend.

| Command              | What it does                                |
| -------------------- | ------------------------------------------- |
| `yarn dev`           | Vite dev server (frontend only, hot reload) |
| `yarn build`         | Build the frontend into `frontend/dist`     |
| `yarn start`         | Build the frontend, then serve everything   |
| `yarn test`          | All tests (backend and frontend)            |
| `yarn test:backend`  | Backend tests only                          |
| `yarn test:frontend` | Frontend tests only                         |
| `yarn lint`          | ESLint                                      |
| `yarn format`        | Prettier, writes changes                    |
| `yarn format:check`  | Prettier, check only (used in CI)           |

Bug reports and pull requests are welcome in the [issue tracker](https://github.com/orangecoding/nanowiki/issues).

## License

Apache 2.0, see [LICENSE](LICENSE).
