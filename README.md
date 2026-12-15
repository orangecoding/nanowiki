<p align="center">
  <img src="docs/nanowiki.png" alt="NanoWiki logo" width="120">
</p>

<h1 align="center">NanoWiki</h1>

<p align="center">
  A small self-hosted wiki for a folder of Markdown files.<br>
  No accounts, no cloud, no database to look after.
</p>

<p align="center">
  <a href="https://github.com/orangecoding/nanowiki/actions/workflows/test.yml"><img src="https://github.com/orangecoding/nanowiki/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="https://github.com/orangecoding/nanowiki/actions/workflows/docker.yml"><img src="https://github.com/orangecoding/nanowiki/actions/workflows/docker.yml/badge.svg" alt="Docker image"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#ai-rewrite-optional">AI rewrite</a> ·
  <a href="#development">Development</a>
</p>

![NanoWiki showing a page with a Mermaid diagram, a table, the file tree and the page outline](docs/screen.png)

Point NanoWiki at a folder and every `.md` file in it becomes a page. You get an editor, full-text search and a file tree in the browser, while your notes stay plain Markdown on disk. Edit them in your IDE, sync them with git or Syncthing, grep them. NanoWiki picks up the changes.

## Quick start

```bash
docker run -d --name nanowiki -p 3000:3000 -v /path/to/your/wiki:/data ghcr.io/orangecoding/nanowiki:latest
```

Open [http://localhost:3000](http://localhost:3000) and start writing.

> [!WARNING]
> Login is off until you turn it on. Until then anyone who can reach the port can read and edit every page. Keep NanoWiki on your own machine or network, or turn on [Login](#login) first.

## Features

**Writing**

- WYSIWYG editor. Type `/` for the block menu, select text for the formatting toolbar.
- Tables with controls to add and remove rows and columns.
- Code blocks with syntax highlighting.
- Mermaid diagrams (flowchart, sequence, mind map, Gantt) with a live preview while you type.
- Raw mode when you'd rather edit the Markdown directly.
- Drop an image into a page and it's saved next to the `.md` file.
- Link to another page from the `/` menu, or drag a page from the tree into the text.

**Finding things**

- `⌘K` / `Ctrl+K` opens the command palette: recent pages, file names and full-text search over every page (SQLite FTS5). Type `>` for actions.
- An "On this page" outline that follows along as you scroll.

**Files**

- File tree to create, rename, delete and move pages and folders (drag and drop).
- Auto-save half a second after you stop typing.
- Changes made outside the app show up right away. If the page you have open changed on disk, NanoWiki asks before reloading it.

**Extras**

- Optional [AI rewrite](#ai-rewrite-optional) for a selection or a whole page, using OpenAI, Anthropic or a local Ollama model.
- Appearance settings for accent color, reading width and density.
- Optional [Login](#login) with passkeys.
- Optional [MCP server](#mcp-server) so AI agents like Claude Code can read your pages and, if you allow it, write them.

<p align="center">
  <img src="docs/search.png" alt="Command palette with full-text search results" width="760">
</p>

### Keyboard shortcuts

| Keys                     | Action                              |
| ------------------------ | ----------------------------------- |
| `⌘K` / `Ctrl+K` (or `F`) | Open the command palette and search |
| `Ctrl+N` (macOS)         | New page in the current folder      |
| `/`                      | Block menu inside the editor        |
| `Esc`                    | Close menus and dialogs             |

## Installation

### Docker Compose

```bash
git clone https://github.com/orangecoding/nanowiki.git
cd nanowiki
docker compose up -d
```

Without a `.env` file this serves `./data` on port 3000. To use another folder or port, copy `.env.example` to `.env` and set `NANOWIKI_DATA_DIR` and `PORT`.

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

Needs Node.js 22.22 or newer and Yarn.

```bash
git clone https://github.com/orangecoding/nanowiki.git
cd nanowiki
yarn install
cp .env.example .env   # then set NANOWIKI_DATA_DIR
yarn start
```

`yarn start` builds the frontend and serves everything on `PORT` from `.env` (3001 in the example file).

## Configuration

Everything is configured with environment variables. Outside Docker they're read from `.env` in the project root.

| Variable            | Default                       | Description                                         |
| ------------------- | ----------------------------- | --------------------------------------------------- |
| `NANOWIKI_DATA_DIR` | `/data` in Docker, else none  | Folder with your Markdown files. Must exist.        |
| `PORT`              | `3000` in Docker, else `3001` | HTTP port.                                          |
| `LOG_LEVEL`         | `info`                        | `debug`, `info`, `warn` or `error`.                 |
| `TRUST_PROXY`       | off                           | Address of your reverse proxy, see [Login](#login). |

The LLM variables are listed under [AI rewrite](#ai-rewrite-optional).

### Where your data lives

Your folder is the source of truth. NanoWiki adds two things to it:

- `.nanowiki.db`, a SQLite file with the search index, your settings, the passkeys and the MCP token. Add it to `.gitignore` if the folder is a git repo.
- Images you drop into a page, stored next to that page's `.md` file.

Keep `.nanowiki.db` out of Syncthing, Dropbox or iCloud. Two NanoWiki instances sharing one live SQLite file would share their settings at best and corrupt the file at worst. Sync the Markdown, not the database.

Deleting `.nanowiki.db` is safe: the search index is rebuilt on the next start. It also turns Login and MCP off and drops all passkeys and the MCP token, which is the way back in if you lost every passkey. Stop NanoWiki first, delete the file, then start it again. A running NanoWiki keeps using the file it has open.

## Login

Open **Settings** at the bottom of the sidebar and turn on **Login**. NanoWiki signs you in with a passkey (Touch ID, Windows Hello, your phone or a security key). There are no passwords and no user names. When you turn Login on the first time, NanoWiki asks for a name and creates your first passkey right there, so you can't lock yourself out. Add more passkeys for your other devices in the same place.

<p align="center">
  <img src="docs/login.png" alt="Sign-in screen with the Sign in with passkey button" width="480">
</p>

Passkeys only work over HTTPS or on `localhost`. They don't work on a plain IP address such as `192.168.1.10`, so give NanoWiki a domain name and a certificate if you open it from other devices.

A passkey belongs to the address it was created on. One made on `http://localhost:3001` won't sign you in on `https://wiki.example.com`. Add a passkey on each address you use.

With Login on it's fine to put NanoWiki on the internet behind an HTTPS reverse proxy (Caddy, Traefik, nginx):

- The proxy has to pass the `Host` header through. Caddy and Traefik do that by default, nginx needs `proxy_set_header Host $host;`.
- Set `TRUST_PROXY` to the address of your proxy so NanoWiki sees the real client address. Sign-in attempts are rate limited per client: after 5 failed sign-ins a client is locked out for 15 minutes. Without `TRUST_PROXY` every request looks like it comes from the proxy, and one attacker could lock you out.

| Proxy runs                               | Set                                          |
| ---------------------------------------- | -------------------------------------------- |
| on the same machine                      | `TRUST_PROXY=loopback`                       |
| in another container of a Docker network | `TRUST_PROXY=uniquelocal`, or the proxy's IP |
| somewhere else                           | its IP or CIDR, several separated by commas  |

`TRUST_PROXY=true` and a hop count such as `TRUST_PROXY=1` work too, but only if NanoWiki's port can't be reached except through the proxy and the proxy replaces `X-Forwarded-For` instead of adding to it. nginx's usual `$proxy_add_x_forwarded_for` adds to it, so a client could pick the address it gets counted under. Prefer the address.

## MCP server

NanoWiki can act as an [MCP](https://modelcontextprotocol.io) server, so an agent such as Claude Code can look things up in your wiki or write pages for you. Turn on **MCP server** in **Settings**. The page shows the endpoint (`https://<your-host>/mcp`) and a token. Click **Show** or **Copy** to get it, **Rotate** to make a new one (connected clients stop working until they get it).

<p align="center">
  <img src="docs/settings.png" alt="Settings page with Login and MCP server turned on, showing passkeys, endpoint, token and the Claude Code command" width="760">
</p>

To add NanoWiki to Claude Code, copy the ready command from the **Claude Code** row in Settings, or write it yourself:

```bash
claude mcp add --transport http nanowiki https://wiki.example.com/mcp --header "Authorization: Bearer <token>"
```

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

## AI rewrite (optional)

Select text and click **AI Rewrite**, or type `/` and pick **Rewrite page**. Choose a tone (Neutral, Formal, Casual, Friendly) and a style (Professional, Creative, Concise, Detailed), then accept or revert the result.

Set up one provider. If none is configured, the AI buttons are hidden.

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
