# Changelog

User-facing changes to lightbooth. While it is on `0.x`, a minor release may break things.

`curtains` writes each release's section from its commit messages when the release is cut.
Don't edit this file by hand or add an `Unreleased` section; `curtains` refuses to release while
one is present.

## 0.6.0 - 2026-12-27

### Features

- Show daily token usage by agent and model (#32)
- Show which projects follow the standards (#33)
- Show each lead's plan on Status (#34)
- Show how much goes into implementation on Usage (#35)
- Add a Projects tab with each project's plan (#38)
- Show each subscription's weekly pace on Home and Usage (#40)

### Fixes

- Stop waiting on every read after a failed reload (#31)
- Sort usage by cost when costs are known (#36)
- Open a project's page at its top (#39)

## 0.5.0 - 2026-12-26

### Features

- Add the design system (#19)
- Add a todo tab (#20)
- Add a home tab (#21)
- Redesign every tab on the design system (#22)
- Show subscription limits on Home and Usage (#24)
- Show the one list of what waits for you on Todo (#25)
- Give every tab a bolder visual design (#26)
- Put an item that waits for you off until tomorrow (#29)

### Fixes

- Polish the redesigned tabs (#23)
- Make Status count what waits for you the way Todo does (#28)
- Tidy times, the Home grid and long titles (#30)

## 0.4.0 - 2026-12-23

### Features

- Show leftover sessions in the clock health panel (#7)
- Show fleet pull requests in a PRs view (#13)
- Show usage in its own tab (#17)
- Add a status tab for open work (#18)

## 0.3.0 - 2026-12-12

### Features

- Add a clock view for slimemold (#5)

## 0.2.0 - 2026-12-12

### Features

- Add local auth mode for loopback viewing

## 0.1.0 - 2026-12-11

### Features

- Add read-only fleet monitoring view
