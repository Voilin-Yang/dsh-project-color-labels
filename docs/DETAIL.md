# 项目颜色标签 · 实现说明

给侧边栏的**工作区项目**打一个颜色标签：项目展开后，项目行与它下面的**所有对话行**用同一种底色标出来。
零依赖、零构建：宿主半边是空的 `apply`，浏览器半边是一段手写 `client.js`，颜色直接写成行内样式。

```
dsh-project-color-labels/
├── package.json          # dsh.bundle.patch + dsh.client（platform: web, immediately）
├── cordis.patch.yml      # 往组合树里插一行 dsh-project-color-labels
├── index.js              # 宿主半边：export name / inject=[] / 空 apply
├── client.js             # 插件主体：右键菜单 + 行内样式上色 + 设置页卡片
├── icon.svg
├── scripts/install.mjs   # 装 / 卸一个 profile（默认 dry run，写前备份）
├── docs/DETAIL.md        # 本文件
└── tests/client.test.mjs # node --test，不需要浏览器
```

## 1. 为什么写行内样式，而不是注入样式表

侧边栏的分组由内置 `@deepseek-ai/dsh-client-ui-workspace` 渲染，它的 DOM 契约是：

```html
<div class="...groupSection" style="--dsh-workspace-indent:0px">   <!-- 一个工作区分组 -->
  <div data-row-key="workspace:<workspaceId>" role="treeitem">项目行（可右键）</div>
  <div data-row-key="session:<sessionId>"     role="treeitem">该项目的对话行</div>
  <div data-row-key="session:<sessionId>"     role="treeitem">…</div>
  <button data-row-key="overflow:<workspaceId>">展开 N 个会话</button>
</div>
```

关键事实：

- 分组 key **就是** `workspaceId`（`buildGroup(workspace.workspaceId, workspace.workspaceId, …)`），所以
  `data-row-key="workspace:<workspaceId>"` 里的 id 与 `ctx.contextMenus` 拿到的 `target.workspaceId` 一致；
- 项目行**没有**对外插槽（只有对话行有 `sidebar.session.row.leading/trailing/hover`），
  第三方插件拿不到那一行的 React 树 —— 只能走 DOM；
- 但**行的嵌套深度不是契约**：分组外面还有 `AnimatedRows` / `HoverCard` 之类的包装层，
  行到底落在第几层随宿主版本变化。

前两版实现踩过这个坑：先写 `div:has(> [data-row-key="workspace:<id>"]) > [data-row-key^="session:"]`，
再改成"向上找容器 + 往下打标记"，两次都赌了层级，结果在真实界面里**一条都没命中**（菜单能点、颜色不出现）。
现在不再赌层级，改成两步：

1. **归属看文档顺序，不看嵌套**。按顺序扫一遍 `[data-row-key]`，遇到 `workspace:<id>` 就把"当前项目"
   记成这个 id，紧接着出现的 `session:<id>` / `overflow:<id>` 都归它。展开/折叠、嵌套子项目、
   外面包几层，全都不影响。
2. **上色写行内样式，不注入样式表**。`row.style.backgroundImage = linear-gradient(tint, tint)`，
   项目行再加 `box-shadow: inset 2px 0 0 solid`。这只需"按 data-row-key 找到那一行"这一件事成立，
   而这正是宿主自己渲染右键菜单用的同一份数据；也不必担心 `<style>` 与行是否同文档、优先级够不够。

两个刻意的取舍：

- 底色走 `background-image` 的纯色渐变，**不用** `background-color`：选中态、hover 态原本写的是
  `background-color`，渐变只是叠在它上面，于是"当前项目/当前对话"的高亮仍然透得出来，
  不用去猜内部类名，也不用 `!important` 把状态覆盖掉。
- 给对话行算 workspaceId 只能靠 DOM：会话 → 工作区的映射在插件侧没有公开数据源
  （`workspaces` / `uiWorkspace` 服务都不提供会话所属工作区）。文档顺序是唯一与结构无关的答案。

每次侧边栏重渲染（展开/折叠、新建对话）都会重挂 DOM，行内样式随之丢失，所以 apply 里挂了一个
`MutationObserver` + 60ms 节流，结构一变就重刷一遍（先清标记再重刷，幂等）。

## 2. 右键菜单

用 `@deepseek-ai/dsh-client-ui-context-menu` 的数据级贡献（不需要 React）：

```js
ctx.contextMenus.register({
  id: 'project-color-labels.workspace',
  target: 'workspace',            // 项目行 getTriggerProps({kind:'workspace', value:{workspaceId, path}})
  order: 20,
  resolve: (target) => [ { id: 'root', label: '颜色标签', children: [ …8 色…, 清除颜色 ] } ],
})
```

`MenuAction.children` 就是子菜单，所以点一下项目 → 一层子菜单直接选色，不弹对话框。
当前颜色用 `✓ ` 前缀表示（`MenuAction` 没有 checked 字段）。

第二条贡献挂在 `target: 'session'` 上：右键任一对话也能给它所属的项目上色。
`ContextMenuTargetMap` 里 session 只给 `sessionId`，因此这里用
`workspaceIdOfSession(sessionId)` 沿 DOM 往上找（要求祖先恰好含**一个**项目行，
避免误抓到整个列表），找不到就返回空数组 —— 菜单项自然不出现。

### 2b. 菜单色点为什么必须用 `key` 注册

`ctx.contextMenus` 渲染菜单项图标走的是 keyed 槽：

```js
icon: renderSlot('contextMenu.icon', { icon: action.icon }, { entryKey: action.icon.key })
```

而宿主选条目时比对的是 **`entry.options.key`**：

```js
if (spec.kind === `keyed`) {
  const entry = host.entriesOfSlot(slotKey).find(e => e.options.key === opts?.entryKey)
}
```

所以贡献必须写成 `ctx.slots.register({ name: 'contextMenu.icon', key: 'pcl.color.teal' }, Dot)`
—— 写成 `id` 的话 `options.key` 是 `undefined`，永远匹配不上，槽退化成空 Fragment，
表现为"菜单有颜色项，但左侧不出色点"。list 槽（如 `settings.section`）才按 `id` / `order`。

色点整块包在 `try/catch` 里：装饰性失败绝不能连累菜单本身。

## 3. 状态与持久化

- `localStorage['dsh.project-color-labels.v1'] = { assignments: { [workspaceId]: { color, title, at } }, custom: [{ id, name, hex }] }`
- `assignment.color` 既可以是预设 id，也可以是 `custom` 里某条的 id（`custom:<base36>`）；
- 读取时逐个校验（颜色必须存在、自定义色的 id 合 `^custom:[a-z0-9]{1,24}$`、hex 能归一成 `#rrggbb`、
  名称非空、值必须是对象），脏数据与指向不存在颜色的 assignment 直接丢，自定义色最多 40 条；
- 跨标签页用 `storage` 事件同步（只换内存、不回写，避免两个标签页互相打架）；
- 主题切换（`body[data-ds-dark-theme]` 由内置 boot-theme 用 `toggleAttribute` 维护）会触发
  重算实色与透明度：浅色主题用偏深的实色 + 16% 底，深色主题用偏亮的实色 + 26% 底。

## 3b. 自定义颜色与取色弹层

- 预设色是 `{ id, name(i18n), light, dark }`，自定义色是 `{ id, name(用户起的), hex }`；
  `solidOf(entry)` 统一成"取 entry.hex，没有就按主题取 light/dark"，所以 `makeDot`、行内样式、
  设置页圆点三处都不用分辨颜色类型；
- `upsertCustom({ id, hex, name })` **按 hex 去重**：同一色值换个名字会改写原条目而不是新增，
  否则用户很快会攒出一串同色不同名的条目；
- `removeCustom(id)` 会同时清掉引用它的 `assignment`，避免留下"标签指向已删除颜色"的悬空引用
  —— 校验层也会兜底丢弃这类数据，但用户主动删除时应当立刻反映到界面上；
- 取色弹层注册在 `shell.overlay`（`list` 槽，`id: project-color-labels.dialog`），关闭时组件
  直接 `return null`。弹层里用 `<input type="color">` 调起系统调色盘（不自己画色轮，省掉一整块
  canvas 代码与可访问性负担），旁边配一个 hex 输入框给精确取值；预览行用的是**和真实行完全相同的
  两条样式**（`linear-gradient(tint, tint)` + 项目行的 `inset 2px 0 0 solid`），所见即所得；
- 菜单里的自定义色点由 apply 的第 ⑥ 段增量注册：按 `id+hex` 算签名，签名变化才 dispose 旧条目再注册，
  避免每次状态变更都把 9 个色点全部重注册一遍。

## 4. 设置页

`ctx.slots.inject('settings.section', …)` 注册一张卡片（`order: 26`），列出所有已上色项目：
每行一个色点 + 名称 + 全部颜色钮（预设 + 自定义，自动换行） + 清除，底部"全部清除"；
下面再挂一块「自定义颜色」：逐条列出圆点 / 名称 / hex / 删除，底部「新建自定义颜色…」。
没有数据时只显示一句引导文案。

## 5. 调试入口

```js
window.__DSH_PROJECT_COLOR_LABELS__.set('ws_xxx', 'violet')   // 直接上色
window.__DSH_PROJECT_COLOR_LABELS__.list()                    // 当前所有标签
window.__DSH_PROJECT_COLOR_LABELS__.resync()                  // 手动重刷一次上色
```

## 6. 安装与分发

别人拿到这个目录后只有三步（`node scripts/install.mjs --apply` 会代劳）：

1. `$DSH_PROFILE_DIR/node_modules/dsh-project-color-labels` 软链到本目录；
2. profile 的 `package.json`：`dependencies` 加 `link:<本目录>`，`dsh.profile.bundles` 加一行包名；
3. **彻底重启** DSH（客户端 bundle 在启动时按内容哈希收集并缓存，刷新页面不算）。

`cordis.patch.yml` 由 loader 从 `dsh.bundle.patch` 读取，不需要手改；它的 `name` 必须与包名一致，
否则 loader 只 warn 一句就跳过 —— 表现是"装上了、不报错、也不生效"。

## 7. 已知边界

- **扁平列表模式**（侧边栏切成不带分组的平铺会话列表）里没有项目行，也就没有分组容器，
  此时不显示任何颜色 —— 项目行本身仍按 `data-row-key` 上色。
- 颜色是**浏览器级**的（localStorage），不写进会话/工作区数据，因此不跨设备同步；
  这也意味着它永远不会污染 `cordis.patch.yml` 或会话记录。
- 子工作区（嵌套工作区）各自有自己的项目行，按文档顺序归属时后出现的项目行会接管它下面的行，颜色互不串色。
- 被上色的行带 `data-pcl-row="<colorId>"` 标记，便于排查；插件卸载/清理时会一并移除（连同内联的
  `background-image` / `box-shadow`，若 style 属性因此变空连属性本身一起删）。
- 宿主若改掉 `data-row-key` 这套属性，插件不会崩，只是菜单能点、颜色不出现；此时选色会提示
  「已保存…但侧边栏里没找到对应的行」。
