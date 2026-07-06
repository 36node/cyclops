# Guild Tickets

This directory is a local mirror of Guild tickets for this project. Agents should
use the repository scripts below instead of calling `guild` ad hoc for normal
pull/push workflows.

## Pull Remote Tickets

Use this when you need to refresh local `.guild` files from remote Guild:

```bash
pnpm guild:pull
```

This reads remote milestones and tickets, then regenerates:

- `.guild/tickets.json`
- `.guild/milestones/`
- `.guild/unmilestoned/`

Do not hand-edit `.guild/tickets.json`; it is generated.

## Push One Local Ticket

Use this after editing a single local ticket markdown file:

```bash
pnpm guild:push-ticket .guild/path/to/ticket.md
```

The script reads the ticket frontmatter and markdown body, strips the generated
frontmatter/title wrapper, then updates or creates the remote Guild ticket.

- If `no` exists in frontmatter, the script updates that remote ticket.
- If `no` is omitted, the script creates a new remote ticket.
- Creating `STORY` or `SUBTASK` requires `parentNo`.
- Creating root `IDEA` or `BUG` can use `milestoneNo`.

After creating a new remote ticket, run `pnpm guild:pull` to regenerate the local
file tree with the remote ticket number and canonical path.

## Auth And Config

The scripts use `.guild/config.json`, `GUILD_PROJECT_ID`, and `GUILD_API_URL`.
Guild credentials live outside the repo in the Guild CLI auth config. Never add
API keys or passwords to `.guild` files.
