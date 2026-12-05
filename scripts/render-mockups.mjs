#!/usr/bin/env node
/**
 * 生成 README 用的示意图（不是真实应用截图）。
 *
 * 按 DSH 侧边栏真实的 DOM 结构与设计令牌（行高 32px、行间距 2px、
 * background-image 叠加底色、项目行左侧 2px 实色边条）渲染 HTML，
 * 再用本机 Chrome 无头模式截图，保证与插件实际效果一致且可复现。
 *
 * 用法：node scripts/render-mockups.mjs [--out docs/assets]
 * 需要本机装有 Google Chrome；只读本地文件，不联网。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

/** 与 client.js 的 PALETTE 一致：浅色偏深、深色偏亮。 */
const PALETTE = [
  { id: 'rose', zh: '玫红', light: '#e11d48', dark: '#fb7185' },
  { id: 'orange', zh: '橙', light: '#ea580c', dark: '#fb923c' },
  { id: 'amber', zh: '黄', light: '#d97706', dark: '#fbbf24' },
  { id: 'lime', zh: '青柠', light: '#65a30d', dark: '#a3e635' },
  { id: 'teal', zh: '青绿', light: '#0d9488', dark: '#2dd4bf' },
  { id: 'sky', zh: '天蓝', light: '#0284c7', dark: '#38bdf8' },
  { id: 'violet', zh: '紫', light: '#7c3aed', dark: '#a78bfa' },
  { id: 'slate', zh: '石板灰', light: '#475569', dark: '#94a3b8' },
]

const THEMES = {
  light: {
    bg: '#ffffff',
    text: '#0f1115',
    sub: '#61666b',
    faint: '#8b9096',
    hover: 'rgba(38, 49, 72, 0.06)',
    active: 'rgba(38, 49, 72, 0.10)',
    line: 'rgba(0, 0, 0, 0.08)',
    card: '#ffffff',
    cardLine: 'rgba(0, 0, 0, 0.10)',
    shadow: '0 12px 32px rgba(15, 17, 21, 0.16)',
    alpha: 0.16,
  },
  dark: {
    bg: '#151517',
    text: '#e7e8ea',
    sub: '#a1a6ab',
    faint: '#7b8085',
    hover: 'rgba(255, 255, 255, 0.06)',
    active: 'rgba(255, 255, 255, 0.10)',
    line: 'rgba(255, 255, 255, 0.08)',
    card: '#232324',
    cardLine: 'rgba(255, 255, 255, 0.12)',
    shadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
    alpha: 0.26,
  },
}

const hexToRgb = (hex) => {
  const v = Number.parseInt(hex.slice(1), 16)
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 }
}

const solidOf = (entry, theme) => (theme === 'dark' ? entry.dark : entry.light)
const tintOf = (entry, theme) => {
  const { r, g, b } = hexToRgb(solidOf(entry, theme))
  return `rgba(${r}, ${g}, ${b}, ${THEMES[theme].alpha})`
}

const PROJECTS = [
  {
    color: 'teal',
    name: 'deepseek-harness',
    expanded: true,
    sessions: ['侧边栏颜色标签插件', '恢复项目分组显示', '插件加载失败的排查'],
  },
  {
    color: 'violet',
    name: 'dsh-notes',
    expanded: true,
    selected: 0,
    sessions: ['设计令牌速查表', '把截图换成示意图'],
  },
  { color: 'slate', name: 'blog-engine', expanded: false, sessions: [] },
  {
    color: 'rose',
    name: 'child_words',
    expanded: true,
    hover: 1,
    sessions: ['词汇卡片的配色', '导出成 PDF'],
  },
]

const ICON = {
  chevron: (open) => `<svg viewBox="0 0 16 16" class="chev${open ? ' open' : ''}" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  folder: `<svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><path d="M1.75 4.5A1.75 1.75 0 013.5 2.75h2.2c.46 0 .9.18 1.24.5l.8.75h4.76a1.75 1.75 0 011.75 1.75v5.5a1.75 1.75 0 01-1.75 1.75h-9a1.75 1.75 0 01-1.75-1.75z" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>`,
  chat: `<svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><path d="M2.75 3.5h10.5v7.25H7.9l-2.6 2.2v-2.2H2.75z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`,
  dots: `<svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><circle cx="3.6" cy="8" r="1.15" fill="currentColor"/><circle cx="8" cy="8" r="1.15" fill="currentColor"/><circle cx="12.4" cy="8" r="1.15" fill="currentColor"/></svg>`,
  plus: `<svg viewBox="0 0 16 16" class="ico" aria-hidden="true"><path d="M8 3.4v9.2M3.4 8h9.2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,
}

function rows(theme) {
  return PROJECTS.map((project) => {
    const entry = PALETTE.find((p) => p.id === project.color)
    const solid = solidOf(entry, theme)
    const tint = tintOf(entry, theme)
    const style = `--solid:${solid};--tint:${tint}`
    const projectRow = `
      <div class="projectRow has-tint" style="${style}">
        ${ICON.chevron(project.expanded)}
        ${ICON.folder}
        <span class="name">${project.name}</span>
        <span class="row-actions">${ICON.dots}${ICON.plus}</span>
      </div>`
    const sessions = project.expanded
      ? project.sessions
          .map((title, index) => {
            const state = project.selected === index ? ' selected' : project.hover === index ? ' hover' : ''
            return `<div class="sessionRow has-tint${state}" style="${style}">${ICON.chat}<span class="name">${title}</span></div>`
          })
          .join('\n')
      : ''
    return `<div class="groupSection">${projectRow}${sessions}</div>`
  }).join('\n')
}

function menuAction(label, { dot, chevron, danger, separator, checked } = {}) {
  const lead = dot
    ? `<span class="dot" style="background:${dot.color};${dot.color === 'transparent' ? 'border:1px solid ' + dot.border : ''}"></span>`
    : '<span class="dot-slot"></span>'
  return `<div class="menuItem${danger ? ' danger' : ''}${separator ? ' sep' : ''}">
      ${lead}<span class="menuLabel">${label}</span>
      ${checked ? '<span class="checkmark">✓</span>' : ''}
      ${chevron ? ICON.chevron(true) : ''}
    </div>`
}

function dialogLayer(theme) {
  const t = THEMES[theme]
  const solid = '#0d9488'
  const tint = `rgba(13, 148, 136, ${t.alpha})`
  const row = (indent, label) => `
    <div style="display:flex;align-items:center;gap:8px;height:30px;padding:0 8px 0 ${indent}px;border-radius:6px;
      background-image:linear-gradient(${tint},${tint});${indent === 8 ? `box-shadow:inset 2px 0 0 ${solid};` : ''}">
      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${label}</span>
    </div>`
  return `
  <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.45)">
    <div style="width:340px;border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:12px;
      background:${t.card};color:${t.text};border:1px solid ${t.cardLine};box-shadow:${t.shadow}">
      <div style="font-size:14px;font-weight:600">给「deepseek-harness」选颜色</div>
      <div style="display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:10px;border:1px solid ${t.line}">
        ${row(8, 'deepseek-harness')}
        ${row(26, '侧边栏颜色标签插件')}
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <div style="width:40px;height:32px;border-radius:8px;background:${solid};border:1px solid ${t.cardLine}"></div>
        <div style="flex:1 1 auto;padding:5px 8px;border-radius:8px;border:1px solid ${t.cardLine};
          font-family:ui-monospace, SFMono-Regular, monospace">#0d9488</div>
        <span style="font-size:12px;opacity:.55">调色盘</span>
      </div>
      <div style="display:flex;gap:6px">
        ${['#0d9488', '#7c3aed', '#e11d48', '#f59e0b']
          .map((color) => `<span style="width:22px;height:22px;border-radius:999px;background:${color};border:1px solid ${t.cardLine}"></span>`)
          .join('')}
      </div>
      <div style="display:flex;flex-direction:column;gap:4px">
        <span style="font-size:12px;opacity:.7">名称（保存后可在菜单里直接复用）</span>
        <div style="padding:5px 8px;border-radius:8px;border:1px solid ${t.cardLine}">品牌绿</div>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:8px">
        <span style="font-size:12px;padding:5px 12px;border-radius:8px;border:1px solid ${t.cardLine}">取消</span>
        <span style="font-size:12px;padding:5px 12px;border-radius:8px;background:${solid};color:#fff;font-weight:500">保存并应用</span>
      </div>
    </div>
  </div>`
}

function page({ theme, menu = false, dialog = false, size }) {
  const t = THEMES[theme]
  const submenu = PALETTE.map((entry) =>
    menuAction(entry.zh, { dot: { color: solidOf(entry, theme) }, checked: entry.id === 'rose' }),
  ).join('')
  const menuPanel = menu
    ? `<div class="contextMenu" style="left:150px;top:96px">
        ${menuAction('重命名')}
        ${menuAction('复制路径')}
        <div class="menuItem open">
          <span class="dot-slot"></span><span class="menuLabel">颜色标签</span>${ICON.chevron(true)}
        </div>
        ${menuAction('归档对话', { separator: true })}
        ${menuAction('删除项目', { danger: true })}
      </div>
      <div class="contextMenu sub" style="left:326px;top:126px">
        ${submenu}
        ${menuAction('无', { dot: { color: 'transparent', border: 'rgba(127,127,127,.6)' }, separator: true })}
      </div>`
    : ''

  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>mockup</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; background: ${t.bg}; }
  body {
    width: ${size.width}px; height: ${size.height}px; overflow: hidden;
    font: 13px/1.4 -apple-system, "SF Pro Text", "Helvetica Neue", "PingFang SC", sans-serif;
    color: ${t.text}; -webkit-font-smoothing: antialiased;
  }
  .app { display: flex; height: 100%; }
  .sidebar { width: 320px; border-right: 1px solid ${t.line}; padding: 10px 0 0; position: relative; }
  .sidebarHead { display: flex; align-items: center; justify-content: space-between; padding: 0 14px 8px; }
  .sidebarHead .title { font-size: 11px; letter-spacing: .06em; text-transform: uppercase; color: ${t.faint}; }
  .groupSection { padding: 0 6px; }
  .groupSection + .groupSection { margin-top: 2px; }
  .projectRow, .sessionRow {
    display: flex; align-items: center; gap: 6px; height: 32px; border-radius: 6px;
    padding: 0 8px; position: relative; color: ${t.text};
  }
  .groupSection > * + * { margin-top: 2px; }
  .has-tint { background-image: linear-gradient(var(--tint), var(--tint)); }
  .projectRow.has-tint { box-shadow: inset 2px 0 0 var(--solid); }
  .projectRow { font-weight: 500; }
  .projectRow .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sessionRow { padding-left: 26px; color: ${t.sub}; font-weight: 400; }
  .sessionRow .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sessionRow.selected { background-color: ${t.active}; color: ${t.text}; }
  .sessionRow.hover { background-color: ${t.hover}; }
  .chev { width: 14px; height: 14px; flex: none; color: ${t.faint}; transition: none; }
  .chev.open { transform: rotate(90deg); }
  .ico { width: 15px; height: 15px; flex: none; opacity: .75; }
  .row-actions { display: flex; gap: 4px; color: ${t.faint}; }
  .canvas { flex: 1; }
  .contextMenu {
    position: absolute; min-width: 172px; padding: 5px; border-radius: 10px;
    background: ${t.card}; border: 1px solid ${t.cardLine}; box-shadow: ${t.shadow};
  }
  .contextMenu.sub { min-width: 138px; }
  .menuItem { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 8px; border-radius: 6px; }
  .menuItem.open, .menuItem:hover { background: ${t.hover}; }
  .menuItem.danger .menuLabel { color: #e5484d; }
  .menuItem.sep { position: relative; margin-top: 9px; }
  .menuItem.sep::before {
    content: ""; position: absolute; left: 6px; right: 6px; top: -5px; height: 1px; background: ${t.line};
  }
  .menuLabel { flex: 1; }
  .menuItem .chev { width: 13px; height: 13px; }
  .dot-slot, .dot { width: 10px; height: 10px; flex: none; border-radius: 50%; }
  .dot-slot { opacity: 0; }
  .checkmark { color: ${t.sub}; font-size: 11px; width: 10px; }
</style></head>
<body><div class="app">
  <div class="sidebar">
    <div class="sidebarHead"><span class="title">工作区</span>${ICON.plus}</div>
    ${rows(theme)}
    ${menuPanel}
  </div>
  ${menu || dialog ? '<div class="canvas"></div>' : ''}
  ${dialog ? dialogLayer(theme) : ''}
</div></body></html>`
}

/* ───────────────────────── 渲染 ───────────────────────── */

const args = process.argv.slice(2)
const outFlag = args.indexOf('--out')
const OUT = outFlag >= 0 ? resolve(args[outFlag + 1]) : join(ROOT, 'docs', 'assets')

const chrome = CHROME_CANDIDATES.find((p) => existsSync(p))
if (!chrome) {
  console.error('没找到 Chrome / Edge，无法渲染示意图。')
  process.exit(1)
}

mkdirSync(OUT, { recursive: true })
const work = join(tmpdir(), 'dsh-pcl-mockups')
mkdirSync(work, { recursive: true })

const jobs = [
  { name: 'sidebar-light', theme: 'light', menu: false, size: { width: 320, height: 420 } },
  { name: 'sidebar-dark', theme: 'dark', menu: false, size: { width: 320, height: 420 } },
  { name: 'context-menu', theme: 'dark', menu: true, size: { width: 560, height: 420 } },
  { name: 'color-dialog', theme: 'dark', dialog: true, size: { width: 560, height: 420 } },
]

for (const job of jobs) {
  const html = page(job)
  const htmlPath = join(work, `${job.name}.html`)
  const pngPath = join(OUT, `${job.name}.png`)
  writeFileSync(htmlPath, html)
  const result = spawnSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      '--user-data-dir=' + join(work, 'profile'),
      '--force-device-scale-factor=2',
      `--window-size=${job.size.width},${job.size.height}`,
      `--screenshot=${pngPath}`,
      `file://${htmlPath}`,
    ],
    { stdio: 'ignore' },
  )
  if (result.status !== 0) {
    console.error(`渲染失败：${job.name}`)
    process.exit(1)
  }
  console.log(`✓ ${pngPath}`)
}
