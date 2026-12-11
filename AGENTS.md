# AGENTS.md — Busline 开发与重构规范

本文件定义了 `busline.cc` 项目的架构边界、代码规范、性能红线与提交流程。所有人工与 AI 协作者（含 Codex）在修改代码前必须遵守。

## 1. 生产架构与不可破坏契约

- **前端部署**：由 GitHub Actions 通过 `npm ci && npm run build:vite` 构建多入口静态产物（`index.html`、`game/index.html` 及 `/admin`），原子发布至东京节点 `/var/www/busline-frontend/current`。
- **数据与上传服务**：东京节点（**2 核 4GB RAM**）通过 `busline-data.service` 与 Nginx 提供 `/city-data/v1/`（只读静态快照与瓦片）及 `/city-upload/`（上传与发布）。
- **网关与鉴权**：`scripts/tokyo-account-gateway.ts` 在东京 8472 端口提供账号和猜线服务，账号与排位依托 Supabase。`scripts/tokyo-upload-server.ts` 在 8471 端口处理线路审稿、上传与发布。两者使用 Express 和 `src/server/accountGateway/` 中的共享逻辑。
- **本地开发**：使用 Node 22 和 `npm ci`，以 `npm run dev` 启动 Vite。Vite 只运行前端及 `/__debug/geometry/` 实验入口。需要验证真实投稿、审核、认证或上传时，使用指向本地东京服务的同源开发环境或独立测试环境。禁止将生产写接口接入默认开发服务器。
- **契约红线**：
  - 不得私自破坏 `/city-data/v1/publication.json`、`/city-data/v1/provinces/index.json`、BVPK 分片路径及符号链接兼容策略。
  - 前端构建产物 `dist/` 中严禁包含 `city-data` 目录。
  - 严禁在 `vite.config.ts` 中通过 `define` 向客户端暴露任何服务端密钥（如 `GEMINI_API_KEY`、数据库凭证、上传密钥）。

## 2. 成本、性能与合规红线

- **高德 LBS 额度保护**：
  - 严禁在地图拖动、缩放、常规浏览时自动触发高德逆地理编码或周边搜索 API。
  - 地图当前城市识别必须在浏览器端基于本地行政区边界数据完成。
- **2C4G 内存与 CPU 保护**：
  - 东京数据发布与上传脚本必须注意峰值内存控制（目标显著低于 2.5 GiB 上限），避免一次性把整城所有分片常驻内存。
  - 修改单条或少量线路时，优先复用既有快照与历史贡献记录，避免无必要地触发大范围瓦片全量重建。
- **版权与隐私红线**：
  - 新增/修改/导入/站名更正提交必须保留《贡献者协议》勾选与版本记录。
  - 无法核实来源的线路不得默认署名「高德数据」，应区分来源与编辑者记录；证明图片仅限提交者及有权限的审核/管理人员访问。
  - 不得引入明文 HTTP 的第三方 IP 定位或追踪请求。

## 3. 目录组织与代码规模上限

- **按业务领域组织代码**（`src/features/<domain>/`），避免把新功能继续堆进 `src/App.tsx`：
  - `src/pages/`：顶层页面入口（地图页、猜线游戏页、管理审核页），仅做组合与路由分发。
  - `src/features/map/`：地图实例、图层、本地判城、卡片与侧边栏交互。
  - `src/features/editor/`：绘制工作区、长按移站/吸附合并、撤销重做、分日期运营表单。
  - `src/features/review/`：审核工作台、驳回重修、站点批量更名。
  - `src/features/notifications/`：通知中心与模板管理。
  - `src/features/game/`：巴士猜线大厅、答题与排位。
  - `src/utils/`：无 UI 依赖的纯函数、编码解码、路径规划与客户端封装。
  - `src/types/`：跨模块共享的 TypeScript 类型定义。
- **文件与组件规模硬限制**：
  - 新增文件原则上不超过 **400 行**；复杂交互组件不得超过 **600 行**。
  - 禁止在 `src/App.tsx` 中新增 `useState`、`useEffect` 或内联业务逻辑；对现有逻辑的修改应优先抽离到对应 `features/` 目录。
  - 单个组件内 `useState` 超过 8 个或 `useEffect` 超过 4 个时，必须拆分为自定义 Hook 或独立子组件。
  - 禁止在组件函数体内部定义 `type` / `interface` 或与渲染无关的纯工具函数。

## 4. TypeScript 与工程卫生规范

- **类型安全**：新增与重构代码禁止新增 `any`（第三方无类型库如 AMap 实例须封装在集中类型声明或适配器中，使用 `unknown` + 类型守卫替代 `any`）。
- **单一数据源（DRY）**：东京两套服务共用的网关逻辑放在 `src/server/accountGateway/`。服务入口负责 HTTP 适配，避免复制公共处理逻辑。
- **包管理与 Git 卫生**：
  - 统一使用 `npm` 与 `package-lock.json`（与 CI `npm ci` 保持一致），不得提交 `bun.lock` 或其他锁文件。
  - 严禁提交 `.vite/`、`dist/`、临时调试脚本（`test*.js`）、本地 `.env*` 或数据缓存目录。
  - Supabase 数据库定义和升级脚本保存在 `docs/`，线路编辑及搜索继续使用各自的 SQLite 文件。

## 5. 测试与提交门禁

每次改动合并或发布前，必须执行并确保通过：

1. **类型检查**：`npm run lint`，覆盖前端、东京网关与发布脚本。
2. **自动化测试**：`npm run test:city-data` 与 `npm run test:account-gateway`；修复 Bug 或新增核心业务规则（如编辑器站序、移站裁切、分日期运营、审核流转）必须附带对应单测。
3. **生产构建验证**：`npm run build:vite`，确认主入口与 `/game/` 入口均正常打包且 CSS 产物完整。
4. **小步提交**：重构与新功能尽量拆分为不同 Commit/PR，提交信息清晰说明改动范围与验证方式；涉及删除旧脚本或修改部署/数据库结构前，必须先获得仓库维护者确认。

## 6. 分阶段重构

- 每阶段完成后汇报改动、验证结果和最小人工冒烟清单，等待维护者确认再进入下一阶段。每阶段执行类型检查、两个 npm 测试脚本和 `node --import tsx --test tests/*.test.ts`，核对 `/`、`/game/`、`/edit/`、`/admin` 及 CSS 构建产物。
- 保留返回与关闭清高亮的语义、现有站序规则、审核流转及增量贡献记录。禁止未经确认修改生产 Nginx 或 systemd 契约。
- 清理其它疑似废弃的文件前核对仓库引用、GitHub Actions 和外部部署，并由维护者确认。
