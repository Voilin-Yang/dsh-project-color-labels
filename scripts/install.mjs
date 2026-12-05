#!/usr/bin/env node
/**
 * 把本插件装进一个 DSH profile（默认 ~/.dsh/profiles/desktop）。
 *
 * 干三件事，都是可逆的：
 *   1. profile 的 package.json：dependencies 里加 `"dsh-project-color-labels": "link:<本目录>"`
 *   2. 同一个 package.json：dsh.profile.bundles 里加一行 `"dsh-project-color-labels"`
 *   3. node_modules/ 下建一个指向本目录的软链（这样 profile 能 resolve 到这个包）
 *
 * 默认 **只打印计划、不写盘**（dry run）。确认无误后加 --apply 才真写，写前自动备份。
 *
 *   node scripts/install.mjs                 # 看要改什么
 *   node scripts/install.mjs --apply         # 真装
 *   node scripts/install.mjs --apply --profile ~/.dsh/profiles/other
 *   node scripts/install.mjs --remove --apply   # 卸载（只摘这一层，不动依赖目录与会话数据）
 */

import {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  symlinkSync,
  unlinkSync,
  lstatSync,
  mkdirSync,
  realpathSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_NAME = 'dsh-project-color-labels'

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const value = (name, fallback) => {
  const index = argv.indexOf(name)
  if (index === -1) return fallback
  const next = argv[index + 1]
  return next && !next.startsWith('--') ? next : fallback
}

if (flag('--help') || flag('-h')) {
  console.log(`用法：node scripts/install.mjs [--profile <dir>] [--apply] [--remove]

  --profile <dir>  目标 profile 目录（默认 $DSH_PROFILE_DIR，否则 ~/.dsh/profiles/desktop）
  --apply          真的写盘（默认只打印计划）
  --remove         反向操作：从 profile 里摘掉本插件
`)
  process.exit(0)
}

const apply = flag('--apply')
const remove = flag('--remove')
const profileDir = resolve(
  value('--profile', process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh', 'profiles', 'desktop')),
)
const manifestPath = join(profileDir, 'package.json')

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

if (!existsSync(manifestPath)) {
  fail(`找不到 ${manifestPath}\n  这不是一个 DSH profile 目录；用 --profile 指到正确的 profile。`)
}

const raw = readFileSync(manifestPath, 'utf8')
let manifest
try {
  manifest = JSON.parse(raw)
} catch (error) {
  fail(`${manifestPath} 不是合法 JSON：${error.message}`)
}

const next = JSON.parse(raw)
next.dependencies ??= {}
next.dsh ??= {}
next.dsh.profile ??= {}
next.dsh.profile.bundles ??= []

const wanted = `link:${PLUGIN_DIR}`
const hasDep = Object.prototype.hasOwnProperty.call(next.dependencies, PLUGIN_NAME)
const bundleIndex = next.dsh.profile.bundles.indexOf(PLUGIN_NAME)

const linkPath = join(profileDir, 'node_modules', PLUGIN_NAME)
const linkExists = existsSync(linkPath)
const linkIsOurs =
  linkExists &&
  (() => {
    try {
      return realpathSync(linkPath) === realpathSync(PLUGIN_DIR)
    } catch {
      return false
    }
  })()

const actions = []

if (remove) {
  if (hasDep) {
    actions.push(`dependencies 里删掉 ${PLUGIN_NAME}（原值 ${JSON.stringify(next.dependencies[PLUGIN_NAME])}）`)
    delete next.dependencies[PLUGIN_NAME]
  }
  if (bundleIndex !== -1) {
    actions.push(`dsh.profile.bundles 里删掉 ${PLUGIN_NAME}（第 ${bundleIndex + 1} 项）`)
    next.dsh.profile.bundles.splice(bundleIndex, 1)
  }
  if (linkExists) actions.push(`删掉软链 ${linkPath}`)
} else {
  if (!hasDep || next.dependencies[PLUGIN_NAME] !== wanted) {
    actions.push(
      hasDep
        ? `dependencies.${PLUGIN_NAME}：${JSON.stringify(next.dependencies[PLUGIN_NAME])} → ${JSON.stringify(wanted)}`
        : `dependencies 里新增 ${PLUGIN_NAME}: ${JSON.stringify(wanted)}`,
    )
    next.dependencies[PLUGIN_NAME] = wanted
  }
  if (bundleIndex === -1) {
    actions.push(`dsh.profile.bundles 末尾新增 ${PLUGIN_NAME}`)
    next.dsh.profile.bundles.push(PLUGIN_NAME)
  }
  if (!linkIsOurs) {
    actions.push(`在 ${linkPath} 建软链 → ${PLUGIN_DIR}`)
  }
}

console.log(`profile: ${profileDir}`)
console.log(`插件目录: ${PLUGIN_DIR}`)

if (actions.length === 0) {
  console.log(`\n✓ 已经是目标状态，不需要改动（${remove ? '已卸载' : '已安装'}）。`)
} else {
  console.log(`\n将要做：`)
  for (const action of actions) console.log(`  · ${action}`)
}

if (!apply) {
  if (actions.length > 0) {
    console.log(`\n这是 dry run，什么都没写。确认后加 --apply 真执行。`)
  }
  process.exit(0)
}

if (actions.length === 0) process.exit(0)

// ── 写盘：先备份，再改，失败就还原 ────────────────────────────────
const stamp = new Date()
  .toISOString()
  .replace(/[-:]/g, '')
  .replace(/\..+$/, '')
  .replace('T', '-')
let backupPath = `${manifestPath}.bak-pcl-${stamp}`
for (let n = 2; existsSync(backupPath); n += 1) backupPath = `${manifestPath}.bak-pcl-${stamp}-${n}`
copyFileSync(manifestPath, backupPath)
console.log(`\n备份: ${backupPath}`)

try {
  writeFileSync(manifestPath, `${JSON.stringify(next, null, 2)}\n`)

  if (remove) {
    if (linkExists) unlinkSync(linkPath)
  } else if (!linkIsOurs) {
    if (linkExists) {
      const stat = lstatSync(linkPath)
      if (!stat.isSymbolicLink()) {
        fail(`${linkPath} 已存在且不是软链，先手动移走它。`)
      }
      unlinkSync(linkPath)
    }
    mkdirSync(dirname(linkPath), { recursive: true })
    symlinkSync(PLUGIN_DIR, linkPath, 'dir')
  }
} catch (error) {
  copyFileSync(backupPath, manifestPath)
  fail(`写入失败，已从备份还原 package.json：${error.message}`)
}

console.log(`\n✓ 完成${remove ? '卸载' : '安装'}。`)
if (!remove) {
  console.log(`
下一步：重启 DSH 才会加载（客户端 bundle 在启动时按内容哈希收集）。

  重启后：侧边栏右键任一项目 →「颜色标签」→ 选色；
  项目展开时，项目行与它下面所有对话行会共用同一底色。

要撤销：node scripts/install.mjs --remove --apply
（只摘掉 bundles 里的那一行与软链，不动你的会话数据。）`)
}
