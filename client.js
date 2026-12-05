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

    /** @type {{
     *   assignments: Record<string, { color: string, title?: string, at?: number }>,
     *   custom: Array<{ id: string, name: string, hex: string }>,
     * }} */
    let state = { assignments: {}, custom: [] }

    /** 自定义色 id 与色值的合法形状（落盘的脏数据一律按这个清洗）。 */
    const CUSTOM_ID = /^custom:[a-z0-9]{1,24}$/
    const MAX_CUSTOM = 40
    const MAX_NAME = 40
    const listeners = new Set()

    /** `#abc` / `abc` / `#AABBCC` 都收，统一成小写 `#aabbcc`；其他一律 null。 */
    function normalizeHex(value) {
      if (typeof value !== 'string') return null
      let text = value.trim().toLowerCase()
      if (text.startsWith('#')) text = text.slice(1)
      if (/^[0-9a-f]{3}$/.test(text)) {
        text = text
          .split('')
          .map((char) => char + char)
          .join('')
      }
      return /^[0-9a-f]{6}$/.test(text) ? `#${text}` : null
    }

    /** 只保留形状合法的自定义色：id 合模式、色值可解析、名称非空；同 id 去重、最多 40 条。 */
    function normalizeCustom(raw) {
      if (!Array.isArray(raw)) return []
      const seen = new Set()
      const list = []
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue
        const id = typeof item.id === 'string' ? item.id.trim() : ''
        const hex = normalizeHex(item.hex)
        const name = typeof item.name === 'string' ? item.name.trim().slice(0, MAX_NAME) : ''
        if (!CUSTOM_ID.test(id) || !hex || name === '' || seen.has(id)) continue
        seen.add(id)
        list.push({ id, hex, name })
        if (list.length >= MAX_CUSTOM) break
      }
      return list
    }

    function normalize(raw) {
      const assignments = {}
      const custom = normalizeCustom(raw?.custom)
      if (!raw || typeof raw !== 'object' || typeof raw.assignments !== 'object' || raw.assignments === null) {
        return { assignments, custom }
      }
      for (const [workspaceId, value] of Object.entries(raw.assignments)) {
        if (typeof workspaceId !== 'string' || workspaceId === '') continue
        if (!value || typeof value !== 'object') continue
        const color = typeof value.color === 'string' ? value.color : ''
        if (!PALETTE_BY_ID.has(color) && !custom.some((entry) => entry.id === color)) continue
        assignments[workspaceId] = {
          color,
          title: typeof value.title === 'string' ? value.title.slice(0, 200) : '',
          at: typeof value.at === 'number' ? value.at : undefined,
        }
      }
      return { assignments, custom }
    }

    function readStorage() {
      try {
        const text = window.localStorage.getItem(STORAGE_KEY)
        if (!text) return { assignments: {}, custom: [] }
        return normalize(JSON.parse(text))
      } catch {
        return { assignments: {}, custom: [] }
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

    /** 就地换状态并落盘（用户操作走这里）。传的是补丁，没提到的字段保持不变。 */
    function commit(patch) {
      state = { assignments: state.assignments, custom: state.custom, ...patch }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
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
      if (!colorId || !colorEntry(colorId)) {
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

    /* ───────────────────── 自定义颜色（可命名保存） ───────────────────── */

    function customOf(id) {
      return state.custom.find((entry) => entry.id === id)
    }

    /** 预设色与自定义色统一成「颜色条目」；未知 id 返回 undefined。 */
    function colorEntry(id) {
      return PALETTE_BY_ID.get(id) ?? customOf(id) ?? undefined
    }

    function allColors() {
      return [...PALETTE, ...state.custom]
    }

    let customSeq = 0

    function newCustomId() {
      customSeq += 1
      return `custom:${Date.now().toString(36)}${customSeq.toString(36)}`
    }

    /**
     * 新建或改写一条自定义色。同一个色值只留一条（按 hex 去重），
     * 于是「同一个颜色换个名字」不会堆出一串一模一样的条目。返回它的 id（色值非法时返回 ''）。
     */
    function upsertCustom({ id, hex, name } = {}) {
      const normalized = normalizeHex(hex)
      if (!normalized) return ''
      const label = (typeof name === 'string' ? name.trim().slice(0, MAX_NAME) : '') || normalized
      const byId = id && CUSTOM_ID.test(id) ? customOf(id) : undefined
      const target = byId ?? state.custom.find((entry) => entry.hex === normalized)
      const entry = { id: target?.id ?? newCustomId(), hex: normalized, name: label }
      const custom = target
        ? state.custom.map((item) => (item.id === entry.id ? entry : item))
        : [...state.custom, entry].slice(-MAX_CUSTOM)
      commit({ custom })
      return entry.id
    }

    /** 删掉一条自定义色，同时清掉用着它的项目（否则会留下指向不存在颜色的 assignment）。 */
    function removeCustom(id) {
      if (!customOf(id)) return
      const assignments = {}
      for (const [workspaceId, value] of Object.entries(state.assignments)) {
        if (value.color !== id) assignments[workspaceId] = value
      }
      commit({ custom: state.custom.filter((entry) => entry.id !== id), assignments })
    }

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
      // 自定义色只有一个色值，两种主题通用；预设色按主题各取一套。
      return entry.hex ?? (isDark() ? entry.dark : entry.light)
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
        const entry = colorEntry(assignment.color)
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

      const applyColor = (entry) => {
        setColor(workspaceId, entry.id, title)
        ctxNotify(
          countPainted() > 0
            ? t('toast.set', { name: title || workspaceId })
            : t('toast.unpainted', { name: title || workspaceId }),
        )
      }

      // 预设色与自定义色走同一个构造器：预设用 i18n 名称，自定义色用用户起的名字。
      const actionOf = (entry) => ({
        id: `color.${entry.id}`,
        label: `${current === entry.id ? '✓ ' : ''}${entry.name ?? t(`color.${entry.id}`)}`,
        icon: { key: iconKey(entry) },
        run: () => applyColor(entry),
      })

      const actions = PALETTE.map(actionOf)
      state.custom.forEach((entry, index) => {
        const item = actionOf(entry)
        if (index === 0) item.separatorBefore = true
        actions.push(item)
      })
      actions.push({
        id: 'color.custom',
        label: t('menu.custom'),
        separatorBefore: true,
        run: () => openDialog({ workspaceId, title }),
      })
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

    /* ───────────────────── 自定义颜色的取色弹层 ───────────────────── */

    /** 弹层开合状态：纯 UI，不落盘。 */
    let dialog = { open: false, workspaceId: '', title: '' }
    const dialogListeners = new Set()

    function emitDialog() {
      for (const listener of [...dialogListeners]) {
        try {
          listener()
        } catch (error) {
          console.warn('[project-color-labels] dialog listener failed', error)
        }
      }
    }

    /** 打开取色弹层；不给 workspaceId 时只用来「新建一条常用颜色」。 */
    function openDialog(options) {
      dialog = {
        open: true,
        workspaceId: typeof options?.workspaceId === 'string' ? options.workspaceId : '',
        title: typeof options?.title === 'string' ? options.title : '',
      }
      emitDialog()
    }

    function closeDialog() {
      if (!dialog.open) return
      dialog = { ...dialog, open: false }
      emitDialog()
    }

    /**
     * 取色弹层：原生 `<input type="color">` 调起系统调色盘，旁边同时给十六进制输入框，
     * 下面用真实的行样式做即时预览（含左侧竖条），最后可以把颜色命名保存成常用色。
     */
    function makeColorDialog(t) {
      const BUTTON = {
        fontSize: 12,
        padding: '5px 12px',
        borderRadius: 8,
        border: '1px solid rgba(127,127,127,.35)',
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
      }
      const INPUT = {
        fontSize: 13,
        padding: '5px 8px',
        borderRadius: 8,
        border: '1px solid rgba(127,127,127,.35)',
        background: 'transparent',
        color: 'inherit',
        outline: 'none',
      }

      return function ColorDialog() {
        const [, force] = react.useState(0)
        react.useEffect(() => {
          const listener = () => force((value) => value + 1)
          dialogListeners.add(listener)
          return () => dialogListeners.delete(listener)
        }, [])
        const [hex, setHex] = react.useState('#0ea5e9')
        const [name, setName] = react.useState('')
        const [message, setMessage] = react.useState('')

        react.useEffect(() => {
          if (!dialog.open) return
          setHex('#0ea5e9')
          setName('')
          setMessage('')
        }, [dialog.open])

        react.useEffect(() => {
          if (!dialog.open) return
          const onKey = (event) => {
            if (event?.key === 'Escape') closeDialog()
          }
          window.addEventListener('keydown', onKey)
          return () => window.removeEventListener('keydown', onKey)
        }, [dialog.open])

        if (!dialog.open) return null

        const solid = normalizeHex(hex) ?? '#0ea5e9'
        const tint = tintOf({ hex: solid })
        const preview = name.trim() || t('dialog.previewProject')

        const save = () => {
          const normalized = normalizeHex(hex)
          if (!normalized) {
            setMessage(t('dialog.hexInvalid'))
            return
          }
          const label = name.trim() || t('dialog.defaultName', { n: state.custom.length + 1 })
          const id = upsertCustom({ hex: normalized, name: label })
          if (!id) {
            setMessage(t('dialog.hexInvalid'))
            return
          }
          if (dialog.workspaceId) {
            setColor(dialog.workspaceId, id, dialog.title)
            ctxNotify(
              countPainted() > 0
                ? t('toast.set', { name: dialog.title || dialog.workspaceId })
                : t('toast.unpainted', { name: dialog.title || dialog.workspaceId }),
            )
          } else {
            ctxNotify(t('toast.customSaved', { name: label }))
          }
          closeDialog()
        }

        const row = (paddingLeft) =>
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                height: 30,
                padding: `0 8px 0 ${paddingLeft}px`,
                borderRadius: 6,
                backgroundImage: `linear-gradient(${tint}, ${tint})`,
                boxShadow: paddingLeft === 8 ? `inset 2px 0 0 ${solid}` : undefined,
              },
            },
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, preview),
          )

        return h(
          'div',
          {
            style: {
              position: 'fixed',
              inset: 0,
              // 宿主的 overlay 层是 pointer-events:none，这里必须自己接回事件，否则按钮点不动
              pointerEvents: 'auto',
              zIndex: 2000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(0, 0, 0, 0.45)',
              padding: 24,
            },
            onClick: (event) => {
              if (event?.target === event?.currentTarget) closeDialog()
            },
          },
          h(
            'div',
            {
              role: 'dialog',
              'aria-modal': 'true',
              'aria-label': t('dialog.titleCreate'),
              style: {
                width: 340,
                maxWidth: '100%',
                borderRadius: 14,
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
                fontSize: 13,
                lineHeight: 1.5,
                background: 'var(--dsw-alias-bg-layer-2, #1f1f21)',
                color: 'var(--dsw-alias-label-primary, inherit)',
                boxShadow: '0 24px 64px rgba(0, 0, 0, 0.4)',
                border: '1px solid rgba(127,127,127,.22)',
              },
            },
            h(
              'div',
              { style: { fontSize: 14, fontWeight: 600 } },
              dialog.workspaceId
                ? t('dialog.titleAssign', { name: dialog.title || dialog.workspaceId })
                : t('dialog.titleCreate'),
            ),
            h(
              'div',
              {
                style: {
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  padding: '8px 10px',
                  borderRadius: 10,
                  border: '1px solid rgba(127,127,127,.22)',
                },
              },
              row(8),
              row(26),
            ),
            h(
              'div',
              { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('input', {
                type: 'color',
                value: solid,
                'aria-label': t('dialog.pick'),
                onChange: (event) => {
                  setHex(event.target.value)
                  setMessage('')
                },
                style: {
                  width: 40,
                  height: 32,
                  padding: 0,
                  border: '1px solid rgba(127,127,127,.35)',
                  borderRadius: 8,
                  background: 'transparent',
                  cursor: 'pointer',
                },
              }),
              h('input', {
                type: 'text',
                value: hex,
                maxLength: 9,
                spellCheck: false,
                'aria-label': t('dialog.hex'),
                onChange: (event) => {
                  setHex(event.target.value)
                  setMessage('')
                },
                style: { ...INPUT, flex: '1 1 auto', fontFamily: 'ui-monospace, SFMono-Regular, monospace' },
              }),
              h('span', { style: { fontSize: 12, opacity: 0.55 } }, t('dialog.pick')),
            ),
            state.custom.length > 0
              ? h(
                  'div',
                  { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
                  state.custom.map((item) =>
                    h('button', {
                      key: item.id,
                      type: 'button',
                      title: `${item.name} · ${item.hex}`,
                      onClick: () => {
                        setHex(item.hex)
                        setName(item.name)
                        setMessage('')
                      },
                      style: {
                        width: 22,
                        height: 22,
                        padding: 0,
                        borderRadius: 999,
                        background: item.hex,
                        border: '1px solid rgba(127,127,127,.45)',
                        cursor: 'pointer',
                      },
                    }),
                  ),
                )
              : null,
            h(
              'label',
              { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
              h('span', { style: { fontSize: 12, opacity: 0.7 } }, t('dialog.name')),
              h('input', {
                type: 'text',
                value: name,
                maxLength: 40,
                placeholder: t('dialog.namePlaceholder'),
                onChange: (event) => setName(event.target.value),
                style: INPUT,
              }),
            ),
            message ? h('div', { style: { fontSize: 12, color: '#e5484d' } }, message) : null,
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'flex-end', gap: 8 } },
              h('button', { type: 'button', onClick: closeDialog, style: BUTTON }, t('dialog.cancel')),
              h(
                'button',
                {
                  type: 'button',
                  onClick: save,
                  style: { ...BUTTON, background: solid, border: '1px solid transparent', color: '#fff', fontWeight: 500 },
                },
                t('dialog.save'),
              ),
            ),
          ),
        )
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
                        background: solidOf(colorEntry(assignment.color) ?? PALETTE[0]),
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
                      {
                        style: {
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flex: '0 1 auto',
                          flexWrap: 'wrap',
                          justifyContent: 'flex-end',
                          maxWidth: 260,
                        },
                      },
                      allColors().map((entry) =>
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
          h(
            'div',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                paddingTop: 10,
                borderTop: '1px solid rgba(127,127,127,.22)',
              },
            },
            h('div', { style: { fontWeight: 500, opacity: 0.85 } }, t('settings.customTitle')),
            state.custom.length === 0
              ? h('div', { style: { opacity: 0.6, fontStyle: 'italic' } }, t('settings.customEmpty'))
              : h(
                  'div',
                  { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
                  state.custom.map((entry) =>
                    h(
                      'div',
                      { key: entry.id, style: { display: 'flex', alignItems: 'center', gap: 8 } },
                      h('span', {
                        'aria-hidden': 'true',
                        style: {
                          width: 12,
                          height: 12,
                          borderRadius: 999,
                          flex: '0 0 auto',
                          background: solidOf(entry),
                          boxShadow: 'inset 0 0 0 1px rgba(0, 0, 0, 0.22)',
                        },
                      }),
                      h('span', { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis' } }, entry.name),
                      h('code', { style: { fontSize: 12, opacity: 0.55 } }, entry.hex),
                      h(
                        'button',
                        {
                          type: 'button',
                          onClick: () => {
                            removeCustom(entry.id)
                            ctxNotify(t('toast.customRemoved', { name: entry.name }))
                          },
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
                        t('settings.customRemove'),
                      ),
                    ),
                  ),
                ),
            h(
              'div',
              { style: { display: 'flex', justifyContent: 'flex-end' } },
              h(
                'button',
                {
                  type: 'button',
                  onClick: () => openDialog({}),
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
                t('settings.customNew'),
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
      'menu.custom': '自定义颜色…',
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
      'settings.customTitle': '自定义颜色',
      'settings.customEmpty': '还没有保存过自定义颜色。',
      'settings.customNew': '新建自定义颜色…',
      'settings.customRemove': '删除',
      'toast.set': '已标记「{name}」',
      'toast.cleared': '已清除「{name}」',
      'toast.unpainted': '已保存「{name}」的颜色，但侧边栏里没找到对应的行',
      'toast.clearedAll': '已清除全部颜色标签',
      'toast.customSaved': '已保存自定义颜色「{name}」',
      'toast.customRemoved': '已删除自定义颜色「{name}」',
      'dialog.titleAssign': '给「{name}」选颜色',
      'dialog.titleCreate': '新建自定义颜色',
      'dialog.pick': '调色盘',
      'dialog.hex': '十六进制色值',
      'dialog.hexInvalid': '色值格式不对，用 #RRGGBB 或 #RGB',
      'dialog.name': '名称（保存后可在菜单里直接复用）',
      'dialog.namePlaceholder': '例如：品牌绿',
      'dialog.defaultName': '自定义 {n}',
      'dialog.previewProject': '项目',
      'dialog.cancel': '取消',
      'dialog.save': '保存并应用',
    }

    const EN = {
      'menu.section': 'Color label',
      'menu.custom': 'Custom color…',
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
      'settings.customTitle': 'Custom colors',
      'settings.customEmpty': 'No custom color saved yet.',
      'settings.customNew': 'New custom color…',
      'settings.customRemove': 'Delete',
      'toast.set': 'Labeled "{name}"',
      'toast.cleared': 'Cleared "{name}"',
      'toast.unpainted': 'Saved "{name}" but no matching row was found in the sidebar',
      'toast.clearedAll': 'Cleared every color label',
      'toast.customSaved': 'Saved custom color "{name}"',
      'toast.customRemoved': 'Deleted custom color "{name}"',
      'dialog.titleAssign': 'Pick a color for "{name}"',
      'dialog.titleCreate': 'New custom color',
      'dialog.pick': 'Palette',
      'dialog.hex': 'Hex value',
      'dialog.hexInvalid': 'Invalid hex value — use #RRGGBB or #RGB',
      'dialog.name': 'Name (reusable from the menu once saved)',
      'dialog.namePlaceholder': 'e.g. Brand green',
      'dialog.defaultName': 'Custom {n}',
      'dialog.previewProject': 'Project',
      'dialog.cancel': 'Cancel',
      'dialog.save': 'Save and apply',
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

      /* ⑥ 自定义颜色的色点：条目随用户新建/删除变化，所以按签名增量注册，别每轮全量重注册 */
      try {
        const disposers = new Map()
        let signature = ''
        const syncCustomDots = () => {
          const next = state.custom.map((entry) => `${entry.id}${entry.hex}`).join('|')
          if (next === signature) return
          signature = next
          for (const [id, dispose] of disposers) {
            if (typeof dispose === 'function') {
              try {
                dispose()
              } catch {
                /* 卸载失败不影响后续注册 */
              }
            }
            disposers.delete(id)
          }
          for (const entry of state.custom) {
            const dispose = ctx.effect(
              () =>
                ctx.slots.inject('contextMenu.icon', () =>
                  ctx.slots.register({ name: 'contextMenu.icon', key: iconKey(entry) }, makeDot(entry)),
                ),
              `project-color-labels: dot ${entry.id}`,
            )
            disposers.set(entry.id, dispose)
          }
        }
        syncCustomDots()
        ctx.effect(() => {
          const off = subscribe(syncCustomDots)
          return () => {
            off()
            for (const dispose of disposers.values()) {
              if (typeof dispose === 'function') {
                try {
                  dispose()
                } catch {
                  /* 忽略 */
                }
              }
            }
            disposers.clear()
          }
        }, 'project-color-labels: custom dots')
      } catch (error) {
        console.warn('[project-color-labels] 自定义颜色色点注册失败（不影响菜单）', error)
      }

      /* ⑦ 取色弹层（挂进 shell.overlay，关闭时自己返回 null） */
      const ColorDialog = makeColorDialog(t)
      try {
        ctx.effect(
          () =>
            ctx.slots.inject('shell.overlay', () =>
              ctx.slots.register({ name: 'shell.overlay', id: 'project-color-labels.dialog' }, ColorDialog),
            ),
          'project-color-labels: dialog',
        )
      } catch (error) {
        console.warn('[project-color-labels] 取色弹层注册失败（菜单里仍可用预设色）', error)
      }

      /* ⑧ 调试/脚本入口（控制台里手动排查用，不参与插件逻辑） */
      window.__DSH_PROJECT_COLOR_LABELS__ = {
        resync: syncStyles,
        palette: PALETTE.map((entry) => entry.id),
        list: () => JSON.parse(JSON.stringify(state.assignments)),
        set: (workspaceId, colorId, title) => setColor(workspaceId, colorId || '', title),
        clear: (workspaceId) => setColor(workspaceId, ''),
        clearAll,
        custom: () => JSON.parse(JSON.stringify(state.custom)),
        colors: () => allColors().map((entry) => entry.id),
        upsertCustom,
        removeCustom,
        normalizeHex,
        openDialog: (workspaceId, title) => openDialog({ workspaceId, title }),
        dialogOpen: () => dialog.open,
        closeDialog,
      }
    }

    exports.name = 'dsh-project-color-labels'
    exports.apply = apply
    exports.inject = ['slots', 'locale', 'contextMenus']
    return module.exports
  },
})
