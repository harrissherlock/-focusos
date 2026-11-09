# FocusOS

A personal workspace inspired by the supplied reference video, with a warm neutral dashboard, pastel task cards, calendar and live statistics.

## Run

Requires Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open http://localhost:3000.

## Check and build

```sh
npm run check
npm test
npm run build
```

Vercel serves `dist/` using the tracked configuration. GitHub Actions runs the same checks on pushes and pull requests.

## Features

- Daily plans with date selection, completion, priorities and notes.
- Short-, medium- and long-term projects with editable progress.
- Idea capture, dated reading and exercise check-in history, dated journals, and editable expense records.
- Completion and priority charts derived from task data.
- Responsive desktop and mobile layouts, keyboard-accessible controls.
- Browser-local persistence, JSON export and validated backup import from the workspace or review page.
- Date-derived project deadlines and reminders, and date-filtered daily statistics.
- External links to live trend pages from the news section.

Data is saved in the current browser. Use the backup action to download a copy. The initial dashboard contains editable sample content. The weather line in the reference is replaced by a daily greeting; no weather service is configured.
