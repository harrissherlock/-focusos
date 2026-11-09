# FocusOS

A local-first personal workspace for projects, monthly goals, weekly plans and daily tasks. Warm neutral cards, responsive navigation and shared task data connect planning with execution.

## Run and verify

Requires Node.js 22 or later. No runtime package dependencies.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. The development server also accepts `--port`.

```sh
npm run check
npm test
npm run build
```

The production output is `dist/`. Vercel uses the tracked static build configuration. GitHub Actions runs syntax checks, model/local-file tests and the production build.

## Features

- Projects, monthly goals, weekly plans and daily tasks with optional adjacent-level associations.
- Automatic carry-forward for active unfinished day/week/month items; stable IDs and original-cycle history.
- Backlog with larger-cycle review dates, grouped suspension, retained child subtrees and selective restoration.
- Project plans, weighted milestones, manual progress, editable progress logs and archive/restore.
- Daily step checklists; manual overall completion; priority, project and status filtering.
- Global search across planning records, inbox, schedules and locally indexed Markdown.
- Calendar, events, optional reminders and a quick inbox that converts into planning records.
- Period reports, current project progress and actual-completion-date statistics.
- Browser-local data, ten local backup snapshots, JSON transfer and legacy-data preservation.
- Read-only local Obsidian indexing, Markdown preview, full-text search, note associations, rename matching and Obsidian URI links.
- Local project directory association without enumerating or reading its files; manually recorded Windows paths can be copied to Explorer.

## Data and file access

Planning data uses the browser's local storage. Directory handles, note indexes and backup snapshots use IndexedDB. Note bodies are never sent to a server and are excluded from JSON planning backups. Old local data remains available for migration and export.

Use Chrome or Edge in HTTPS or localhost for directory access. Select a Vault through the directory picker, then use **Authorize and refresh index** after reconnecting. Directory permissions and local data belong to the current device, browser profile and website origin. A new preview URL has separate storage and may need a new authorization.

Only Markdown is indexed. Hidden directories and files above 2 MB are skipped, with a limit of 5,000 indexed notes per scan. Unique unchanged content can preserve a note association after a rename; ambiguous matches require manual reassociation. Preview supports basic Markdown and wiki links; plugin syntax, attachment embeds and rendered equations are outside the current renderer.

Project directory association stores a handle and folder label without inspecting project files. Browsers do not expose arbitrary full Windows paths or launch Explorer directly. Record a path in the project editor and copy it when needed. No local helper is installed.

Carry-forward runs at startup and when the date changes while the page is open. Closed periods are processed on the next opening. System notifications require permission and an open page. Cloud synchronization, background push and NAS services are not configured. The AI assistant remains a later phase.

See [implementation ledger](docs/IMPLEMENTATION_LEDGER.md) for scope and verification details.
