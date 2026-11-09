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
- Idea capture, customizable exercise goals and dated duration records, dated journals, and categorized expense records.
- Completion and priority charts derived from task data.
- Responsive desktop and mobile layouts, keyboard-accessible controls.
- Browser-local persistence, JSON export and validated backup import from the workspace or review page.
- Task search, completion and priority filters, all-date browsing, and reversible deletion.
- Date-derived project deadlines, optional task reminder times, and date-filtered daily statistics.
- Monthly expense totals calculated in integer cents.
- In-page due reminders; optional browser notifications while the page stays open.
- External links to live trend pages from the news section.

Data is saved in the current browser. Export JSON to keep a backup or transfer data to another browser. Existing personal records are preserved. System notifications require browser permission and an open page. Cloud synchronization, background push, weather and embedded news aggregation are not configured.
