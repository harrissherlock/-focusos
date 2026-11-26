# FocusOS

A local-first personal workspace for projects, monthly goals, weekly plans and daily tasks. Warm neutral cards, responsive navigation and shared task data connect planning with execution.

## Personal workbench

The **总览** page keeps attention on today's actionable tasks and current project progress. A new or empty workspace shows one clear set of starting actions; modules without records remain hidden until relevant content exists. Dashboard modules use a responsive twelve-column grid, with adjustable widths from 25% to 100% of the available space. The grid keeps cards at readable widths and avoids large blank regions above the content. Today's tasks are organized by shared work categories.

Choose **总览 → 自定义布局** to open the settings panel on the right. Drag a card by the handle next to its title to reorder it, or drag its bottom-right corner to change both its width and height. The panel stays open while you adjust the cards. You can also precisely set widths and heights in the panel, move modules using the up/down buttons, show or hide modules, and control the number of records displayed. Use each module’s **显示** or **隐藏** button to control its visibility individually, including modules without records. An individually shown empty module remains visible across page refreshes. Enable **显示没有内容的模块** to display all other enabled empty modules at once. Changes are saved immediately and persist after refresh. The panel can be closed with **完成设置** or Escape. **恢复默认布局** restores the initial settings. On narrow screens, modules appear in the configured order in one column, and the settings panel moves to the bottom of the screen. Manual widths and heights are retained when switching between desktop and mobile layouts.

The **跨项目看板** displays board cards grouped by project, status or shared category. Cards remain connected to original daily tasks. Saved views preserve the current search, project and category filters.

Press **Ctrl+K** in FocusOS for a keyboard search across pages, tasks, projects, board cards, inspirations and indexed Obsidian notes.

## SQLite server storage (Windows and NAS)

This branch provides a persistent SQLite database for FocusOS planning data. On a local Windows installation, run `Start-FocusOS.cmd` and open `http://localhost:3000` using Edge or Chrome. Both browsers automatically connect to the **same** server database. Previously saved browser tasks are uploaded to SQLite when the local connection starts; an empty browser loads the database instead. Server writes use transactions with revision checks and retain the latest 30 revisions for recovery.

| Installation | Default SQLite file |
| --- | --- |
| Windows | `%LOCALAPPDATA%\\FocusOS\\data\\focusos.sqlite` |
| Linux | `~/.local/share/focusos/data/focusos.sqlite` |
| Docker / NAS | `/data/focusos.sqlite` (persistent named Docker volume) |

Configure `FOCUSOS_SQLITE_PATH` to select a different database file. Run `npm run backup` to create an independent database backup. Backups are kept under the local FocusOS data folder; `npm run backup -- <destination.sqlite>` writes to a chosen file. The Windows updater automatically creates a SQLite backup before replacing application files.

**Existing data:** On first server start, the SQLite database imports historical JSON synchronization revisions if such revisions exist. The browser then synchronizes its current local records. Exporting a JSON backup from **设置与数据** before first use is recommended. Clearing browser LocalStorage or IndexedDB will not remove committed SQLite records. Device-specific folder permissions, Obsidian note indexes, and locally stored AI settings remain private to that device.

**Other devices and NAS:** Run the Node.js server on the machine you control, configure a strong `FOCUSOS_SYNC_TOKEN`, and expose it to remote browsers through HTTPS. Each remote browser selects **设置与数据 → 多设备同步**, enters the server HTTPS address and token, and then receives the shared records. Server-side credentials are required for non-local API requests. For a Docker deployment, set `FOCUSOS_SYNC_TOKEN` in an untracked `.env` file and run `docker compose up -d --build`. Keep port 3000 restricted to your private network or a secure reverse proxy.

**Important:** A static Vercel preview cannot store data in the Windows or NAS SQLite database by itself; connect its browser to a separately deployed HTTPS sync server when needed. The same server retains the canonical synchronized records while the browser caches a copy for responsive editing. Unsent browser-only changes still require synchronization before clearing site data. See [SQLite deployment and recovery guide](docs/SQLITE_STORAGE.md).

## Shared categories and daily task grouping

FocusOS provides one shared hierarchical category system for **项目、月度目标、每周计划、每日任务、看板任务、灵感、收集箱**. Built-in top-level categories are **生活、科研、工作、学习、其他**. Use **设置与数据 → 分类管理 → 添加分类** to create additional top-level or nested categories. Existing records remain unchanged. Enter a classification path with `/`, for example `科研/论文研究` or `科研/数据标注`, in any project, task, idea or inbox editor.

A task with an empty category field automatically inherits its linked project's category or the next categorized parent task. Ideas, inbox entries and linked board tasks also inherit their associated record's category. An explicit category overrides inheritance; select **未分类** to intentionally leave a record outside the inherited category. Changing the project category immediately updates all records that inherit it, while their titles and task hierarchy remain unchanged.

On the **每日任务** page, select the **每日任务** list view, then choose **按分类分组** (default) or **普通列表**. The grouped view shows top-level sections such as 生活 and 科研, nested subcategories and their task counts. Tasks without a category appear in 未分类. The preference persists after refreshing. Category filters support hierarchical matching: choosing 科研 includes tasks under 科研/论文研究, 科研/数据标注, and other research subcategories. Project, monthly, weekly and daily lists share the category filter. The **跨项目看板** supports classification filters and grouping; **收集箱** and **灵感** can also be filtered by category.

Categories and explicit assignments are included in local backups, JSON exports, browser storage and optional workspace synchronization. Previous inspiration classifications and project-task associations remain compatible.

The **收集箱** supports an optional association with one existing project, monthly goal, weekly plan or daily task. Creating and editing a collection entry uses the same association selector; the collection list shows its linked item. When turning an entry into a formal task, the originating association is retained, and a compatible project or immediate parent is preselected. The conversion form allows adjusting planning fields. Collection associations are retained in backups and multi-device synchronization, including record recovery.

Tasks have optional **前置任务** references. Pending dependencies appear on board cards. Dependencies are checked for cycles. Batch operations for daily/weekly/monthly tasks can also adjust priority, associated project, planning parent or cycle. The original task records and histories are retained.

The **通知中心** gathers pending task reminders, deadlines, waiting follow-ups and scheduled events. Notifications can be marked read or deferred until the next day. The Windows scheduled reminders continue to work independently.

**设置与数据 → 本地关联检查** checks whether previously selected Windows project directories and Obsidian vaults remain authorized. It does not read project source files.

**AI 助手 → 批量修改建议** lets the configured model propose changes to priority, project association, notes or paused status for eligible tasks. It displays every proposed operation and only applies it after confirmation. A local snapshot is created before applying the changes. Only the displayed task context is sent to the configured model service.

## Windows desktop

For a ZIP download or local repository checkout:

1. Install Node.js 22 or newer.
2. Double-click `Start-FocusOS.cmd` to launch the local server and open `http://localhost:3000`.
3. Double-click `Update-FocusOS.cmd` to fetch the current development branch, save a local copy of the application and service data, run checks and restart FocusOS.

Both `localhost:3000` and `127.0.0.1:3000` can restore synchronized records from the same local SQLite database. Browser-local folder permissions and note indexes still belong to each browser profile. The updater backs up the application code, the SQLite database, server workspace revisions and server-side API keys to `%LOCALAPPDATA%\\FocusOS\\updates`. Browser localStorage is not accessible to this script; export JSON from FocusOS for an independent backup of your personal records.

The update script downloads from GitHub. For a private repository, sign in through GitHub CLI (`gh auth login`) on Windows first, or use a repository copy with appropriate access. Updating requires an internet connection. Windows desktop reminders still require separate authorization in FocusOS settings.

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

The production output is `dist/`. Vercel deploys the static interface together with the AI API route. GitHub Actions runs syntax checks, model/local-file tests and the production build.

## Features

- Projects, monthly goals, weekly plans and daily tasks with optional adjacent-level associations.
- Monthly, weekly and daily items can independently choose a project, while retaining their optional parent planning relationships.
- Individual and bulk deletion of projects and planning items, with confirmation and cleanup of dependent records. Deletion removes only the selected items. Related plans, board cards and local files are retained.
- Bulk management for daily board cards, backlog entries, inbox records and calendar events.
- Waiting board cards can include a reason and a follow-up date. The overview lists cards due today or overdue across projects and opens the original card for editing.
- Automatic carry-forward for active unfinished day/week/month items; stable IDs and original-cycle history.
- Backlog with larger-cycle review dates, grouped suspension, retained child subtrees and selective restoration.
- Project plans, shared hierarchical categories, weighted milestones, manual progress, editable progress logs and archive/restore.
- Daily tasks and board cards have separate creation screens. A board card can link to a daily task and show its current weekly plan, monthly goal and project. Board cards support drag-and-drop, and unfinished cards keep their column when carried forward. Daily tasks support step checklists.
- Global search across planning records, inbox, schedules and locally indexed Markdown.
- Calendar, events, optional reminders and a quick inbox that converts into planning records.
- Period reports, current project progress and actual-completion-date statistics.
- Editable display name, browser-local data, ten local backup snapshots, JSON transfer and legacy-data preservation.
- Recycle bin for projects, planning tasks, board cards, ideas, events and inbox records. Open **设置与数据 → 打开回收站** to recover one record at a time. Existing assignments are preserved, and available original associations are reconnected. Use the current server version to sync the recycle bin between devices.
- Read-only local Obsidian indexing, Markdown preview, full-text search, note associations, rename matching and Obsidian URI links.
- Local project folders can be created from FocusOS, initialized with Markdown project materials, and linked to existing projects; manual Windows paths can still be copied to File Explorer.

## AI assistant

Choose **AI 助手** in the sidebar. Select a date or scope and review the listed records before sending a question. The assistant uses task titles, status, dates and progress in that scope to answer questions or draft suggestions. Obsidian content, project paths, task descriptions and backups stay in the browser. Model replies are shown in the assistant panel. Open **用 AI 生成复盘** from the selected week or month in **统计复盘**, then edit and save the suggested text. In **提醒建议**, select a suggested task and save a reminder time. FocusOS checks the reminder while the page is open and can also display a system notification when browser permission is enabled.

For local use, start FocusOS with `npm run dev` and open `http://localhost:3000`. In **AI 助手 → 设置 API 密钥**, choose DeepSeek or OpenAI, paste the key and save. The key is saved in the current operating-system user's local configuration directory on the machine running FocusOS. On Windows this is `%LOCALAPPDATA%\FocusOS\ai`. Use the same dialog to replace or remove a saved key.

For hosted instances, set `OPENAI_API_KEY` or `DEEPSEEK_API_KEY` on the server. Also configure `FOCUSOS_AI_ACCESS_TOKEN` as a separate private access token and enter it in the assistant form. On Vercel, apply the variables to the relevant deployment environment and redeploy. Defaults are `gpt-5.4-mini` for OpenAI and `deepseek-flash` for DeepSeek. Set `OPENAI_MODEL` or `DEEPSEEK_MODEL` to choose another compatible text model. Locally saved keys take precedence over the corresponding environment variables when you open FocusOS directly on localhost.

Each submitted question can incur charges from the selected API provider.

## Data and file access

The Node.js server retains synchronized planning data and shared dashboard settings in SQLite. The browser also caches planning records in LocalStorage, while directory handles, note indexes and local backup snapshots use IndexedDB. When creating a local project folder or explicitly updating local project materials, FocusOS also writes an independent Markdown project snapshot to that folder. Note bodies are never sent to a server and are excluded from JSON planning backups. Old local data remains available for migration and export.

Use Chrome or Edge in HTTPS or localhost for directory access. Select a Vault through the directory picker, then use **Authorize and refresh index** after reconnecting. Directory permissions and local data belong to the current device, browser profile and website origin. A new preview URL has separate storage and may need a new authorization.

Only Markdown is indexed. Hidden directories and files above 2 MB are skipped, with a limit of 5,000 indexed notes per scan. Unique unchanged content can preserve a note association after a rename; ambiguous matches require manual reassociation. Preview supports basic Markdown and wiki links; plugin syntax, attachment embeds and rendered equations are outside the current renderer.

### Creating physical project folders

From **项目 → 新建项目**, the default option in compatible browsers is **在本地创建项目文件夹和资料**. Choose **选择本地父目录** and grant read/write access. FocusOS creates a new subdirectory named after the project and links it to the project record. The directory contains:

- `README.md` with the initial project description.
- `FocusOS/项目资料.md` with the project outline, nested phases, related monthly/weekly/daily tasks, ideas and inbox records.
- `资料/`, `文档/` and `成果/` for organizing working files.

A duplicate directory name is rejected so existing folders are not modified implicitly. Use **从文件夹新建** to connect an existing directory, **批量导入文件夹** to recognize immediate child folders under a selected parent, or **创建本地项目文件夹** in an existing project's detail view. Linked project folders can be updated through **更新本地项目资料**; only the matching FocusOS-managed Markdown export is replaced. Existing `README.md` content is preserved. User files are not deleted when project records are removed.

The browser folder picker is supported by current Chrome and Edge under HTTPS or localhost. The operating system's full Windows path is not exposed to websites; manually typed paths are retained for copying and do not create folders. File permissions and directory links apply to the current browser profile and website origin. The project Markdown snapshot is updated when requested using **更新本地项目资料**. Working files inside `资料/`, `文档/` and `成果/` remain directly managed through the operating system's file manager.

### Import Obsidian daily tasks

Open **从 Obsidian 导入** on the daily task page or **导入每日任务** on the Obsidian page. Choose a diary folder with year subdirectories such as `diary/2026/November.md`, choose an individual year folder, or select monthly Markdown files such as `2026-11.md`. Only monthly files directly inside year folders are read through the diary picker. Enter the source year for standalone files named only by month.

The preview reads dated groups such as `周五（13/11）` and `周六-周日（14-15/11）` with ordinary Markdown checkboxes. Adjacent reference links and indented continuation lines become task notes. Undated tasks can be selected and assigned a date in the preview. Completed tasks use the first date in the group as the completion date. Select older open tasks to put them in the backlog or schedule them for today. To review imported history, jump to any date on the daily task page.

Import reads the selected files locally and adds only selected records. Re-importing the same monthly filename, date group and task text skips records already imported. Changes to the source date or title are treated as new records. The original Markdown stays in Obsidian.

Carry-forward runs at startup and when the date changes while the page is open. Closed periods are processed on the next opening. Browser notifications require permission; Windows desktop reminders can be configured separately for local deployment. AI assistance and optional workspace synchronization are available through their respective settings.

See [implementation ledger](docs/IMPLEMENTATION_LEDGER.md) for scope and verification details.

## Ideas, desktop reminders, and synchronization

- Open **灵感** to record an idea, or choose **记录灵感** from a project's or task's detail page. An idea can stand on its own or link to a project, monthly goal, weekly plan, daily task, or a specific task phase.

### Task phases and detailed associations

Open a project, monthly goal, weekly plan, or daily task and choose **＋ 添加环节** under **项目子分类** or **任务环节**. Phases appear in a collapsible directory tree; choose **＋ 下级环节** on any phase to create further levels, or edit its parent to move it within the same task. For example, **数据标注 → 数据标注调研 → 标注软件比较 → 评估结论**. Every level can be edited or marked complete independently. The phase completion percentages contribute to the owning task's progress while the task's overall completion state remains independently editable.

When recording an idea or an inbox note, choose a project or task from **选择项目或任务**, then browse its directory using **任务目录**. Select the task itself or any phase, and use **在当前选中位置新建下级环节 → 新建并选中** to add a child at that location. New phases are shown immediately in the directory while editing and are saved together with the idea or inbox record. Cancelling the editor leaves the original tasks unchanged. Categories of ideas remain independent of associations.

Deleting a phase deletes its nested descendants and reattaches affected idea, inbox and converted-task records to the closest surviving ancestor or original task. Deleting and restoring an entire task reattaches phase-specific references if the relevant phases are present. Old flat step lists remain compatible. JSON backups and synchronization preserve the hierarchy, identifiers and completion states.
- On Windows, open the locally running app at `http://localhost:3000` and enable **设置与数据 → Windows 桌面提醒**. FocusOS registers upcoming task reminders and calendar events with Windows Task Scheduler. At the scheduled time, Windows starts a short-lived process that shows the notification. Windows needs a signed-in user session and permission to display notifications. A sleeping computer is left asleep. Windows can deliver pending reminders after the computer becomes available or the user signs in again, within the 14-day reminder window.
- To sync between devices, run the Node server on a device you control with `FOCUSOS_SYNC_TOKEN` set to a long, random shared secret. Set `FOCUSOS_SYNC_DIR` to a persistent local directory if you want to choose the location of the 30 most recent versions. Serve the app over HTTPS when connecting from another machine. In **设置与数据 → 多设备同步**, enter the server address and the shared secret once for each browser. The app checks for updates when opened, brought to the foreground, or changed. Use **历史版本** to publish an earlier version as the newest version across devices. Local folder paths, Obsidian associations and permissions, and AI credentials stay on each device.
