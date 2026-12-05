# dsh-project-color-labels

Color labels for workspace projects in the [DeepSeek Harness](https://github.com/deepseek-ai) sidebar. Once a project gets a color, its row **and every conversation row under it** share the same tint, so you can tell at a glance which conversations belong to which project.

Zero dependencies, zero build step, no network requests, and it never touches your session or workspace data — colors live in your browser's `localStorage`.

```text
▍ rose   deepseek-harness            ← project row: 2px solid bar on the left + light tint
   ▍ session · refactor sidebar grouping   ← conversation rows under it: same tint
   ▍ session · fix toast not dismissing
▍ sky    dsh-video-skin
   ▍ session · boot animation length
```

## What it looks like

> These three images are **illustrations**, not app screenshots — they are rendered with the same row metrics (32px height, 2px gap) and design tokens the plugin targets, including the real tint and left bar. Regenerate with `node scripts/render-mockups.mjs`.

| Light | Dark |
| --- | --- |
| ![Light theme: four projects with their own color labels](docs/assets/sidebar-light.png) | ![Dark theme: four projects with their own color labels](docs/assets/sidebar-dark.png) |

Right-click a project → `Color label`; each entry carries its own dot, the checked one is the current color, and `None` clears it:

![The Color label submenu in the context menu](docs/assets/context-menu.png)

Custom color — palette, hex field, naming, and a live preview of the resulting rows:

![The custom color dialog](docs/assets/color-dialog.png)

## Features

- **Right-click to label** — right-click a project (or any conversation under it) → `Color label` → pick a color; each entry shows a matching color dot.
- **Whole-group tinting** — the project row and all of its conversation rows (including the "expand N sessions" button) share one tint; the project row also gets a 2px solid left bar.
- **8 colors**, each with a light-theme and a dark-theme solid value plus a tint alpha; switching theme re-computes immediately.
- **Custom colors** — `Custom color…` opens a picker with the system palette, a hex field and a live preview of the real row styling; name it to save it as a reusable swatch. Identical hex values are deduplicated, so renaming never creates duplicates.
- **Non-destructive** — the tint is applied as a `background-image` gradient, layered over the existing `background-color`, so selection and hover highlights still show through.
- **Settings overview** — Settings → "Project color labels" lists every labeled project with per-row recolor / clear and a "Clear all".
- **Cross-tab sync** via the `storage` event.
- **Survives re-renders** — a `MutationObserver` (60 ms throttle) repaints after the sidebar remounts rows.

## Install

Requires a DSH build whose sidebar is rendered by the bundled `dsh-client-ui-workspace` (any current desktop/web build). Node ≥ 22 is only needed for the install script and tests.

### Script (recommended)

```bash
git clone <this repo> dsh-project-color-labels
cd dsh-project-color-labels

node scripts/install.mjs              # dry run: prints the plan, writes nothing
node scripts/install.mjs --apply      # writes, after backing up the profile's package.json
```

The target profile defaults to `$DSH_PROFILE_DIR`, else `~/.dsh/profiles/desktop`. Use `--profile <dir>` for anything else.

### Manual

```bash
PROFILE=~/.dsh/profiles/desktop
ln -sfn /path/to/dsh-project-color-labels "$PROFILE/node_modules/dsh-project-color-labels"
```

Then in `$PROFILE/package.json`:

```jsonc
{
  "dependencies": {
    "dsh-project-color-labels": "link:/path/to/dsh-project-color-labels"
  },
  "dsh": {
    "profile": {
      "bundles": [
        // …existing bundles…
        "dsh-project-color-labels"
      ]
    }
  }
}
```

### A restart is required

The client bundle is collected and content-hashed at host startup. **Reloading the page is not enough — quit and reopen DSH.**

Verify: right-click a project in the sidebar → `Color label →` should appear with eight colored dots.

## Usage

| Task | How |
| --- | --- |
| Label a project | Right-click the project row → `Color label` → pick a color |
| Label via a conversation | Right-click any conversation under it → `Color label` (applies to its project) |
| Change color | Pick another color |
| Remove color | `Color label → Clear color` (disabled when no color is set) |
| Custom color | `Color label → Custom color…` → pick / type `#RRGGBB` → name it → `Save and apply` |
| Reuse a saved color | Click it in the menu (listed under the presets, current one marked `✓ `) |
| Manage custom colors | Settings → "Project color labels" → "Custom colors": delete, or `New custom color…` |

The active color is marked with a `✓ ` prefix (the host menu has no `checked` field).

## Data

`localStorage['dsh.project-color-labels.v1']`:

```json
{
  "assignments": { "<workspaceId>": { "color": "teal", "title": "deepseek-harness", "at": 1764894000000 } },
  "custom": [{ "id": "custom:mxaots9n1", "name": "Brand green", "hex": "#0d9488" }]
}
```

`color` is either a preset id or the id of an entry in `custom`.

Nothing is written to workspaces, sessions, or the profile. Values are validated on read (color must exist in the palette, ids must be non-empty, entries must be objects); malformed data is dropped instead of breaking the UI.

## Known limits

- Depends on exactly three DOM hooks: `[data-row-key="workspace:<id>"]`, `[data-row-key="session:<id>"]`, `[data-row-key^="overflow:"]` — the same data the host uses to render its own context menu.
- Ownership is resolved by **document order**, not by nesting depth, so extra animation wrappers around the rows do not break it.
- No `:has()` or injected `<style>`; styles are written inline on the row elements.
- Flat list mode (sidebar without project grouping) has no project rows, hence nothing to tint.
- Colors are per browser: they do not sync across devices.
- If a future host build renames the `data-row-key` scheme, the plugin degrades to "menu works, colors never paint"; picking a color then shows "Saved … but no matching row was found in the sidebar".

## Troubleshooting

**No "Color label" entry** — the plugin is not loaded: check `dsh.profile.bundles` in the profile's `package.json`, the `node_modules/dsh-project-color-labels` symlink, and remember to fully restart the app.

**Menu works, no color** — the toast tells you which case you are in: "Labeled …" means it painted; "Saved … but no matching row was found in the sidebar" means the state was stored but no `data-row-key` rows exist, i.e. the host DOM contract changed. Compare `docs/DETAIL.md` against the current host sources and adjust `KEY_PREFIX` / selectors in `client.js`.

**Console helpers**

```js
window.__DSH_PROJECT_COLOR_LABELS__.list()
window.__DSH_PROJECT_COLOR_LABELS__.resync()
window.__DSH_PROJECT_COLOR_LABELS__.set('ws_xxx', 'violet')
window.__DSH_PROJECT_COLOR_LABELS__.clearAll()
window.__DSH_PROJECT_COLOR_LABELS__.custom()          // saved custom colors
window.__DSH_PROJECT_COLOR_LABELS__.upsertCustom({ hex: '#0f766e', name: 'Deep teal' })
window.__DSH_PROJECT_COLOR_LABELS__.openDialog('ws_xxx', 'demo')
```

## Uninstall

```bash
node scripts/install.mjs --remove --apply
```

Or manually remove the bundle line, the dependency entry, and the symlink, then restart DSH.

## Development

```bash
npm test        # node --test tests/client.test.mjs
npm run check   # syntax check + tests
```

Tests run `client.js` against a fake DOM / React / localStorage, covering the menu tree and its check mark, the keyed icon slot contract (`options.key`, not `id`), storage round-trip and dirty-data filtering, document-order ownership (including three wrapper layers and nested projects), inline style values, theme recomputation, session → project reverse lookup, the settings page, and cross-tab sync.

```
dsh-project-color-labels/
├── package.json          # dsh.bundle.patch + dsh.client (platform: web, immediately)
├── cordis.patch.yml      # inserts one plugin row into the composition tree
├── index.js              # host half: name / inject=[] / empty apply
├── client.js             # the plugin: context menu + inline styles + settings card
├── scripts/install.mjs   # install / uninstall into a profile (dry run by default)
├── docs/DETAIL.md        # design notes and every trade-off
└── tests/client.test.mjs # node --test, no browser needed
```

## License

[MIT](LICENSE)
