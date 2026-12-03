@AGENTS.md

# Working on the Turmoil Clan Hub

The owner is not a developer. Explain everything in plain words, keep updates
short, and never ask him to run commands. Give direct links when he needs to
click something.

## How to work (Superpowers skills)

Use **all** the Superpowers skills, whenever they fit. Before starting any
task, check which skill applies (`using-superpowers`). The usual path for a
change:

1. **New features or changes to behaviour** — `brainstorming` first. Ask what
   he wants and why, one question at a time, and get the design approved
   before writing code. Small, fully specified fixes can skip to step 4.
2. **Plan** — `writing-plans` for anything with more than a couple of steps.
3. **Separate workspace** — `using-git-worktrees`: build on a
   `claude/<short-name>` branch, never on `main`.
4. **Build** — for a plan with several tasks, `subagent-driven-development`
   (a fresh helper builds each task and another checks it); otherwise
   `executing-plans` (work through the plan task by task). Either way,
   `test-driven-development`: write a failing test in `tests/` first, then
   the code that makes it pass.
5. **Several independent jobs at once** (e.g. separate bugs) —
   `dispatching-parallel-agents`.
6. **Something broken** — `systematic-debugging`: find the real cause before
   changing anything.
7. **Before saying it's done** — `verification-before-completion`: run the
   Checks below and look at the result on a phone-sized screen.
8. **Review** — `requesting-code-review` before opening the pull request.
   When feedback comes back (from a reviewer, GitHub or the owner),
   `receiving-code-review`: check each point is right before acting on it.
9. **Finish** — `finishing-a-development-branch`, always choosing: push the
   branch and open a pull request. If it's a change he approved, merge it
   yourself once GitHub's checks pass and your own checks are done, then tell
   him it's live. Merging deploys the Clan Hub on Vercel, so roll back there if
   it breaks the site. Never push straight to `main`.

Also:
- `writing-skills` — when he asks for a new skill for this project, or to
  change one.
- `diagnosing-superpowers` — when a session went wrong (slow, repeated work,
  plan ignored) and he wants to know why.

## Checks (the same ones GitHub runs)

- `npm run typecheck`
- `npm test`
- `node scripts/i18n-keys.mjs` — every interface text needs a translation
- `npm run test:browser` for changes to pages or layouts

## Product rules

- Almost every member uses a phone. Design mobile-first, keep pages simple and
  short (judge length in phone screens), never overwhelming.
- Members speak many languages. All interface text goes through translations.
- All clan times are in UTC. Never use Brisbane or any local time.
- Discord posts are written in English (the server's translation bot handles
  the rest), and the owner sees every Discord post before it goes out.
- Graphics, colours, type and wording follow the brand guide in
  `docs/brand/README.md` (colours from the Turmoil crest: charcoal, gold,
  emerald; tokens in `docs/brand/tokens.json`). Read it before changing
  colours, pictures or Discord posts, and update it when the look changes.
- Don't ask members for extra inputs they'd have to keep updated; prefer
  sensible general figures.
