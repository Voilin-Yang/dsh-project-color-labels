/**
 * dsh-project-color-labels —— 客户端那一半（插件主体）。
 *
 * 干三件事：
 *   ① 在侧边栏项目行（以及它下面任一对话行）的右键菜单里加一个「颜色标签」子菜单，
 *      每个颜色项左侧带一个对应实色的圆点，当前颜色用「✓ 」标出；
 *   ② 把选好的颜色写进 localStorage，再按颜色直接给行元素写**行内样式** ——
 *      项目行与其下所有对话行共用同一底色，项目行左侧再压一条 2px 实色竖条；
 *   ③ 在设置页加一张「项目颜色标签」卡片，用来总览 / 改色 / 清除。
 *
 * 为什么不挂 React 组件，而直接改 DOM：
 *   侧边栏的分组行（`data-row-key="workspace:<workspaceId>"`）由内置
 *   @deepseek-ai/dsh-client-ui-workspace 直接渲染，它没有给"项目行"留插槽
 *   （只有对话行有 row.leading / row.trailing / row.hover），浏览器端插件拿不到那一行的 React 树。
 *   但它的 DOM 契约很稳定 —— 宿主自己渲染右键菜单也依赖同一份 data-row-key：
 *
 *     div[data-row-key="workspace:<id>"]   项目行
 *     div[data-row-key="session:<id>"]     该项目下的对话行
 *     button[data-row-key="overflow:<id>"] "展开 N 个会话"
 *
 * 两处刻意的取舍（细节见 docs/DETAIL.md）：
 *   - **归属看文档顺序，不看嵌套层级**：按顺序扫 [data-row-key]，遇到 workspace:<id> 就把
 *     "当前项目"记成它，紧随其后的 session:/overflow: 行都归它。外面包几层动画容器都不影响。
 *   - **底色用 background-image 的纯色渐变，不用 background-color**：选中态/hover 态原本写的
 *     是 background-color，渐变叠在上面，所以"当前项目/当前对话"的高亮仍然透得出来。
 *
 * 格式：`__ModuleLoader__` 手写 CJS（与 DSH 内置客户端插件产物一致），不需要任何构建步骤。
 */

window.__ModuleLoader__.load({
  id: 'dsh-project-color-labels',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const react = require('react')
    const h = react.createElement

    /** 浏览器级持久化：每个浏览器各自一份，跨标签页同步。 */
    const STORAGE_KEY = 'dsh.project-color-labels.v1'

    /**
     * 8 个备选色。每色两套实色：浅色主题偏深、深色主题偏亮，
     * 保证左侧竖条在两种底色上都够清楚。底色由实色 + 透明度算出来。
     */
    const PALETTE = [
      { id: 'rose', light: '#e11d48', dark: '#fb7185' },
      { id: 'orange', light: '#ea580c', dark: '#fb923c' },
      { id: 'amber', light: '#d97706', dark: '#fbbf24' },
      { id: 'lime', light: '#65a30d', dark: '#a3e635' },
      { id: 'teal', light: '#0d9488', dark: '#2dd4bf' },
      { id: 'sky', light: '#0284c7', dark: '#38bdf8' },
      { id: 'violet', light: '#7c3aed', dark: '#a78bfa' },
      { id: 'slate', light: '#475569', dark: '#94a3b8' },
    ]

    const PALETTE_BY_ID = new Map(PALETTE.map((entry) => [entry.id, entry]))

    /** 菜单项左侧色点的图标 key（注册进 contextMenu.icon 槽）。 */
    function iconKey(entry) {
      return `pcl.color.${entry.id}`
    }

    const CLEAR_ICON_KEY = 'pcl.color.none'

    /* ────────────────────────────── 状态 ────────────────────────────── */

    /** @type {{ assignments: Record<string, { color: string, title?: string, at?: number }> }} */
    let state = { assignments: {} }
    const listeners = new Set()

    function normalize(raw) {
      const assignments = {}
      if (!raw || typeof raw !== 'object' || typeof raw.assignments !== 'object' || raw.assignments === null) {
        return { assignments }
      }
      for (const [workspaceId, value] of Object.entries(raw.assignments)) {
        if (typeof workspaceId !== 'string' || workspaceId === '') continue
        if (!value || typeof value !== 'object') continue
        const color = typeof value.color === 'string' ? value.color : ''
        if (!PALETTE_BY_ID.has(color)) continue
        assignments[workspaceId] = {
          color,
          title: typeof value.title === 'string' ? value.title.slice(0, 200) : '',
          at: typeof value.at === 'number' ? value.at : undefined,
        }
      }
      return { assignments }
    }

    function readStorage() {
      try {
        const text = window.localStorage.getItem(STORAGE_KEY)
        if (!text) return { assignments: {} }
        return normalize(JSON.parse(text))
      } catch {
        return { assignments: {} }
      }
    }

    function emit() {
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch (error) {
          console.warn('[project-color-labels] listener failed', error)
        }
      }
    }

    /** 就地换状态并落盘（用户操作走这里）。 */
    function commit(next) {
      state = next
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch (error) {
        console.warn('[project-color-labels] 写入 localStorage 失败（本次仅内存生效）', error)
      }
      emit()
    }

    /** 外部来源（另一个标签页）换状态：只换内存，不再写盘，避免来回打架。 */
    function adopt(next) {
      state = next
      emit()
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }

    function setColor(workspaceId, colorId, title) {
      if (typeof workspaceId !== 'string' || workspaceId === '') return
      const assignments = { ...state.assignments }
      if (!colorId || !PALETTE_BY_ID.has(colorId)) {
        delete assignments[workspaceId]
      } else {
        const previous = assignments[workspaceId]
        assignments[workspaceId] = {
          color: colorId,
          title: (title && title.trim()) || previous?.title || '',
          at: Date.now(),
        }
      }
      commit({ assignments })
    }

    function clearAll() {
      commit({ assignments: {} })
    }

    state = readStorage()

    /* ────────────────────────────── 颜色 → CSS ────────────────────────────── */

    function isDark() {
      try {
        return document.body.hasAttribute('data-ds-dark-theme')
      } catch {
        return false
      }
    }

    function hexToRgb(hex) {
      const text = hex.replace('#', '')
      const full = text.length === 3 ? text.split('').map((c) => c + c).join('') : text
      const value = Number.parseInt(full, 16)
      return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 }
    }

    function solidOf(entry) {
      return isDark() ? entry.dark : entry.light
    }

    /** 底色透明度：浅色主题淡一点，深色主题重一点，两边观感接近。 */
    function tintOf(entry) {
      const { r, g, b } = hexToRgb(solidOf(entry))
      const alpha = isDark() ? 0.26 : 0.16
      return `rgba(${r}, ${g}, ${b}, ${alpha})`
    }

    /** 把 workspaceId 安全地塞进属性选择器的双引号里。 */
    function attrValue(id) {
      return String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
    }

    /*
     * 上色方式：不注入样式表，直接给行元素写行内样式。
     *
     * 为什么不写 `div:has(> [data-row-key="workspace:ID"]) > [data-row-key^="session:"]`：
     * 侧边栏的行可能被动画包装层（AnimatedRows / HoverCard）多层包裹，行到底落在第几层
     * 属于宿主实现细节，写死层级的 `>` 链一升级就整组失配；注入的 <style> 还要赌它和行
     * 在同一个文档里、且优先级够用。行内样式只依赖一件事：能按 data-row-key 找到那一行，
     * 而这正是宿主自己渲染右键菜单时用的同一份数据。
     *
     * 归属关系也不看 DOM 嵌套，看文档顺序：
     *   按顺序扫一遍 `[data-row-key]`，遇到 `workspace:<id>` 就把「当前项目」记为 id，
     *   紧跟其后的 `session:<id>` / `overflow:<id>` 都归这个项目。展开/折叠、嵌套子项目、
     *   外面包几层，都不影响这条规则。
     */
    const MARK_ROW = 'data-pcl-row'
    const KEY_PREFIX = 'workspace:'

    /** 按文档顺序给每一行算出它归属的项目 id。 */
    function rowsWithOwner() {
      const rows = []
      let owner = ''
      let elements
      try {
        elements = document.querySelectorAll('[data-row-key]')
      } catch {
        return rows
      }
      for (const element of elements) {
        const key = element.getAttribute('data-row-key') || ''
        if (key.startsWith(KEY_PREFIX)) {
          owner = key.slice(KEY_PREFIX.length)
          rows.push({ element, owner, project: true })
        } else if (key.startsWith('session:') || key.startsWith('overflow:')) {
          rows.push({ element, owner, project: false })
        }
      }
      return rows
    }

    function clearMarks() {
      let elements
      try {
        elements = document.querySelectorAll(`[${MARK_ROW}]`)
      } catch {
        return
      }
      for (const element of elements) {
        element.removeAttribute(MARK_ROW)
        element.style.removeProperty('background-image')
        element.style.removeProperty('box-shadow')
        if (!element.getAttribute('style')) element.removeAttribute('style')
      }
    }

    /** 按当前状态重新上色（幂等：先清后刷）。 */
    function applyMarks() {
      clearMarks()
      const targets = new Map()
      for (const [workspaceId, assignment] of Object.entries(state.assignments)) {
        const entry = PALETTE_BY_ID.get(assignment.color)
        if (entry) targets.set(workspaceId, entry)
      }
      if (targets.size === 0) return
      for (const row of rowsWithOwner()) {
        const entry = targets.get(row.owner)
        if (!entry) continue
        const tint = tintOf(entry)
        row.element.style.setProperty('background-image', `linear-gradient(${tint}, ${tint})`)
        if (row.project) row.element.style.setProperty('box-shadow', `inset 2px 0 0 ${solidOf(entry)}`)
        row.element.setAttribute(MARK_ROW, entry.id)
      }
    }

    function syncStyles() {
      try {
        applyMarks()
      } catch (error) {
        console.warn('[project-color-labels] 上色失败', error)
      }
    }

    function removeStyles() {
      clearMarks()
    }

    /** 主题切换（body[data-ds-dark-theme]）时要重算实色与透明度。 */
    function watchTheme(onChange) {
      let bodyObserver
      let rootObserver
      const attach = () => {
        const body = document.body
        if (!body) return false
        bodyObserver = new MutationObserver(onChange)
        bodyObserver.observe(body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] })
        return true
      }
      if (!attach() && typeof document !== 'undefined') {
        rootObserver = new MutationObserver(() => {
          if (attach()) rootObserver?.disconnect()
        })
        rootObserver.observe(document.documentElement, { childList: true })
      }
      return () => {
        bodyObserver?.disconnect()
        rootObserver?.disconnect()
      }
    }

    /* ─────────────────────── DOM → workspaceId 反查 ─────────────────────── */

    /**
     * 从某个对话行往上找它所属的分组，读出项目行的 workspaceId。
     * 用在「右键对话也能给它的项目上色」这条捷径上；找不到就安全地返回 undefined。
     */
    function workspaceIdOfSession(sessionId) {
      try {
        const row = document.querySelector(`[data-row-key="session:${attrValue(sessionId)}"]`)
        if (!row) return undefined
        let node = row.parentElement
        for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
          const rows = node.querySelectorAll(':scope > [data-row-key^="workspace:"]')
          if (rows.length !== 1) continue
          const key = rows[0].getAttribute('data-row-key') || ''
          if (!key.startsWith('workspace:')) continue
          const workspaceId = key.slice('workspace:'.length)
          if (workspaceId === '') return undefined
          const title = (rows[0].textContent || '').trim().slice(0, 200)
          return { workspaceId, title: title || undefined }
        }
      } catch {
        /* DOM 结构变了就当没有这条捷径 */
      }
      return undefined
    }

    /* ────────────────────────────── 菜单 ────────────────────────────── */

    /** 项目行上显示的名字，用作标签标题（存档与提示里都用它）。 */
    function workspaceTitle(workspaceId) {
      try {
        const row = document.querySelector(`[data-row-key="workspace:${attrValue(workspaceId)}"]`)
        return (row?.textContent || '').trim().slice(0, 200)
      } catch {
        return ''
      }
    }

    /** 项目行还没渲染出来时，退回目录名。 */
    function baseName(target) {
      if (typeof target !== 'string') return ''
      const parts = target.split(/[\\/]+/).filter(Boolean)
      return (parts.at(-1) || '').slice(0, 200)
    }

    function buildColorActions(t, target) {
      const { workspaceId, title } = target
      const current = state.assignments[workspaceId]?.color
      const actions = PALETTE.map((entry) => ({
        id: `color.${entry.id}`,
        label: `${current === entry.id ? '✓ ' : ''}${t(`color.${entry.id}`)}`,
        icon: { key: iconKey(entry) },
        run: () => {
          setColor(workspaceId, entry.id, title)
          ctxNotify(
            countPainted() > 0
              ? t('toast.set', { name: title || workspaceId })
              : t('toast.unpainted', { name: title || workspaceId }),
          )
        },
      }))
      actions.push({
        id: 'color.clear',
        label: t('menu.clear'),
        icon: { key: CLEAR_ICON_KEY },
        separatorBefore: true,
        disabled: current === undefined,
        run: () => {
          setColor(workspaceId, '', title)
          ctxNotify(t('toast.cleared', { name: title || workspaceId }))
        },
      })
      return [{ id: 'root', label: t('menu.section'), children: actions }]
    }

    let ctxNotify = () => {}

    /** 当前真正被上色的行数：把「保存了但没找到行」变成一句可见提示，而不是静默。 */
    function countPainted() {
      try {
        return document.querySelectorAll(`[${MARK_ROW}]`).length
      } catch {
        return 0
      }
    }

    /* ────────────────────────────── 菜单色点 ────────────────────────────── */

    /**
     * 菜单项左侧的小圆点。宿主渲染菜单图标走
     * `renderSlot('contextMenu.icon', { icon }, { entryKey: icon.key })`，而 keyed 槽是按
     * `entry.options.key` 匹配的 —— 所以每个颜色都要注册一条 key === icon.key 的贡献。
     */
    function makeDot(entry) {
      return function ColorDot() {
        const background = entry ? solidOf(entry) : 'transparent'
        return h('span', {
          'aria-hidden': 'true',
          style: {
            display: 'inline-block',
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            background,
            boxShadow: entry
              ? 'inset 0 0 0 1px rgba(0, 0, 0, 0.22)'
              : 'inset 0 0 0 1px currentColor',
            verticalAlign: 'middle',
          },
        })
      }
    }

    /* ────────────────────────────── 设置页 ────────────────────────────── */

    function makeSettingsPage(t) {
      function Swatch({ entry, active, onPick }) {
        return h('button', {
          type: 'button',
          title: t(`color.${entry.id}`),
          'aria-label': t(`color.${entry.id}`),
          'aria-pressed': active ? 'true' : 'false',
          onClick: onPick,
          style: {
            width: 20,
            height: 20,
            borderRadius: 999,
            border: active ? '2px solid currentColor' : '1px solid rgba(127,127,127,.45)',
            background: solidOf(entry),
            cursor: 'pointer',
            padding: 0,
            outlineOffset: 2,
            flex: '0 0 auto',
          },
        })
      }

      return function SettingsPage() {
        const [, force] = react.useState(0)
        react.useEffect(() => subscribe(() => force((value) => value + 1)), [])
        react.useEffect(() => {
          // 打开设置页时补一次：首次渲染可能早于侧边栏挂载，行内样式还没打上
          syncStyles()
        }, [])

        const entries = Object.entries(state.assignments).sort((a, b) => (a[1].title || a[0]).localeCompare(b[1].title || b[0]))

        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13, lineHeight: 1.6 } },
          h('div', { style: { opacity: 0.75 } }, t('settings.hint')),
          entries.length === 0
            ? h('div', { style: { opacity: 0.6, fontStyle: 'italic' } }, t('settings.empty'))
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
                entries.map(([workspaceId, assignment]) =>
                  h(
                    'div',
                    {
                      key: workspaceId,
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '6px 8px',
                        borderRadius: 8,
                        border: '1px solid rgba(127,127,127,.22)',
                      },
                    },
                    h('span', {
                      'aria-hidden': 'true',
                      style: {
                        width: 10,
                        height: 10,
                        borderRadius: 3,
                        background: solidOf(PALETTE_BY_ID.get(assignment.color) ?? PALETTE[0]),
                        flex: '0 0 auto',
                      },
                    }),
                    h(
                      'span',
                      {
                        style: {
                          flex: '1 1 auto',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        },
                        title: workspaceId,
                      },
                      assignment.title || workspaceId,
                    ),
                    h(
                      'span',
                      { style: { display: 'flex', alignItems: 'center', gap: 6, flex: '0 0 auto' } },
                      PALETTE.map((entry) =>
                        h(Swatch, {
                          key: entry.id,
                          entry,
                          active: assignment.color === entry.id,
                          onPick: () => setColor(workspaceId, entry.id, assignment.title),
                        }),
                      ),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        onClick: () => setColor(workspaceId, '', assignment.title),
                        style: {
                          flex: '0 0 auto',
                          fontSize: 12,
                          padding: '2px 8px',
                          borderRadius: 6,
                          border: '1px solid rgba(127,127,127,.35)',
                          background: 'transparent',
                          color: 'inherit',
                          cursor: 'pointer',
                        },
                      },
                      t('settings.remove'),
                    ),
                  ),
                ),
              ),
          entries.length > 0
            ? h(
                'div',
                { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
                h(
                  'button',
                  {
                    type: 'button',
                    onClick: () => {
                      clearAll()
                      ctxNotify(t('toast.clearedAll'))
                    },
                    style: {
                      fontSize: 12,
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: '1px solid rgba(127,127,127,.35)',
                      background: 'transparent',
                      color: 'inherit',
                      cursor: 'pointer',
                    },
                  },
                  t('settings.clearAll'),
                ),
              )
            : null,
        )
      }
    }

    /* ────────────────────────────── apply ────────────────────────────── */

    const ZH = {
      'menu.section': '颜色标签',
      'menu.clear': '清除颜色',
      'color.rose': '玫红',
      'color.orange': '橘橙',
      'color.amber': '琥珀',
      'color.lime': '草绿',
      'color.teal': '青碧',
      'color.sky': '天蓝',
      'color.violet': '紫罗兰',
      'color.slate': '石墨',
      'settings.title': '项目颜色标签',
      'settings.hint':
        '在侧边栏右键一个项目（或它下面的任一对话）→「颜色标签」即可上色。项目展开后，项目行和它的全部对话行共用同一底色。颜色保存在当前浏览器里。',
      'settings.empty': '还没有给任何项目上色。',
      'settings.remove': '清除',
      'settings.clearAll': '全部清除',
      'toast.set': '已标记「{name}」',
      'toast.cleared': '已清除「{name}」',
      'toast.unpainted': '已保存「{name}」的颜色，但侧边栏里没找到对应的行',
      'toast.clearedAll': '已清除全部颜色标签',
    }

    const EN = {
      'menu.section': 'Color label',
      'menu.clear': 'Clear color',
      'color.rose': 'Rose',
      'color.orange': 'Orange',
      'color.amber': 'Amber',
      'color.lime': 'Lime',
      'color.teal': 'Teal',
      'color.sky': 'Sky',
      'color.violet': 'Violet',
      'color.slate': 'Slate',
      'settings.title': 'Project color labels',
      'settings.hint':
        'Right-click a project in the sidebar (or any conversation under it) and pick a Color label. An expanded project paints its row and every conversation row with the same tint. Colors are stored in this browser.',
      'settings.empty': 'No project has a color label yet.',
      'settings.remove': 'Clear',
      'settings.clearAll': 'Clear all',
      'toast.set': 'Labeled "{name}"',
      'toast.cleared': 'Cleared "{name}"',
      'toast.unpainted': 'Saved "{name}" but no matching row was found in the sidebar',
      'toast.clearedAll': 'Cleared every color label',
    }

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register('projectColorLabels', { zh: ZH, en: EN }),
        'project-color-labels: locale',
      )
      const t = ctx.locale.bind('projectColorLabels')

      ctxNotify = (text) => {
        try {
          ctx.contextMenus.notify(text, true)
        } catch {
          console.info('[project-color-labels]', text)
        }
      }

      /* ① 上色：跟随状态、主题、跨标签页变化重算 */
      ctx.effect(() => {
        syncStyles()
        const offStore = subscribe(() => {
          syncStyles()
        })
        const offTheme = watchTheme(syncStyles)
        const onStorage = (event) => {
          if (event.key !== STORAGE_KEY) return
          adopt(readStorage())
          syncStyles()
        }
        window.addEventListener('storage', onStorage)

        // 侧边栏重渲染（展开/折叠、切换项目、新建对话）会整片重挂 DOM，行内样式随之丢失，
        // 所以盯住 body 的结构变化，节流后重刷一次。
        let timer
        const body = document.body
        const observer = body
          ? new MutationObserver(() => {
              clearTimeout(timer)
              timer = setTimeout(syncStyles, 60)
            })
          : undefined
        observer?.observe(body, { childList: true, subtree: true })

        return () => {
          offStore()
          offTheme()
          observer?.disconnect()
          clearTimeout(timer)
          window.removeEventListener('storage', onStorage)
          removeStyles()
        }
      }, 'project-color-labels: styles')

      /* ② 项目行右键菜单 */
      try {
        ctx.effect(
          () =>
            ctx.contextMenus.register({
              id: 'project-color-labels.workspace',
              target: 'workspace',
              order: 20,
              resolve: (target) => {
                const workspaceId = target?.workspaceId
                if (typeof workspaceId !== 'string' || workspaceId === '') return []
                const title = workspaceTitle(workspaceId) || baseName(target?.path) || ''
                return buildColorActions(t, { workspaceId, title })
              },
            }),
          'project-color-labels: workspace menu',
        )
      } catch (error) {
        console.warn('[project-color-labels] 项目行菜单注册失败', error)
      }

      /* ③ 对话行右键菜单：给这个对话所属的项目上色（DOM 反查 workspaceId） */
      try {
        ctx.effect(
          () =>
            ctx.contextMenus.register({
              id: 'project-color-labels.session',
              target: 'session',
              order: 20,
              resolve: (target) => {
                const sessionId = target?.sessionId
                if (typeof sessionId !== 'string' || sessionId === '') return []
                const found = workspaceIdOfSession(sessionId)
                if (!found) return []
                return buildColorActions(t, {
                  workspaceId: found.workspaceId,
                  title: found.title || target?.displayTitle || '',
                })
              },
            }),
          'project-color-labels: session menu',
        )
      } catch (error) {
        console.warn('[project-color-labels] 对话行菜单注册失败', error)
      }

      /* ④ 菜单色点（纯装饰）。contextMenu.icon 是 keyed 槽，宿主按
         `entry.options.key === opts.entryKey` 选条目，所以这里必须用 `key` 而不是 `id`。
         装饰性失败绝不能连累菜单，整块裹在 try/catch 里。 */
      try {
        for (const entry of PALETTE) {
          ctx.effect(
            () =>
              ctx.slots.inject('contextMenu.icon', () =>
                ctx.slots.register({ name: 'contextMenu.icon', key: iconKey(entry) }, makeDot(entry)),
              ),
            `project-color-labels: dot ${entry.id}`,
          )
        }
        ctx.effect(
          () =>
            ctx.slots.inject('contextMenu.icon', () =>
              ctx.slots.register({ name: 'contextMenu.icon', key: CLEAR_ICON_KEY }, makeDot(undefined)),
            ),
          'project-color-labels: dot clear',
        )
      } catch (error) {
        console.warn('[project-color-labels] 菜单色点注册失败（不影响菜单）', error)
      }

      /* ⑤ 设置页卡片 */
      const SettingsPage = makeSettingsPage(t)
      try {
      ctx.effect(
        () =>
          ctx.slots.inject('settings.section', () =>
            ctx.slots.register(
              {
                name: 'settings.section',
                id: 'project-color-labels',
                order: 26,
                label: () => t('settings.title'),
              },
              SettingsPage,
            ),
          ),
        'project-color-labels: settings section',
      )
      } catch (error) {
        console.warn('[project-color-labels] 设置页注册失败', error)
      }

      /* ⑥ 调试/脚本入口（控制台里手动排查用，不参与插件逻辑） */
      window.__DSH_PROJECT_COLOR_LABELS__ = {
        resync: syncStyles,
        palette: PALETTE.map((entry) => entry.id),
        list: () => JSON.parse(JSON.stringify(state.assignments)),
        set: (workspaceId, colorId, title) => setColor(workspaceId, colorId || '', title),
        clear: (workspaceId) => setColor(workspaceId, ''),
        clearAll,
      }
    }

    exports.name = 'dsh-project-color-labels'
    exports.apply = apply
    exports.inject = ['slots', 'locale', 'contextMenus']
    return module.exports
  },
})
