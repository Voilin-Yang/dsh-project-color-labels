/**
 * dsh-project-color-labels —— 宿主半边。
 *
 * 这个插件的全部行为都在浏览器里：右键菜单贡献 + 一段注入的样式表。
 * 宿主侧只需要存在一个可加载的插件行，因此这里保持最小、且不 import 任何 DSH 包：
 *
 *   - `inject` 为空数组，apply 立刻执行（任何服务都不等），不存在
 *     "依赖解析不到 ⇒ 模块求值即抛 ⇒ fiber FAILED" 的路径；
 *   - apply 不做事，也就不可能在宿主启动阶段拖垮 DSH；
 *   - 颜色数据存在浏览器 localStorage 里（每个浏览器各自一份），宿主天然无状态。
 */

export const name = 'dsh-project-color-labels'

export const inject = []

export function apply() {}
