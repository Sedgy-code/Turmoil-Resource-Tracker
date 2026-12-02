@AGENTS.md

# Working on the Turmoil Clan Hub

The owner is not a developer. Explain everything in plain words, keep updates
short, and never ask him to run commands. Give direct links when he needs to
click something (for example the pull request to merge).

## How to work (Superpowers skills)

Use the Superpowers skills for every change, in this order:

1. **New features or changes to behaviour** — `brainstorming` first. Ask what
   he wants and why, one question at a time, and get the design approved
   before writing code. Small, fully specified fixes can skip straight to step 3.
2. **Plan** — `writing-plans` for anything with more than a couple of steps.
3. **Build** — `test-driven-development`: write a failing test in `tests/`,
   then the code that makes it pass.
4. **Something broken** — `systematic-debugging`: find the real cause before
   changing anything.
5. **Before saying it's done** — `verification-before-completion`: run the
   checks below and look at the result on a phone-sized screen.
6. **Review** — `requesting-code-review` before opening the pull request.
7. **Finish** — work on a `claude/<short-name>` branch and open a pull request
   for him to approve. Never push straight to `main` (it deploys to Vercel).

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
- Graphics and colours follow the Turmoil crest: charcoal, gold, emerald.
- Don't ask members for extra inputs they'd have to keep updated; prefer
  sensible general figures.
