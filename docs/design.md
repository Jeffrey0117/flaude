# Flaude: design notes

2026-12-13. The brief: Omarchy's look and way of working, the CLI's ASCII aesthetic, light and
dark, pictures pasted into the line, a list of every conversation, tiling. One go.

## What

The page is a tiled workspace. Each tile is one conversation: its own claude process, its own line to
type in, its own turns and baggage. A browser page never receives the Super key, so **Alt stands in
for Super**. Nothing is dragged; the layout is worked out from the order of the tiles.

- **Tiles.** A new tile is a chat (lean). A tile can also be work in a folder, or a past conversation
  opened again. Closing a tile closes nothing but the tile: the conversation stays in the list. Each
  tile has a colour of its own (slots step round the colour wheel by the golden angle)
  and a label on its bottom edge with its name and place ("2/3"), filled in
  when focused.
- **Layout.** Dwindle, as Hyprland's default: the first tile takes half, the rest keep halving what
  is left, side by side when the remaining area is wider than tall, stacked otherwise. Under 700 px
  wide, or with Alt+M, only the focused tile shows.
- **The list (Alt+U).** Every session as a chat list: a round face in the conversation's colour with
  the name's first letter, the name, under it how its answer begins (`正在輸入…` at work, `你：…` when
  said and not yet answered), a dot and how long ago for an unread answer. Order: unread, at work,
  open, closed, then other Claude Code sessions on this machine. Beside it the chosen one's last
  exchange and a line to say the next thing without opening it.
- **Unread.** An answer is unread when its turn ends while its tile is not the focused one of a
  visible page. Read by: focusing its tile, saying the next thing, or marking it. Kept in
  `workspace.json`, so it outlasts a restart.
- **Pictures.** Ctrl+V of a picture in any line stands there as `[圖1]` with a small preview, and goes
  to claude with the sentence as a base64 `image` content block ahead of the text (verified against
  claude 2.1.346 in a lean chat and a full conversation; the lean tool list needs nothing more).
  png/jpeg/gif/webp, 5 MB each, 8 a sentence, checked at the HTTP boundary by type and first bytes.
  Kept in memory for the thread's previews only; never written to disk.
- **Look.** One aesthetic: monospace, thin frames with the title set into the frame, box-drawing
  rules, a quiet key line at the foot. Palettes named after Omarchy's themes, dark and light; the
  default follows the OS; Alt+T opens the theme menu; the choice is remembered. Reply typography
  carries over. Themes, wallpapers and the bar are folders and files a person can add to: see
  "Themes, wallpapers, the bar" below.
- **Workspaces.** Nine, as in Hyprland; each has its own tiles, focus and fullscreen. Only occupied
  ones exist (`spaces`), plus the one in front. The bar at the top shows them (see Top bar), with
  a dot where an answer is unread (green) or a conversation is at work (yellow). Opening a conversation that is already a tile goes to its
  workspace. Every tile stays in the page whatever workspace is in front, so streams and typed text
  are not lost. Closing the last tile leaves the workspace empty (a hint, no tile); a fresh chat
  is opened only when nothing is open anywhere. Pure rules: `public/spaces.js`.
  There is no key for "tile n" any more: arrows reach any tile in two presses.
- **Top bar.** One line, laid out as Omarchy's bar (`shell/plugins/bar`, default `shell.json`):
  workspaces at the left, the clock in the middle (`週日 14:05`), status at the right (codex / agy
  state, palette name), no background. As in its `Workspaces.qml`: one to five are always shown, an
  unoccupied one at half strength, further ones only when they hold something; the workspace being
  looked at shows its layout glyph in place of its number (a square tiles, a circle scrolls) and a
  click on it changes the layout; a click on another goes there. Dots as before. The foot keeps the
  key hints and the notice.
- **Layouts.** Each workspace is `tiling` (dwindle) or `scroll` (Hyprland's scrolling layout):
  full-height columns in a row, `cols` (1, 2 or 3; 2 to begin with) to a screen. The row slides only
  as far as it takes to bring the focused column into view (`firstFor`); where it has slid to is the
  page's own and is worked out again after a reload. Fewer tiles than `cols` share the whole width
  (Hyprland would leave the rest empty; a lone conversation in half a page reads worse). A column off
  the screen stays laid out (`off`: out of sight and out of reach, not `hidden`), so an answer keeps
  streaming into it; the server counts an answer read only in the focused tile of the workspace in
  front, so one that ends off the screen is unread. Alt+M and the narrow page show the focused tile
  alone in either layout. The slide is a 0.22 s transition, none under reduced motion.
  `modes: { [n]: { layout, cols } }` is kept beside `spaces`, only where it differs from the usual,
  so an empty workspace remembers too. Rules: `public/layout.js` (`columns`, `firstFor`, `arrange`),
  `public/spaces.js` (`modeOf`, `withMode`, `bar`).
  Alt+H J K L no longer move the focus: Alt+L is the layout, as Super+L is in Omarchy, which has no
  letter keys for directions either. Alt+D is Chrome's address bar unless the page takes the key
  first; the page does (`preventDefault`), which Chrome honours for keys it does not reserve.
- **Type.** Two faces are vendored as woff2 (JetBrains Mono, the default, and IBM Plex Mono; four
  weights each, 556 KB together, SIL OFL), so Latin looks the same on any machine. Chinese comes
  from the machine: Sarasa Mono TC, Noto Sans TC, PingFang TC, Microsoft JhengHei UI, in that
  order. No Chinese face is vendored: tried LXGW WenKai Mono TC next to Noto Sans TC
  (`type-cjk-compare.png`): it is 15 MB a weight, has no bold (the blue lead sentence and bold
  lead-ins go faint), and its brush strokes fight the terminal look; Noto Sans TC ships with
  Windows 11 and has real weights. Every size is `calc(N * var(--z))`; the panel (Alt+Y,
  `public/type.js`, rules in `public/fonts.js`) sets `--mono` and `--z` live: ↑↓ face (vendored
  ones and installed ones found by measuring), ←→ size 11 to 20 px, 0 default (15), Enter keeps
  (localStorage `flaude.type`), Esc restores. Ligatures are off (`=>` stays two letters); code is
  set at line-height 1.32 so box-drawing letters meet; `text-autospace` gives Chinese next to
  Latin its gap.
- **codex / agy.** One set of columns, showing the focused tile's answers; one run at a time over the
  whole page; Alt+O folds them away.

## Keys

| Key | Does | Omarchy |
|---|---|---|
| Alt+Enter | new chat tile | Super+Return |
| Alt+Shift+Enter | the project picker: Enter opens a work tile in that project's folder | |
| Alt+G | take this chat to work ("帶去做事"): pick a project, the chat's handoff becomes the first sentence of a new work tile there | |
| Alt+W | close the tile (the conversation stays in the list) | Super+W |
| Alt+← ↑ ↓ → | focus the tile in that direction | Super+arrows |
| Alt+Shift+← ↑ ↓ → | swap with the tile in that direction | Super+Shift+arrows |
| Alt+L | this workspace's layout: tiling / left to right | Super+L (cycle workspace layout) |
| Alt+D | columns to a screen on a left-to-right workspace: 1, 2, 3 |  |
| Alt+1 … Alt+9 | go to workspace n | Super+1…9 |
| Alt+Shift+1 … Alt+Shift+9 | take the focused tile to workspace n (and follow it) | Super+Shift+1…9 |
| Alt+] / Alt+[ | next / previous workspace that holds something | Super+Tab / Super+Shift+Tab (Alt+Tab is Windows') |
| Alt+M | the focused tile fills the page, and back | Super+F |
| Alt+U, Ctrl+K | the list | Super+U |
| Alt+O | fold / show the codex and agy columns | |
| Alt+T | the theme menu: previewed as the cursor moves, Enter keeps, Esc restores | theme menu |
| Alt+Shift+T | the palette before this one, with no menu | |
| Alt+P / Alt+Shift+P | next wallpaper of the theme / back to the one it draws | Super+Ctrl+W |
| Alt+Y | the type panel | Super+Y, the font menu |
| ? (not typing), Alt+/ | the key sheet | Super+K |
| Enter / Shift+Enter / ↑ / Esc / Ctrl+V | send / new line / last sentence / stop or drop the quote / paste a picture | |

In the list: type to find (a folder path offers work there) · ↑ ↓ choose · Enter open as a tile ·
Tab to the say-line, Enter there sends without opening · Alt+R name · Alt+B fork · Alt+A mark read ·
Alt+X close its tile · Esc.

Left alone because Chrome on Windows takes them: Alt+F, Alt+E (menu), Alt+Home,
Alt+Space, Alt+Tab, Alt+F4. Keys are matched by `event.code`, so an input method does not change them.

## Data

`<data>/workspace.json`

    { space: 1..9, spaces: { [n]: { tiles: [convId], focus: convId, full: bool } },
      modes: { [n]: { layout: 'tiling'|'scroll', cols: 1|2|3 } }, workDir: string,
      convs: { [convId]: { name, slot, at, unreadAt, sessionIds: [uuid], summary } } }

`<data>/convs/<convId>.json`: one conversation, the fields `state.json` had, plus `forkOf`.
An old `state.json` becomes the first conversation; an older `workspace.json` (`tiles, focus, full` at the top) becomes workspace 1.

Summary of a conversation (event `conv`, and the rows of the list):

    { id, name, slot, open, unreadAt, at, chat, cwd, sessionId, turns, baggage, level, mode, relay,
      era, queued, relayAt, said, reply, waiting }

Events (SSE): `snapshot` { setup, models, tiles, focus, full, workDir, convs, items, others } ·
`workspace` { tiles, focus, full, setup, models, workDir } · `conv` summary · `items` { conv, items } ·
`item` { conv, item } · `delta` { conv, id, text } · `other` { conv, name, status, text, why, note, since, forId }.

A side model's `status` is `idle | waiting | running | done | none | resting`. `since` is when it began
to wait or to answer (the column counts the seconds). `none` and `resting` carry `note`, the one grey
line the column shows: `codex 額度用完，13:06 恢復` when the CLI's message names a limit and a time
(`lib/quota.js`), `codex 這次沒回答` otherwise, with the CLI's own words (`why`) behind a click. A model
that said it is out of quota is not run again, in any conversation, until that time (15 minutes when it
named none): its column is `resting`.

Math: `$…$`, `\(…\)`, `$$…$$`, `\[…\]` in model text become MathML through the vendored KaTeX
(`public/vendor/katex.min.js`, `output: 'mathml'`, no fonts or CSS). The splitting rules live in
`public/md.js` and are tested: code is never math; a single dollar opens a formula only where a price
would not (`NT$350`, `$5 and $10` stay text); a display block on its own lines is one block and, while
it has not closed yet, is shown as its source; a formula KaTeX cannot read is shown as its source.

HTTP (JSON, this machine only): `POST /api/new` { cwd? | work? } · `/api/handoff` { id, cwd } · `GET /api/projects` · `/api/open` { id } (a conversation
or a session uuid) · `/api/close` { id } · `/api/send` { conv, text, quote?, source?, images? } ·
`/api/stop` { conv } · `/api/fork` { id } · `/api/rename` { id, name } · `/api/read` { id } ·
`/api/layout` { space?, tiles, focus, full, visible } · `/api/space` { n } · `/api/move` { id, n } · `/api/mode` { n?, layout?, cols? } · `GET /api/list` · `GET /api/peek?id=` ·
`GET /api/image?id=`.

Fork: a new conversation started with `claude --resume <id> --fork-session` in the first one's folder
and mode; its session id is read from the init row.

A tab catches up by itself: the page is served with a stamp of the files under `public/` (names, sizes,
change times; `lib/stamp.js`) in `<meta name="flaude-stamp">`. The server looks at the files every few
seconds while a tab is connected, sends `stamp` { stamp } when it changes, and puts the stamp in every
`snapshot` (so a tab that reconnects to a restarted server hears it too). A tab whose own stamp is not the
server's reloads itself (`public/reload.js`), but only when no key was pressed for 3 s, no input method
is open, no pasted picture is waiting and no sheet is up; what stands in the tiles' lines (and a quoted
block) is carried across in sessionStorage. It reloads at most once per stamp.

Which models are resting until when is kept in `rest.json`, so a restart does not ask them again early.

## Working on a project, and the first minute (2026-12-13, third round)

The brief: "Right now they are all chats. What about changing a project? Every beginner should get to know
it and enjoy it." The answer is in the product, not in a manual.

- **Project picker** (Alt+Shift+Enter; `public/pick.js`, `public/projects.js`, `lib/projects.js`). A sheet in
  the list's style. Projects are derived, with no setup, from the Claude config's `projects/` folder: for
  each folder there, the `cwd` in the head of its newest transcript, when it was last used, and how many
  conversations it holds; most recent first. Left out: folders that no longer exist, this Flaude's chat
  folder, and any other Flaude's (`<data>/chat` beside a `workspace.json`). Typing filters; something that
  looks like a path becomes one row, "work in this folder". The first row is preselected, so
  Alt+Shift+Enter, Enter is "back to what I was doing".
- **Only real projects** (follow-up). A folder inside a git repository is listed as the repository's root, so
  several folders of one repository are one row (a worktree counts as the repository it was made from).
  Left out: anything under the OS temp folder or the app-data folders under home (`AppData`, `.claude`,
  `.cache`, `Library`), and anything under a `data-dev`. The home folder is not a project: it is one quiet
  last row, 家目錄，不在任何專案裡, chosen first only when nothing else is listed.
- **Work and chat look different.** A work tile's frame carries a filled chip 做事 and the project's name;
  its label reads `project › title`. A chat tile says 聊天.
- **Take it to work** (Alt+G, "帶去做事"; `lib/handoff.js`, `handoff()` in `lib/conversation.js` and
  `lib/workspace.js`). G is free in Chrome on Windows (Alt+F and Alt+E open its menu) and sits under the left
  hand. The chat is asked, out of sight, for a handoff of about 400 characters (what to do, what was decided
  and why, steps, what to ask first): conversation mode `pack`, its rows are not shown, it is not counted as a
  turn, and it never makes the chat unread. The person picks the project in the same picker; a work
  conversation opens there with the handoff as its first sentence, shown as any sentence the person said.
  The chat stays. Only a chat that has been talked in and is not answering can be taken; a handoff that is
  empty or takes longer than 90 seconds leaves the chat as it was, with a plain message.
- **The numbers, once, where it happens.** The work tile begins with one quiet line: 從聊天帶來 · 聊了 12
  回合、行李 3 萬，只帶 400 字過來. The chat gets 已帶到 <project> 做事. No banners.
- **Welcome** (`public/welcome.js`). While it has not been finished or dismissed, an empty chat tile shows one
  sentence of what this is and five things to try with their keys (say something, a second tile, the list,
  work on a project, the palette). Each ticks when it is really done; when all are done or 不用了 is pressed
  it is gone for good (localStorage `flaude.welcome`). Afterwards an empty tile says one line about its kind.
- **Keys by purpose.** The `?` sheet is grouped 說話 / 格子 / 工作區 / 做事 / 外觀 (`KEY_GROUPS`), in two
  columns. The page says 對話, 行李, 資料夾, 接力; never session, token, cwd, relay.



## Themes, wallpapers, the bar (2026-12-13)

The person's format is documented in `docs/themes.md`; this is how it is built.

- **A theme is a folder**, as in Omarchy: `colors.toml` plus `backgrounds/`. The twelve built-ins are
  the repo's `themes/` in exactly that form; a person's are `<data>/themes/`. `lib/themes.js` reads both
  on every request (no cache, so a new folder shows without a restart), fills in what a palette leaves
  out (so Omarchy's own key names are enough: an Omarchy theme folder is read unchanged), and skips a
  folder it cannot read with a reason the menu shows. `/themes.css` is generated from the folders, so
  the page has its colours before any script runs; `public/themes.css` is gone. Once the list has
  arrived the page also sets the variables itself, which is how a folder added after load is shown.
- **The theme menu** (`public/thememenu.js`, state in `public/look.js`): what is shown can run ahead of
  what is kept. Up/down show a theme, left/right step its wallpapers, typing filters, Enter keeps, Esc
  reverts. The veil is transparent because the page behind is the thing being chosen. Under the themes:
  copy the theme shown into the data folder, and add a picture as its wallpaper. All sheets share one
  open/close motion (CSS only: `@starting-style` and a discrete `display` transition).
- **Wallpapers.** `public/wall.js` holds twelve drawings on a canvas, made only of the theme's colours
  and seeded so they do not change on resize; a theme names one (`wallpaper = "waves"`) or is given one
  by its name. No picture file is shipped. A theme's pictures come from its own `backgrounds/` and from
  `<data>/backgrounds/<theme>/`, where a pasted or dropped one is written (type, first bytes and size
  checked in `lib/lookroutes.js`; 10 MB; 40 a theme). Which wallpaper a theme shows is remembered in the
  browser, like the theme and the typeface.
- **Tiles are opaque.** A 96% tile was tried: the wallpaper's shapes ghost behind the text. The wallpaper
  is seen in the gaps (12 px) and on an empty workspace, which is a desktop: the time, the day, one line.
- **The bar is items** in three groups (`public/bar.js`, `lib/barfile.js`): `<data>/bar.json` orders the
  four built-in ones and names a person's own, each a script in `<data>/bar/` calling
  `FlaudeBar.item({ name, text, every?, click? })`. A person's script runs with the page's own powers;
  it is served only from the data folder of this machine. A failing item is removed, never the bar.
- The site's demo gets the built-in themes as files written by `site/build.js`; adding one's own needs
  a data folder, and the demo says so.

## Not done

- A second "ChatGPT page" look: withdrawn.
- Dragging tiles, resizing splits.
- The fleet (`far`): other machines' sessions are not listed.

## Going public: the repository and the site

- **Nothing personal in the product.** The chat prompt speaks of "the user" and answers in the language the
  user writes in. Lookup hooks are the person's own and optional: `FLAUDE_LOOKUP_HOOKS` or
  `<data>/lookup-hooks.json`; none by default. The interface stays Traditional Chinese for now.
- **The site** (`site/`, built by `site/build.js` into `_site/`, published by `.github/workflows/pages.yml`):
  one page in Flaude's own look, Traditional Chinese at the root and English under `en/`. Every word is in
  `site/text/<lang>.json` and is rendered into the HTML by `site/page.js`, so the page reads whole without
  JavaScript (the pagetext idea of one text file per page, without its React tooling, which does not fit a
  page with no build framework). Palettes follow the OS and step with Alt+T, shared with the demo in the frame.
- **The hero is a Flaude that works.** `site/build.js` copies `public/` as it is and bundles the real
  `lib/workspace.js`, `lib/conversation.js` and what they need into `demo/core.js`; `site/demo/server.js`
  stands where the server would (a canned Claude from `site/demo/seed.js`, a store in memory, `fetch` and
  `EventSource` answered in the page). So tiles, the list, workspaces, layouts, palettes, the font panel, the
  key sheet, the welcome, the relay line and the handoff are the real code. Pasted pictures are not kept in
  the demo. On a narrow screen or without JavaScript a screenshot stands in.
- **Pictures** in `assets/` are taken from that demo: fake data only.
