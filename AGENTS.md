# DiscordQuest development

## Work one issue at a time

Start each new issue or “continue” request on a fresh local branch from `main`. Preserve existing work and flag any missing prerequisites on `main` before proceeding.

1. Read the selected issue, its dependencies and acceptance checks in [the roadmap](docs/roadmap.md). Review [requirements](docs/website.md), [domain terms](GLOSSARY.md) and relevant [decisions](docs/adr/).
2. Inspect the working tree and preserve unrelated edits. Keep implementation local and scoped to the selected issue.
3. Follow the existing strict TypeScript settings and module conventions. Keep Discord and HTTP concerns outside the simulation.
4. Add regression coverage, run `npm run typecheck` and `npm test`, and run relevant integration and Playwright checks as they become available. Report failures and skipped checks.
5. Update affected documentation and present the change and verification results for review. Obtain explicit authorization before committing, pushing or closing an issue.

## Preserve gameplay

Keep progression math, random outcomes, item generation, quest balance, guild contributions and command behavior stable during migration. Track gameplay changes separately. Implement approved membership and retention changes in their own issues.

## Target architecture

- Use npm workspaces for the Discord.js bot, NestJS API, React/Vite web app and shared TypeScript packages. These are migration targets. Check the current tree before assuming a package exists.
- Keep the API authoritative for simulation and PostgreSQL transactions. Use Drizzle for storage and Zod for request validation. Start with an empty database and leave legacy JSON saves untouched.
- The browser displays progress. Gameplay actions originate in Discord. Verify membership and owner access on the server, including live streams. Never expose private character details to other players.
- Keep development credentials and databases separate from production. Never include secrets, real saves or private Discord data in commits, issues or test fixtures.
