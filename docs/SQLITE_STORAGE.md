# FocusOS SQLite 服务端存储

## 一、整体结构

Windows 电脑、群晖 NAS 或其他受控服务器运行 FocusOS Node.js 程序。Node.js 将项目、规划、每日任务、看板、灵感、收集箱、统计复盘，以及跨设备共享的分类和布局设置保存至 SQLite。每个浏览器仍会维护一份本地数据，用于快速展示和编辑；修改完成后会同步到服务端，并进行历史版本记录。

SQLite 数据库采用事务更新。每次保存时检查服务端版本号，发现其他设备已更新数据会返回冲突提示，由客户端进行合并或让用户选择需要保留的内容。SQLite 保留最近 30 个历史版本，可在“设置与数据 → 多设备同步 → 历史版本”中恢复。

本地 Obsidian 目录授权、浏览器选取的项目文件夹权限、笔记索引等信息依然按设备保存；这些内容涉及本机文件系统，不会被同步至其他浏览器。AI API 密钥和 Windows 桌面提醒的配置也由对应设备单独管理。

## 二、Windows 本机部署

**环境**：Windows 10/11、Node.js 22 或更新版本、Edge 或 Chrome。

1. 下载本分支：`snapshot/focusos-2026-11-local-first`，解压至固定目录。
2. 如果浏览器中已有重要数据，先在旧版 FocusOS“设置与数据”页面导出 JSON 备份。
3. 双击 `Start-FocusOS.cmd`，或在项目根目录运行 `npm run dev`。
4. 打开 `http://localhost:3000/`。浏览器将自动连接本机 SQLite 数据库。首次同步会把当前浏览器已有的任务与项目保存到 SQLite；空白浏览器则从服务端读取现有记录。
5. 可以在“设置与数据 → SQLite 服务端存储”确认同步时间和查看历史版本。打开 Edge、Chrome 等浏览器时，均使用 `http://localhost:3000/` 访问同一个服务。
6. 修改任务以后，确认同步完成，再清理浏览器的网站存储。

默认数据库文件：

```text
%LOCALAPPDATA%\FocusOS\data\focusos.sqlite
```

可以在启动前设置环境变量 `FOCUSOS_SQLITE_PATH` 更改数据库位置。请将数据库文件保存在 `src` 目录之外。服务端还会自动检查原先的 JSON 同步版本文件夹；首次创建空 SQLite 数据库时会导入可用的历史版本。

## 三、群晖 Docker 部署

在群晖中准备 Docker / Container Manager，并将本分支文件保存在能够执行 Docker Compose 的目录中。

1. 在项目根目录创建 `.env`，配置强随机同步口令：

```dotenv
FOCUSOS_SYNC_TOKEN=replace-with-a-long-random-secret
```

2. 启动容器：

```bash
docker compose up -d --build
```

3. 将 FocusOS 交给现有 HTTPS 反向代理提供访问服务。通过 HTTPS 打开 FocusOS，进入“设置与数据 → 多设备同步”，填写服务器 HTTPS 地址和相同的同步口令。
4. 在其他浏览器中重复连接操作。系统将读取共享数据库里的任务、项目及工作台设置。

Compose 使用命名持久化存储卷 `focusos_storage`，数据库存放在容器的 `/data/focusos.sqlite`。重建容器不会删除该数据卷。禁止使用 `docker compose down -v` 删除持久化存储卷。

远程访问时，`FOCUSOS_SYNC_TOKEN` 是必需的。建议只在局域网或 WireGuard / EasyTier 等可信网络内暴露 3000 端口，或者通过 HTTPS 反向代理发布。请勿将未加密的同步口令放入代码仓库，也不要把远程 HTTP 服务直接暴露至公网。

## 四、数据库备份与恢复

SQLite 会保留 30 个同步历史版本，但还应另外保留数据库备份文件。可以在 FocusOS 项目目录中运行：

```bash
npm run backup
```

默认备份位置：Windows 为 `%LOCALAPPDATA%\FocusOS\backups`，Linux 为 `~/.local/share/focusos/backups`。指定目标路径可以运行：

```bash
npm run backup -- "D:\Backups\focusos-backup.sqlite"
```

这一命令使用 SQLite 的在线备份功能，可以在服务端运行期间创建一致的备份副本。Windows 的 `Update-FocusOS.cmd` 也会在更新文件前创建一次数据库备份。

**从数据库文件恢复**：

1. 停止 FocusOS Node.js 服务或 Docker 容器。
2. 将当前数据库文件及其 `-wal`、`-shm` 文件作为一组移至安全的存档目录。
3. 将备份的 SQLite 文件复制到配置的数据库路径，并命名为 `focusos.sqlite`（如果指定了其他路径，使用指定名称）。
4. 重新启动 FocusOS，确认“SQLite 服务端存储”页面已连接并检查任务与项目。

上述恢复操作会将共享数据还原至备份时的状态。建议在多设备都停止编辑时执行。

## 五、浏览器数据与迁移规则

- 旧浏览器保留原有 LocalStorage 数据，第一次连接空数据库时会主动上传这些记录。
- 新浏览器打开同一台本机 FocusOS 服务时，可以自动取得 SQLite 中的记录。
- 在已配置同步口令的 NAS 环境下，新浏览器需要手动连接同步服务器一次。
- 修改任务时，浏览器先记录变更，再由同步程序提交到服务端；浏览器离线期间的修改会留在本地，待网络恢复后再同步。
- 重新安装或清除浏览器数据以后，已成功提交到 SQLite 的记录能够恢复。**尚未同步的修改仍可能丢失**。
- 浏览器本地的目录授权和 Obsidian 索引不会跟随数据库恢复，需在对应设备上重新授权。
- 若两个浏览器同时修改相同记录或设置，系统会提示冲突，请检查后选择所需版本。

## 六、Vercel 部署说明

Vercel 的静态预览页面没有持久化的 Node.js SQLite 服务，因此预览页面依然会使用浏览器存储。可以通过“设置与数据 → 多设备同步”手动连接已部署并通过 HTTPS 提供访问的 FocusOS 服务器，使预览页面也访问同一份任务数据。

生产环境的 SQLite 文件必须位于持久化的 Windows、Linux 或 NAS 磁盘上，不能依赖临时构建目录。
