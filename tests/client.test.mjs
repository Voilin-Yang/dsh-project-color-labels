/**
 * dsh-project-color-labels 客户端半边的单元测试（不需要浏览器、不需要构建）。
 *
 * 做法：手写一个够用的假 DOM / 假 localStorage / 假 React，把 client.js 里的
 * `__ModuleLoader__.load({factory})` 取出来跑一遍，然后按浏览器里的真实调用序列
 * （右键项目 → resolve → run）验证：
 *   - 菜单树结构（子菜单、勾选、清除项禁用）
 *   - localStorage 落盘与读回
 *   - 行内样式的取值（叠色 + 左侧实色条）与文档顺序归属
 *   - 与 workspace 分组 DOM 契约一致（data-row-key 选择器）
 *
 * 运行：node --test tests/
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
// 默认跑仓库里的 client.js；PCL_CLIENT 可指向「装进 profile 后的那份」，用来验收分发包
const clientPath = process.env.PCL_CLIENT || path.join(here, '..', 'client.js')
const source = fs.readFileSync(clientPath, 'utf8')

/* ─────────────────────── 最小的假 DOM ─────────────────────── */

/**
 * 只支持插件真正用到的那几种选择器：
 *   标签、[attr]、[attr="v"]、[attr^="v"]、[attr*="v"]，以及 `:scope > …` 前缀。
 */
const ATTR_RE = /\[([\w-]+)(\^?=|\*=|=")?(?:"([^"]*)")?\]/g

function parseSelector(selector) {
  let scopeChild = false
  let rest = selector.trim()
  if (rest.startsWith(':scope')) {
    scopeChild = true
    rest = rest.slice(':scope'.length).trim()
    if (rest.startsWith('>')) rest = rest.slice(1).trim()
  }
  const tagMatch = /^[a-zA-Z][\w-]*/.exec(rest)
  const tag = tagMatch ? tagMatch[0].toUpperCase() : undefined
  const attributes = []
  for (const match of rest.matchAll(ATTR_RE)) {
    attributes.push({ name: match[1], operator: match[2] || null, value: match[3] ?? '' })
  }
  return { tag, attributes, scopeChild }
}

class FakeElement {
  constructor(tag, options = {}) {
    this.tagName = tag.toUpperCase()
    this.id = options.id || ''
    this.className = options.className || ''
    this.children = []
    this.textContent = options.textContent || ''
    this.attributes = new Map()
    this.parentElement = undefined
    this.style = {
      props: {},
      setProperty(name, value) {
        this.props[name] = String(value)
      },
      removeProperty(name) {
        delete this.props[name]
      },
    }
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value))
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null
  }
  removeAttribute(name) {
    this.attributes.delete(name)
  }
  hasAttribute(name) {
    return this.attributes.has(name)
  }
  appendChild(child) {
    child.parentElement = this
    this.children.push(child)
    return child
  }
  remove() {
    const parent = this.parentElement
    if (!parent) return
    parent.children = parent.children.filter((child) => child !== this)
    this.parentElement = undefined
  }
  matches(selector) {
    const { tag, attributes, scopeChild } = parseSelector(selector)
    if (scopeChild) return false
    if (tag && this.tagName !== tag) return false
    return attributes.every(({ name, operator, value }) => {
      const actual = name === 'class' ? this.className : this.getAttribute(name)
      if (actual === null) return false
      if (operator === '^=') return actual.startsWith(value)
      if (operator === '*=') return actual.includes(value)
      if (operator === '=') return actual === value
      return true
    })
  }
  *walk() {
    for (const child of this.children) {
      yield child
      yield* child.walk()
    }
  }
  querySelectorAll(selector) {
    const { scopeChild } = parseSelector(selector)
    const pool = scopeChild ? this.children : [...this.walk()]
    return pool.filter((element) => element.matches(selector.replace(/^:scope\s*>?\s*/, '')))
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null
  }
  closest(selector) {
    let node = this
    while (node) {
      if (node.matches?.(selector)) return node
      node = node.parentElement
    }
    return null
  }
}

function makeDocument() {
  const head = new FakeElement('head')
  const body = new FakeElement('body')
  const html = new FakeElement('html')
  html.appendChild(body)
  const byId = new Map()
  const rows = new Map()

  const document = {
    head,
    body,
    documentElement: html,
    createElement(tag) {
      return new FakeElement(tag)
    },
    getElementById(id) {
      return byId.get(id) || null
    },
    querySelector(selector) {
      return rows.get(selector) || body.querySelector(selector)
    },
    querySelectorAll(selector) {
      return body.querySelectorAll(selector)
    },
  }

  head.appendChild = (element) => {
    element.parentElement = head
    head.children.push(element)
    if (element.id) byId.set(element.id, element)
    return element
  }
  body.appendChild = (element) => {
    element.parentElement = body
    body.children.push(element)
    return element
  }

  return { document, body, head, byId, rows, html }
}

/** 造一个真实的侧边栏分组：groupSection 里放项目行 + 若干对话行 + 溢出按钮。 */
function makeGroup({ workspaceId, title = 'demo-project', sessions = ['sess_1', 'sess_2'], wrap = 0 }) {
  const group = new FakeElement('div', { className: 'Kjh-qa_groupSection' })
  const projectRow = new FakeElement('div', { className: 'JoiKIa_projectRow' })
  projectRow.setAttribute('data-row-key', `workspace:${workspaceId}`)
  const host = wrap > 0 ? new FakeElement('div') : group
  if (wrap > 0) group.appendChild(host)
  host.appendChild(projectRow)
  const sessionRows = sessions.map((id) => {
    const row = new FakeElement('div', { className: 'JoiKIa_sessionRow' })
    row.setAttribute('data-row-key', `session:${id}`)
    host.appendChild(row)
    return row
  })
  return { group, projectRow, sessionRows, host }
}

function makeWindow() {
  const store = new Map()
  const listeners = new Map()
  return {
    localStorage: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type) => listeners.delete(type),
    fire: (type, event) => listeners.get(type)?.(event),
    store,
  }
}

const fakeReact = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
}

function loadClient({ document, window }) {
  let captured
  const sandbox = {
    window: Object.assign(window, {
      __ModuleLoader__: {
        load: (entry) => {
          captured = entry
        },
      },
    }),
    document,
    console,
    MutationObserver: class {
      observe() {}
      disconnect() {}
    },
    setTimeout,
    JSON,
  }

  // client.js 只用 window / document / console / MutationObserver，这里按同名参数注入
  const fn = new Function(
    'window',
    'document',
    'console',
    'MutationObserver',
    'JSON',
    `${source}`,
  )
  fn(sandbox.window, sandbox.document, console, sandbox.MutationObserver, JSON)
  assert.ok(captured, 'client.js 应当调用 __ModuleLoader__.load')

  const module = captured.factory((name) => {
    if (name === 'react') return fakeReact
    throw new Error(`unexpected require ${name}`)
  })
  return module
}

/* ─────────────────────── 假的插件运行时 ─────────────────────── */

function makeCtx(module, { document, window, failMenus = false }) {
  const effects = []
  const menus = []
  const slots = []
  const notifications = []
  const dictionaries = {}

  const ctx = {
    effect(fn, label) {
      effects.push({ label, dispose: fn() })
    },
    locale: {
      register(ns, dicts) {
        dictionaries[ns] = dicts
      },
      bind(ns) {
        return (key, params) => {
          let text = dictionaries[ns]?.zh?.[key] ?? dictionaries[ns]?.en?.[key] ?? key
          for (const [name, value] of Object.entries(params || {})) {
            text = text.replaceAll(`{${name}}`, String(value))
          }
          return text
        }
      },
    },
    contextMenus: {
      register(contribution) {
        menus.push(contribution)
        return () => {}
      },
      notify(text, success) {
        notifications.push({ text, success })
      },
    },
    slots: {
      inject(name, run) {
        slots.push({ name, registration: run() })
        return () => {}
      },
      register(declaration, component) {
        return { declaration, component }
      },
    },
  }

  if (failMenus) {
    ctx.contextMenus.register = () => {
      throw new Error('boom: contextMenus.register 不可用')
    }
  }

  module.apply(ctx)
  return { ctx, effects, menus, slots, notifications, dictionaries }
}

/* ─────────────────────── 测试 ─────────────────────── */

function setup() {
  const dom = makeDocument()
  const window = makeWindow()
  const module = loadClient({ document: dom.document, window })
  const runtime = makeCtx(module, { document: dom.document, window })
  return { ...dom, window, module, ...runtime }
}

test('body 还没挂载时不抛异常（上色 effect 跳过 observer，其余照常注册）', () => {
  const dom = makeDocument()
  const window = makeWindow()
  const module = loadClient({ document: dom.document, window })
  dom.document.body = null

  const runtime = makeCtx(module, { document: dom.document, window })
  assert.equal(runtime.effects.length, 16)
  // 上色是空操作：既没崩，也没往不存在的行上写东西
  assert.equal(runtime.notifications.length, 0)
  assert.doesNotThrow(() => window.__DSH_PROJECT_COLOR_LABELS__.resync())
})

test('contextMenus.register 抛异常时不影响色点与设置页（装饰性失败要隔离）', () => {
  const dom = makeDocument()
  const window = makeWindow()
  const module = loadClient({ document: dom.document, window })

  const runtime = makeCtx(module, { document: dom.document, window, failMenus: true })
  const labels = runtime.effects.map((effect) => effect.label)
  assert.ok(labels.includes('project-color-labels: dot teal'))
  assert.ok(labels.includes('project-color-labels: dot clear'))
  assert.ok(labels.includes('project-color-labels: settings section'))
  assert.equal(runtime.slots.filter((slot) => slot.name === 'contextMenu.icon').length, 9)
  assert.equal(runtime.slots.filter((slot) => slot.name === 'settings.section').length, 1)
})

test('客户端半边导出 apply / inject，并注册全部 effect', () => {
  const env = setup()
  assert.equal(env.module.name, 'dsh-project-color-labels')
  assert.equal(typeof env.module.apply, 'function')
  assert.deepEqual(env.module.inject, ['slots', 'locale', 'contextMenus'])
  assert.deepEqual(
    env.effects.map((effect) => effect.label),
    [
      'project-color-labels: locale',
      'project-color-labels: styles',
      'project-color-labels: workspace menu',
      'project-color-labels: session menu',
      'project-color-labels: dot rose',
      'project-color-labels: dot orange',
      'project-color-labels: dot amber',
      'project-color-labels: dot lime',
      'project-color-labels: dot teal',
      'project-color-labels: dot sky',
      'project-color-labels: dot violet',
      'project-color-labels: dot slate',
      'project-color-labels: dot clear',
      'project-color-labels: settings section',
      'project-color-labels: custom dots',
      'project-color-labels: dialog',
    ],
  )
})

test('不注入样式表：颜色直接写成行内样式（叠色 + 左侧实色条）', () => {
  const env = setup()
  assert.equal(env.byId.size, 0, '不应再创建任何 <style> 元素')
  const { group, projectRow, sessionRows } = makeGroup({ workspaceId: 'ws_css' })
  env.body.appendChild(group)

  env.window.__DSH_PROJECT_COLOR_LABELS__.set('ws_css', 'teal')

  const tint = 'linear-gradient(rgba(13, 148, 136, 0.16), rgba(13, 148, 136, 0.16))'
  assert.equal(projectRow.style.props['background-image'], tint)
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #0d9488')
  for (const row of sessionRows) {
    assert.equal(row.style.props['background-image'], tint)
    assert.equal(row.style.props['box-shadow'], undefined, '对话行不加左侧实色条')
  }
})

test('workspace 右键菜单：8 个颜色 + 清除项，未上色时清除项禁用', () => {
  const env = setup()
  const contribution = env.menus.find((menu) => menu.target === 'workspace')
  const actions = contribution.resolve({ workspaceId: 'ws_1', path: '/tmp/demo' }, new AbortController().signal)
  assert.equal(actions.length, 1)

  const [root] = actions
  assert.equal(root.id, 'root')
  assert.equal(root.label, '颜色标签')
  assert.equal(root.children.length, 10)
  assert.deepEqual(
    root.children.slice(0, 8).map((action) => action.id),
    ['color.rose', 'color.orange', 'color.amber', 'color.lime', 'color.teal', 'color.sky', 'color.violet', 'color.slate'],
  )
  assert.equal(root.children[0].label, '玫红')
  assert.equal(root.children[8].id, 'color.custom')
  assert.equal(root.children[8].label, '自定义颜色…')
  assert.equal(root.children[9].id, 'color.clear')
  assert.equal(root.children[9].disabled, true)
  assert.equal(root.children[9].separatorBefore, true)
})

test('点颜色 → 落盘 localStorage、菜单勾选迁移、整组行被打上标记', () => {
  const env = setup()
  const { group, projectRow, sessionRows } = makeGroup({ workspaceId: 'ws_1', sessions: ['sess_1', 'sess_2'] })
  env.body.appendChild(group)

  const contribution = env.menus.find((menu) => menu.target === 'workspace')
  const resolve = () => contribution.resolve({ workspaceId: 'ws_1', path: '/tmp/demo' }, new AbortController().signal)[0].children

  resolve()
    .find((action) => action.id === 'color.teal')
    .run()

  const stored = JSON.parse(env.window.localStorage.getItem('dsh.project-color-labels.v1'))
  assert.deepEqual(Object.keys(stored.assignments), ['ws_1'])
  assert.equal(stored.assignments.ws_1.color, 'teal')

  const children = resolve()
  assert.equal(children.find((action) => action.id === 'color.teal').label, '✓ 青碧')
  assert.equal(children.find((action) => action.id === 'color.clear').disabled, false)

  // 项目行 + 同组对话行都被写上同一底色；只有项目行带左侧实色条
  assert.equal(projectRow.getAttribute('data-pcl-row'), 'teal')
  assert.equal(
    projectRow.style.props['background-image'],
    'linear-gradient(rgba(13, 148, 136, 0.16), rgba(13, 148, 136, 0.16))',
  )
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #0d9488')
  for (const row of sessionRows) assert.equal(row.getAttribute('data-pcl-row'), 'teal')
  assert.equal(env.notifications.at(-1).text, '已标记「demo」')
})

test('清除颜色 → 状态与标记同时清空', () => {
  const env = setup()
  const { group, projectRow, sessionRows } = makeGroup({ workspaceId: 'ws_1' })
  env.body.appendChild(group)

  const contribution = env.menus.find((menu) => menu.target === 'workspace')
  const resolve = () => contribution.resolve({ workspaceId: 'ws_1', path: '/tmp/demo' }, new AbortController().signal)[0].children

  resolve().find((action) => action.id === 'color.violet').run()
  assert.equal(projectRow.getAttribute('data-pcl-row'), 'violet')

  resolve().find((action) => action.id === 'color.clear').run()

  assert.deepEqual(JSON.parse(env.window.localStorage.getItem('dsh.project-color-labels.v1')).assignments, {})
  assert.equal(projectRow.getAttribute('data-pcl-row'), null)
  assert.deepEqual(projectRow.style.props, {})
  for (const row of sessionRows) {
    assert.equal(row.getAttribute('data-pcl-row'), null)
    assert.deepEqual(row.style.props, {})
  }
})

test('深色主题切换：实色与透明度按 body 属性重算', () => {
  const env = setup()
  const { group, projectRow } = makeGroup({ workspaceId: 'ws_2' })
  env.body.appendChild(group)

  env.window.__DSH_PROJECT_COLOR_LABELS__.set('ws_2', 'rose')
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #e11d48')
  assert.equal(
    projectRow.style.props['background-image'],
    'linear-gradient(rgba(225, 29, 72, 0.16), rgba(225, 29, 72, 0.16))',
  )

  env.body.setAttribute('data-ds-dark-theme', 'true')
  env.window.__DSH_PROJECT_COLOR_LABELS__.resync()
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #fb7185')
  assert.equal(
    projectRow.style.props['background-image'],
    'linear-gradient(rgba(251, 113, 133, 0.26), rgba(251, 113, 133, 0.26))',
  )
})

test('对话行右键：沿 DOM 向上找到所属项目行，再给该项目上色', () => {
  const env = setup()
  const { group, projectRow, sessionRows } = makeGroup({
    workspaceId: 'ws_9',
    title: 'demo-project',
    sessions: ['sess_9'],
  })
  env.body.appendChild(group)
  projectRow.textContent = 'demo-project'

  const contribution = env.menus.find((menu) => menu.target === 'session')
  const actions = contribution.resolve({ sessionId: 'sess_9', displayTitle: '某个对话' }, new AbortController().signal)
  assert.equal(actions.length, 1, '应当能从对话行反查到项目')
  actions[0].children.find((action) => action.id === 'color.lime').run()

  const stored = JSON.parse(env.window.localStorage.getItem('dsh.project-color-labels.v1'))
  assert.equal(stored.assignments.ws_9.color, 'lime')
  assert.equal(stored.assignments.ws_9.title, 'demo-project')
  assert.equal(projectRow.getAttribute('data-pcl-row'), 'lime')
  assert.equal(sessionRows[0].getAttribute('data-pcl-row'), 'lime')
})

test('包装层级再深也不影响归属：只看文档顺序，不看 DOM 嵌套', () => {
  const env = setup()
  const { group, projectRow, sessionRows } = makeGroup({ workspaceId: 'ws_deep', wrap: 3 })
  env.body.appendChild(group)

  env.window.__DSH_PROJECT_COLOR_LABELS__.set('ws_deep', 'violet')

  assert.equal(projectRow.getAttribute('data-pcl-row'), 'violet')
  for (const row of sessionRows) assert.equal(row.getAttribute('data-pcl-row'), 'violet')
})

test('嵌套子项目各归各色：父项目不给子项目的对话上色', () => {
  const env = setup()
  const parent = makeGroup({ workspaceId: 'ws_parent', sessions: ['p_1'] })
  const child = makeGroup({ workspaceId: 'ws_child', sessions: ['c_1'] })
  parent.group.appendChild(child.group)
  env.body.appendChild(parent.group)

  env.window.__DSH_PROJECT_COLOR_LABELS__.set('ws_parent', 'amber')
  assert.equal(parent.projectRow.getAttribute('data-pcl-row'), 'amber')
  assert.equal(parent.sessionRows[0].getAttribute('data-pcl-row'), 'amber')
  assert.equal(child.projectRow.getAttribute('data-pcl-row'), null)
  assert.equal(child.sessionRows[0].getAttribute('data-pcl-row'), null)

  env.window.__DSH_PROJECT_COLOR_LABELS__.set('ws_child', 'sky')
  assert.equal(parent.projectRow.getAttribute('data-pcl-row'), 'amber')
  assert.equal(child.projectRow.getAttribute('data-pcl-row'), 'sky')
  assert.equal(child.sessionRows[0].getAttribute('data-pcl-row'), 'sky')
})

test('菜单色点：注册到 keyed 槽用的是 options.key（不是 id，宿主按 key 匹配 entryKey）', () => {
  const env = setup()
  const dots = env.slots.filter((slot) => slot.name === 'contextMenu.icon')
  assert.equal(dots.length, 9, '8 个颜色 + 1 个清除')
  assert.deepEqual(
    dots.map((slot) => slot.registration.declaration.key),
    [
      'pcl.color.rose',
      'pcl.color.orange',
      'pcl.color.amber',
      'pcl.color.lime',
      'pcl.color.teal',
      'pcl.color.sky',
      'pcl.color.violet',
      'pcl.color.slate',
      'pcl.color.none',
    ],
  )
  for (const slot of dots) {
    assert.equal(slot.registration.declaration.id, undefined, 'keyed 槽不看 id，写了反而误导')
  }

  // 色点组件渲染出对应实色（清除项透明 + 描边）
  const rose = dots[0].registration.component()
  assert.equal(rose.props.style.background, '#e11d48')
  assert.equal(rose.props.style.borderRadius, '50%')
  const none = dots[8].registration.component()
  assert.equal(none.props.style.background, 'transparent')
})

test('设置页插槽注册到 settings.section，并可渲染出已上色项目', () => {
  const env = setup()
  const section = env.slots.find((slot) => slot.name === 'settings.section')
  assert.ok(section, '应当注册 settings.section')
  assert.equal(section.registration.declaration.id, 'project-color-labels')
  assert.equal(section.registration.declaration.order, 26)
  assert.equal(section.registration.declaration.label(), '项目颜色标签')

  env.window.__DSH_PROJECT_COLOR_LABELS__.set('ws_3', 'amber', 'demo')
  const tree = section.registration.component()
  assert.equal(tree.type, 'div')
  const json = JSON.stringify(tree)
  assert.match(json, /demo/)
  assert.match(json, /全部清除/)
})

test('跨标签页同步：storage 事件重读并重绘', () => {
  const env = setup()
  const { group, projectRow } = makeGroup({ workspaceId: 'ws_x' })
  env.body.appendChild(group)

  const other = JSON.stringify({ assignments: { ws_x: { color: 'sky', title: 'from-other-tab' } } })
  env.window.store.set('dsh.project-color-labels.v1', other)
  env.window.fire('storage', { key: 'dsh.project-color-labels.v1' })

  assert.equal(projectRow.getAttribute('data-pcl-row'), 'sky')
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #0284c7')
  assert.equal(env.window.__DSH_PROJECT_COLOR_LABELS__.list().ws_x.color, 'sky')
})

test('脏数据一律丢弃（未知颜色、非对象、空 id）', () => {
  const dom = makeDocument()
  const window = makeWindow()
  window.store.set(
    'dsh.project-color-labels.v1',
    JSON.stringify({
      assignments: {
        ok: { color: 'teal', title: 'fine' },
        bad_color: { color: 'chartreuse' },
        bad_value: 'oops',
        '': { color: 'rose' },
      },
    }),
  )
  const module = loadClient({ document: dom.document, window })
  makeCtx(module, { document: dom.document, window })
  assert.deepEqual(Object.keys(window.__DSH_PROJECT_COLOR_LABELS__.list()), ['ok'])
})

/* ─────────────────────── 自定义颜色（调色盘 + 命名保存） ─────────────────────── */

test('normalizeHex 接受 #RGB / #RRGGBB / 无井号，其余返回 null', () => {
  const env = setup()
  const { normalizeHex } = env.window.__DSH_PROJECT_COLOR_LABELS__
  assert.equal(normalizeHex('#abc'), '#aabbcc')
  assert.equal(normalizeHex('AABBCC'), '#aabbcc')
  assert.equal(normalizeHex('  #12Ff00 '), '#12ff00')
  assert.equal(normalizeHex('#12f'), '#1122ff')
  assert.equal(normalizeHex('abcdefg'), null)
  assert.equal(normalizeHex('#12345'), null)
  assert.equal(normalizeHex(12), null)
})

test('自定义颜色：命名保存 → 菜单里出现该条目并可直接上色', () => {
  const env = setup()
  const { group, projectRow, sessionRows } = makeGroup({ workspaceId: 'ws_1', sessions: ['sess_1'] })
  env.body.appendChild(group)

  const api = env.window.__DSH_PROJECT_COLOR_LABELS__
  const id = api.upsertCustom({ hex: '#123456', name: '品牌绿' })
  assert.equal(id, 'custom:' + id.slice('custom:'.length))

  const stored = JSON.parse(env.window.localStorage.getItem('dsh.project-color-labels.v1'))
  assert.deepEqual(stored.custom, [{ id, hex: '#123456', name: '品牌绿' }])

  const contribution = env.menus.find((menu) => menu.target === 'workspace')
  const children = contribution.resolve({ workspaceId: 'ws_1', path: '/tmp/demo' }, new AbortController().signal)[0]
    .children
  const custom = children.find((action) => action.id === `color.${id}`)
  assert.ok(custom, '自定义颜色应当出现在子菜单里')
  assert.equal(custom.label, '品牌绿')
  assert.equal(custom.separatorBefore, true)
  assert.deepEqual(custom.icon, { key: `pcl.color.${id}` })

  custom.run()
  assert.equal(projectRow.getAttribute('data-pcl-row'), id)
  assert.equal(
    projectRow.style.props['background-image'],
    'linear-gradient(rgba(18, 52, 86, 0.16), rgba(18, 52, 86, 0.16))',
  )
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #123456')
  assert.equal(sessionRows[0].getAttribute('data-pcl-row'), id)
  assert.equal(children.find((action) => action.id === `color.${id}`).label, '品牌绿')

  // 下次打开菜单时勾选落到自定义色上
  const reopened = contribution.resolve({ workspaceId: 'ws_1', path: '/tmp/demo' }, new AbortController().signal)[0]
    .children
  assert.equal(reopened.find((action) => action.id === `color.${id}`).label, '✓ 品牌绿')
})

test('同一个色值只留一条自定义色，改名不新增条目', () => {
  const env = setup()
  const api = env.window.__DSH_PROJECT_COLOR_LABELS__
  const first = api.upsertCustom({ hex: '#0f766e', name: '青' })
  const second = api.upsertCustom({ hex: '#0F766E', name: '深青' })
  assert.equal(first, second)
  assert.equal(api.custom().length, 1)
  assert.equal(api.custom()[0].name, '深青')
})

test('删除自定义色时，用着它的项目一并清掉（不留悬空引用）', () => {
  const env = setup()
  const { group, projectRow } = makeGroup({ workspaceId: 'ws_1' })
  env.body.appendChild(group)

  const api = env.window.__DSH_PROJECT_COLOR_LABELS__
  const id = api.upsertCustom({ hex: '#7c3aed', name: '紫' })
  api.set('ws_1', id, 'demo')
  assert.equal(projectRow.getAttribute('data-pcl-row'), id)

  api.removeCustom(id)
  assert.equal(api.custom().length, 0)
  assert.deepEqual(api.list(), {})
  assert.equal(projectRow.getAttribute('data-pcl-row'), null)
})

test('深色主题下自定义色实色不变、底色透明度换成 0.26', () => {
  const env = setup()
  const { group, projectRow } = makeGroup({ workspaceId: 'ws_1' })
  env.body.appendChild(group)

  const api = env.window.__DSH_PROJECT_COLOR_LABELS__
  const id = api.upsertCustom({ hex: '#22d3ee', name: '冰蓝' })
  api.set('ws_1', id, 'demo')
  env.body.setAttribute('data-ds-dark-theme', '')
  api.resync()

  assert.equal(
    projectRow.style.props['background-image'],
    'linear-gradient(rgba(34, 211, 238, 0.26), rgba(34, 211, 238, 0.26))',
  )
  assert.equal(projectRow.style.props['box-shadow'], 'inset 2px 0 0 #22d3ee')
})

test('脏的自定义色一律丢弃，指向不存在颜色的 assignment 也丢弃', () => {
  const dom = makeDocument()
  const window = makeWindow()
  window.store.set(
    'dsh.project-color-labels.v1',
    JSON.stringify({
      assignments: {
        good: { color: 'custom:abc123', title: 'ok' },
        dangling: { color: 'custom:missing1', title: 'gone' },
      },
      custom: [
        { id: 'custom:abc123', hex: '#123456', name: ' 保留 ' },
        { id: 'abc123', hex: '#123456', name: 'id 不合模式' },
        { id: 'custom:bad1', hex: 'not-a-color', name: '色值非法' },
        { id: 'custom:bad2', hex: '#123456', name: '   ' },
        { id: 'custom:abc123', hex: '#654321', name: '重复 id' },
        'oops',
      ],
    }),
  )
  const module = loadClient({ document: dom.document, window })
  makeCtx(module, { document: dom.document, window })

  const api = window.__DSH_PROJECT_COLOR_LABELS__
  assert.deepEqual(api.custom(), [{ id: 'custom:abc123', hex: '#123456', name: '保留' }])
  assert.deepEqual(Object.keys(api.list()), ['good'])
})

test('取色弹层注册进 shell.overlay，关闭时渲染 null，打开时带六进制与预览', () => {
  const env = setup()
  const slot = env.slots.find((entry) => entry.name === 'shell.overlay')
  assert.ok(slot, '应当注册 shell.overlay')
  assert.equal(slot.registration.declaration.id, 'project-color-labels.dialog')

  const api = env.window.__DSH_PROJECT_COLOR_LABELS__
  assert.equal(api.dialogOpen(), false)
  assert.equal(slot.registration.component(), null, '关闭时不渲染任何东西')

  api.openDialog('ws_1', 'demo')
  assert.equal(api.dialogOpen(), true)
  const tree = slot.registration.component()
  const json = JSON.stringify(tree)
  assert.match(json, /给「demo」选颜色/)
  assert.match(json, /保存并应用/)
  assert.match(json, /#0ea5e9/, '默认色值出现在输入框与预览里')
  assert.match(json, /rgba\(14, 165, 233, 0\.16\)/, '预览用真实底色公式')

  api.closeDialog()
  assert.equal(api.dialogOpen(), false)
  assert.equal(slot.registration.component(), null)
})

test('设置页能渲染自定义色列表与新建入口', () => {
  const env = setup()
  const section = env.slots.find((slot) => slot.name === 'settings.section')
  const api = env.window.__DSH_PROJECT_COLOR_LABELS__
  api.upsertCustom({ hex: '#ff7a00', name: '橙红' })

  const json = JSON.stringify(section.registration.component())
  assert.match(json, /自定义颜色/)
  assert.match(json, /橙红/)
  assert.match(json, /#ff7a00/)
  assert.match(json, /新建自定义颜色/)
  assert.match(json, /还没有给任何项目上色/)
})
