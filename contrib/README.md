# 上架社区插件市场

DSH 没有官方插件目录：`official: true` 只用于随应用发布的 `@deepseek-ai/*` 组合包。第三方插件能被"搜到并一键装"的方式是社区索引，其中覆盖最广的是 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)——它生成的索引同时供 [dshmarket](https://github.com/dsh-market/dsh-market) 市场使用。

## 提交步骤

1. Fork `awesome-dsh-plugin/awesome-dsh-plugin`。
2. 把本目录的 `awesome-dsh-plugin-entry.yml` 复制为 `data/plugins/Voilin-Yang__dsh-project-color-labels.yml`（文件名必须由仓库 URL 推出：`owner__repo.yml`）。
3. 不要写注释、不要手改 README（README 由脚本从数据生成）。
4. 提 PR，一个 PR 一条。

## 自动检查项（本地已满足）

| 要求 | 状态 |
| --- | --- |
| `package.json` 声明 `dsh.bundle` | ✅ `dsh.bundle.patch: ./cordis.patch.yml` |
| 仓库根有 `cordis.patch.yml` | ✅ |
| 真实可运行代码，非占位 | ✅ 760+ 行客户端实现 + 15 条测试 |
| 仓库创建满 1 天 | ⏳ 仓库创建于 2026-12-05T17:07Z，**2026-12-06T17:07Z（北京时间 12-07 01:07）之后**才过检查 |
| 仓库带 `dsh-plugin` topic | ⏳ 需在仓库 Settings → Topics 手动添加 |
| `description` 属实、无营销词 | ✅ 只描述行为 |
| `category` 取合法值 | ✅ `ui` |

## 另一条路：自建索引源

不依赖任何列表，把索引 JSON 放到 GitHub Pages 或任意静态主机，用户在「插件 → 发现 → 添加索引源」里填 URL 即可浏览安装。DSH 的索引生成器要求仓库 `package.json` 不含 `"private": true`（本仓库已满足）。

## 注意

- `icon` 必须是 GitHub 托管的**位图**（png/jpg/webp），矢量不接受；本仓库的 `assets/icon-180.png` 即为此用途。
- 列表明确"收录 ≠ 背书"，维护者会读代码核对描述准确性。
