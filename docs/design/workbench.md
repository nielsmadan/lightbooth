# Design workbench

Lightbooth is a read-only operations console for inspecting fleet activity, clock health, pull requests and usage. It is dark first, with a light theme as an equal. Surfaces are neutral graphite. Amber means one thing only: this needs you.

## Design system

Tokens are CSS custom properties in `src/web/ui/tokens.css`, component styles are in `src/web/ui/ui.css`, and the components are exported from `src/web/ui/index.ts`. Use the tokens and components; add no colours, sizes or one-off boxes in a view.

### Page rules

- The shell provides `<main className="ui-page">`, which spaces its children. A view returns a fragment: one `PageHeader`, then `Card`s or `CardGrid`s. No bare text sits on the page background.
- Amber (`attention`) marks only what waits for the maintainer, and the interface calls them "you".
- Every list is a `RowList` of `Row`s, and ages use `ago()` from `src/web/time.ts`.
- Message text goes through `MessageText` (`src/web/MessageText.tsx`), which shows an escaped `\n` as a line break.
- Owner groups are headed by their own name, from `groupByOwnerGroup` in `src/web/groups.ts`; "Other" holds only what has no group.
- Unknown is "—", never 0. An unread source is a `SourceError`, never an empty list. Raw command output stays folded.
- Text meets WCAG AA (4.5:1) in both themes, on `--bg`, `--surface` and `--surface-2`, and inside pills on a card. `--text-faint` is for text on those surfaces, not for pills.
- `--attention` is amber, `--warn` is red-orange and `--bad` is crimson, about 20 degrees of hue apart in both themes. Keep that distance when changing one, so that a warning never reads as "needs you".

### Components

| Component           | Props                                                                                                | Notes                                                                                                                                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AppBar`            | `tabs`, `current`, `freshness?`, `theme`, `onTheme`                                                  | The shell renders it. The tab strip fades on a side that holds more tabs. A tab is `{ id, label, count? }` and links to `#id`; a `count` above 0, or a text such as "3+", becomes the amber badge, and `null` (not known) a plain "—".                              |
| `PageHeader`        | `title`, `summary?`, `stats?`                                                                        | `stats` takes `Stat` elements.                                                                                                                                                                                                                                      |
| `CardGrid`          | `children`                                                                                           | 12 columns, 1 below 720px.                                                                                                                                                                                                                                          |
| `Card`              | `title`, `count?`, `action?`, `footer?`, `span?`, `attention?`, `children`                           | `action` is `{ href, label }`; the arrow is added. `span` is the number of `CardGrid` columns, 12 by default. `count={null}` shows "—". `attention` gives the card an amber border.                                                                                 |
| `CardColumn`        | `span`, `children`                                                                                   | Stacks cards in one column of a `CardGrid`.                                                                                                                                                                                                                         |
| `Subsection`        | `title`, `count?`, `children`                                                                        | An `h3` group inside a card or an expanded row.                                                                                                                                                                                                                     |
| `Stat`, `StatGroup` | `value`, `label`, `href?`, `tone?`, `unknownHint?`                                                   | `value={null}` shows "—" with the hint as its tooltip. `href` makes the whole stat a link. `StatGroup` lays several out in a card.                                                                                                                                  |
| `Unknown`           | `hint?`                                                                                              | "—" with a tooltip, for use in text.                                                                                                                                                                                                                                |
| `Pill`              | `tone?`, `children`                                                                                  | Tones: `attention`, `ok`, `warn`, `bad`, `neutral` (default), `info`.                                                                                                                                                                                               |
| `RowList`, `Row`    | `title`, `href?`, `linkLabel?`, `pill?`, `age?`, `meta?`, `extra?`, `details?`, `open?`, `onToggle?` | `RowList` takes `limit?`: rows over it wait behind a "Show N more" button. `meta` is an array joined with dots; empty items are skipped. `extra` is a line below the meta. `details` makes the row expandable. A link that does not start with `#` opens a new tab. |
| `CopyText`          | `text`                                                                                               | Monospace text with a copy button, for a value that cannot be a link.                                                                                                                                                                                               |
| `Facts`             | `items`                                                                                              | Label and value pairs. A `null` value shows "—".                                                                                                                                                                                                                    |
| `Meter`             | `fraction`, `label`, `tone?`                                                                         | A bar from 0 to 1. Neutral unless `warn` or `bad`.                                                                                                                                                                                                                  |
| `Disclosure`        | `summary`, `children`, `open?`, `onToggle?`, `locked?`                                               | `locked` keeps it open.                                                                                                                                                                                                                                             |
| `EmptyState`        | `children`, `tick?`                                                                                  | Pass `tick={false}` when the emptiness is not good news or not certain.                                                                                                                                                                                             |
| `SourceError`       | `source`, `command?`, `message`, `since?`                                                            | With `since` it is a warning above stale data; without it, an alert.                                                                                                                                                                                                |
| `Freshness`         | `receivedAt`, `intervalMs`, `now`                                                                    | Turns to a warning after twice the interval.                                                                                                                                                                                                                        |

`Part` (`src/web/Part.tsx`) unwraps a `Sourced` value: it renders the `SourceError` for a failed or stale source and passes the data to its child. Its warnings are folded under one line. `src/web/pills.tsx` holds the pills several views share: phases, outcomes and pass or fail.

### Adding a tab

1. Add `{ id, label }` to `TABS` in `src/web/App.tsx`. The order of the array is the order of the bar, and `id` is the URL hash.
2. Render the view in `AppScreen`.
3. In the view, call `useReportFreshness(intervalMs, ...pollStates)` from `src/web/shell.tsx`. The bar then shows the age of the oldest of those reads.

### Themes

The colours use `light-dark()`. The page follows the system unless the button in the app bar sets `data-theme` on the root element. The choice is kept in `localStorage` under `lightbooth-theme`. Below 720px the bar shows the freshness only once it is late, so that the tabs keep the space.

## Workbench

Run `just storybook` and open http://127.0.0.1:6006, including through an SSH local forward. `npm run storybook:build` builds the catalog and validates `design/catalog.json` against its generated index in `lib/storybook/`. A production build clears `lib/`, so rerun the Storybook build to regenerate it. `just check` includes that build. The catalog is local only; it is not published and there is no commit-linked preview history. Its baseline is revision `cec5a97`.

The Design system stories show each component with its variants. The full-screen stories mount the real shell and view components with synthetic `example-*` and `alpha` data. They replace the API client and clock, fix the fixture time at 2026-01-01 12:00 UTC, and format dates in en-US/UTC. They do not connect to a fleet. Use browser responsive and light/dark settings to inspect sizes and themes; the theme button's choice persists between full-screen stories until it is back on system. Production network, authentication, polling timing and deployment require application-level checks.

Storybook warns that TypeScript 7 cannot supply its component docgen API; docgen and editable controls are disabled for these fixed stories.

The inventory lists source paths, story IDs and coverage gaps. Source and story ID validation does not establish visual fidelity. The catalog does not reproduce live fleet data, all Clock interactions, every source combination or every unknown pull request state. Compare with the running application when visual fidelity matters.
