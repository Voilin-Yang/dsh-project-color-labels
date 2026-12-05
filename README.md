# dsh-project-color-labels

给 [DeepSeek Harness](https://github.com/deepseek-ai) 侧边栏的**工作区项目**打颜色标签：项目展开后，项目行与它下面的**所有对话行**共用同一种底色 —— 一眼分清"这几段对话是同一个项目的"。

零依赖、零构建、无网络请求、不写会话数据。颜色只存在你自己的浏览器里。

```text
▍ 玫红  deepseek-harness            ← 项目行：左侧 2px 实色竖条 + 淡底色
   ▍ 会话 · 重构侧边栏分组逻辑        ← 该项目的对话行：同一底色
   ▍ 会话 · 修复 toast 不消失
▍ 天蓝  dsh-video-skin
   ▍ 会话 · 开机动画时长
```

## 效果

> 下面三张是按插件实际渲染方式生成的**示意图**（不是应用截图）：行高 32px、行距 2px、配色取自 DSH 设计令牌，底色与左侧竖条都是插件真实写入的样式。重新生成：`node scripts/render-mockups.mjs`。

| 浅色主题 | 深色主题 |
| --- | --- |
| ![浅色主题：四个项目各自的颜色标签](docs/assets/sidebar-light.png) | ![深色主题：四个项目各自的颜色标签](docs/assets/sidebar-dark.png) |

右键项目 →「颜色标签」，每项左侧是对应色圆点，打勾的是当前颜色，末尾可清除：

![右键菜单中的「颜色标签」子菜单](docs/assets/context-menu.png)

自定义颜色 —— 调色盘 + 十六进制 + 命名保存，弹层里的两行预览就是最终效果：

![自定义颜色弹层：调色盘、十六进制输入、命名与实时预览](docs/assets/color-dialog.png)

## 功能

- **右键上色**：侧边栏右键项目（或它下面的任一对话）→「颜色标签」→ 选色，菜单项左侧带对应实色圆点。
- **整组上色**：项目行与其下所有对话行（含"展开 N 个会话"按钮）共用同一底色，项目行另加 2px 实色左条。
- **8 色可选**：玫红 / 橘橙 / 琥珀 / 草绿 / 青碧 / 天蓝 / 紫罗兰 / 石墨。深浅主题各取一套实色与底色透明度，切主题即时重算。
- **自定义颜色**：菜单里「自定义颜色…」打开取色弹层 —— 系统调色盘 + 十六进制输入 + 实时预览（左边竖条与底色就是最终效果），可以起名字存成常用色，之后直接从菜单里点。同色值只留一条，改名不新增。
- **不干扰宿主状态**：底色走 `background-image` 的纯色渐变，叠在原有底色之上 —— 当前项目/当前对话的选中高亮、hover 高亮照常透出来。
- **设置页总览**：设置 → 「项目颜色标签」，逐个改色 / 清除 / 全部清除。
- **跨标签页同步**：同一浏览器多个 DSH 页面之间用 `storage` 事件同步。
- **侧边栏重渲染自动补色**：展开/折叠、切换项目、新建对话导致 DOM 重挂后，60ms 节流内重刷。

## 安装

前置：DSH 桌面版或 Web 版（侧边栏由内置 `dsh-client-ui-workspace` 渲染的版本）。插件本身零依赖，Node 只在跑测试/安装脚本时用到（≥ 22）。

### 方式一：脚本（推荐）

```bash
git clone <本仓库> dsh-project-color-labels
cd dsh-project-color-labels

node scripts/install.mjs                  # 先看要改什么（dry run，不写盘）
node scripts/install.mjs --apply          # 真装，自动备份 profile 的 package.json
```

默认目标 profile 是 `$DSH_PROFILE_DIR`，没有就用 `~/.dsh/profiles/desktop`；换一个用 `--profile <dir>`。

### 方式二：手工

1. 把整个目录放到任意位置，例如 `~/dsh-project-color-labels`；
2. 软链到 profile：

   ```bash
   PROFILE=~/.dsh/profiles/desktop          # 换成你的 profile
   ln -sfn ~/dsh-project-color-labels "$PROFILE/node_modules/dsh-project-color-labels"
   ```

3. 编辑 `$PROFILE/package.json`，两处：

   ```jsonc
   {
     "dependencies": {
       "dsh-project-color-labels": "link:/Users/you/dsh-project-color-labels"
     },
     "dsh": {
       "profile": {
         "bundles": [
           // …其它 bundle…
           "dsh-project-color-labels"     // ← 加在最后
         ]
       }
     }
   }
   ```

### 装完必须重启 DSH

客户端 bundle 在宿主启动时按内容哈希收集并缓存，**刷新页面不够，要退出应用再打开**。

### 验证装好了

侧边栏右键任一项目，菜单里应出现「颜色标签 →」，子菜单 8 个颜色各自带色点。选中后项目行立刻变色，展开项目后对话行同色。

装不上/没反应的话看 [排障](#排障)。

## 使用

| 想做的事 | 怎么做 |
| --- | --- |
| 给项目上色 | 右键项目行 →「颜色标签」→ 点颜色 |
| 给项目下某个对话上色 | 右键那条对话 →「颜色标签」→ 点颜色（作用于它所属的项目） |
| 换色 | 再点另一个颜色 |
| 去色 | 「颜色标签 → 清除颜色」（当前无色时该项置灰） |
| 自定义颜色 | 「颜色标签 → 自定义颜色…」→ 调色盘选色 / 填 `#RRGGBB` → 起名 → 「保存并应用」 |
| 复用已保存的颜色 | 直接点菜单里的自定义色（在预设色下方，用 `✓ ` 标出当前色） |
| 管理自定义色 | 设置 → 「项目颜色标签」→「自定义颜色」区：删除；或「新建自定义颜色…」 |

当前颜色用「✓ 」前缀标出（宿主菜单项没有 checked 字段）。

## 调色板

| id | 名称 | 浅色主题实色 | 深色主题实色 | 底色透明度 |
| --- | --- | --- | --- | --- |
| `rose` | 玫红 | `#e11d48` | `#fb7185` | 16% / 26% |
| `orange` | 橘橙 | `#ea580c` | `#fb923c` | 16% / 26% |
| `amber` | 琥珀 | `#d97706` | `#fbbf24` | 16% / 26% |
| `lime` | 草绿 | `#65a30d` | `#a3e635` | 16% / 26% |
| `teal` | 青碧 | `#0d9488` | `#2dd4bf` | 16% / 26% |
| `sky` | 天蓝 | `#0284c7` | `#38bdf8` | 16% / 26% |
| `violet` | 紫罗兰 | `#7c3aed` | `#a78bfa` | 16% / 26% |
| `slate` | 石墨 | `#475569` | `#94a3b8` | 16% / 26% |

自定义色只有一个色值，两种主题通用（底色透明度同样是浅色 16% / 深色 26%）。id 形如 `custom:<base36>`，与预设色在菜单和设置页里统一处理。

## 数据与隐私

- 存在浏览器 `localStorage`，键 `dsh.project-color-labels.v1`：

  ```json
  {
    "assignments": { "<workspaceId>": { "color": "teal", "title": "deepseek-harness", "at": 1764894000000 } },
    "custom": [{ "id": "custom:mxaots9n1", "name": "品牌绿", "hex": "#0d9488" }]
  }
  ```

- `color` 可以是调色板 id，也可以是 `custom` 里某条自定义色的 id。

- 不写入工作区、会话或 profile 配置；删除这条 key 或点「全部清除」即可清空。
- 读取时逐项校验：颜色必须存在（预设或自定义）、自定义色的 id 必须匹配 `^custom:[a-z0-9]{1,24}$`、色值必须能解析成 `#rrggbb`、名称非空；脏数据与指向不存在颜色的标签直接丢弃，不会因为半截数据把界面搞崩。自定义色最多保留 40 条。
- 插件不发任何网络请求。

## 兼容性与已知限制

- 依赖的 DOM 契约只有三条：`[data-row-key="workspace:<id>"]`、`[data-row-key="session:<id>"]`、`[data-row-key^="overflow:"]` —— 宿主自己渲染右键菜单用的就是同一份数据。
- **不赌嵌套层级**：归属按文档顺序算（遇到 `workspace:` 行就更新"当前项目"，紧随其后的 `session:` / `overflow:` 行归它），侧边栏外面再包几层动画容器都不影响。
- 不依赖 `:has()` 之类较新的选择器语法，也不注入 `<style>`；上色直接写行内样式。
- 扁平列表模式（侧边栏切成不带分组的平铺列表）里没有项目行，自然没有分组可上色。
- 颜色是**浏览器级**的，不跨设备同步、不跟着 profile 走。
- 宿主若改掉 `data-row-key` 这套属性，插件会退化为"菜单能点、颜色不出现"，此时选色会提示「已保存…但侧边栏里没找到对应的行」—— 见排障。

## 排障

**右键菜单里没有「颜色标签」**

插件没加载。按顺序查：

1. `$DSH_PROFILE_DIR/package.json` 的 `dsh.profile.bundles` 里有没有 `dsh-project-color-labels`；
2. `$DSH_PROFILE_DIR/node_modules/dsh-project-color-labels` 是否存在、指向对不对（`ls -l`）；
3. `node scripts/install.mjs` 是否报"已经是目标状态"；
4. 有没有**彻底重启**应用（不是刷新页面）。

**有菜单、点了没颜色**

菜单项点了之后会弹提示：

- 「已标记「xxx」」= 上色成功；
- 「已保存「xxx」的颜色，但侧边栏里没找到对应的行」= 状态存进去了，但 DOM 里没找到 `data-row-key` 行 —— 说明宿主版本改了属性名或侧边栏结构。此时把 `docs/DETAIL.md` 的 DOM 契约对照一下当前版本源码，改 `client.js` 里的 `KEY_PREFIX` / 选择器即可。

**控制台手动排查**

```js
window.__DSH_PROJECT_COLOR_LABELS__.list()            // 当前所有标签
window.__DSH_PROJECT_COLOR_LABELS__.resync()          // 手动重刷一次上色
window.__DSH_PROJECT_COLOR_LABELS__.set('ws_xxx', 'violet')
window.__DSH_PROJECT_COLOR_LABELS__.clear('ws_xxx')
window.__DSH_PROJECT_COLOR_LABELS__.clearAll()
window.__DSH_PROJECT_COLOR_LABELS__.palette           // 预设颜色 id
window.__DSH_PROJECT_COLOR_LABELS__.custom()          // 已保存的自定义色
window.__DSH_PROJECT_COLOR_LABELS__.upsertCustom({ hex: '#0f766e', name: '深青' })  // 存一条自定义色，返回 id
window.__DSH_PROJECT_COLOR_LABELS__.removeCustom(id)
window.__DSH_PROJECT_COLOR_LABELS__.openDialog('ws_xxx', 'demo')  // 打开取色弹层
window.__DSH_PROJECT_COLOR_LABELS__.normalizeHex('#abc')          // '#aabbcc'
```

## 卸载

```bash
node scripts/install.mjs --remove --apply     # 只摘 bundles 里那一行与软链，备份写在旁边
```

或手工：从 `dsh.profile.bundles` 删掉 `dsh-project-color-labels`，删掉依赖项与软链，重启 DSH。

## 开发

```bash
npm test     # node --test，跑 tests/client.test.mjs
npm run check   # 语法检查 + 测试
```

测试用假 DOM / 假 React / 假 localStorage 直接执行 `client.js`，覆盖：菜单树结构与勾选状态、菜单色点（keyed 槽必须按 `key` 注册）、localStorage 落盘与脏数据过滤、文档顺序归属（含三层包装、嵌套子项目互不串色）、行内样式取值、深浅主题重算、会话行 → 项目行的 DOM 反查、设置页渲染、跨标签页同步、自定义色（hex 归一化、按色值去重、删除时清引用、深色透明度）与取色弹层（注册进 `shell.overlay`、关闭时渲染 null）。

README 里的示意图由 `npm run mockups` 生成（`scripts/render-mockups.mjs`，按真实行高与设计令牌渲染 HTML 后用本机 Chrome 无头截图）—— 改示例项目或配色后重跑即可。

```
dsh-project-color-labels/
├── package.json          # dsh.bundle.patch + dsh.client（platform: web, immediately）
├── cordis.patch.yml      # 往组合树里插一行 dsh-project-color-labels
├── index.js              # 宿主半边：export name / inject=[] / 空 apply（不 import 任何 DSH 包）
├── client.js             # 插件主体：右键菜单 + 行内样式上色 + 设置页卡片
├── icon.svg
├── scripts/install.mjs   # 装 / 卸 profile（默认 dry run）
├── scripts/render-mockups.mjs  # 生成 README 示意图
├── docs/DETAIL.md        # 实现说明与全部取舍
├── docs/assets/*.png     # 示意图（不进 npm 包）
└── tests/client.test.mjs # node --test，不需要浏览器
```

实现细节、为什么写行内样式、keyed 槽为什么按 `key` 匹配等，见 [docs/DETAIL.md](docs/DETAIL.md)。

## 许可

[MIT](LICENSE)

---

English quick start: see [README.en.md](README.en.md).
