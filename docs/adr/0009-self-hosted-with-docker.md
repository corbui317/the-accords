# Self-hosted with Docker: one app server plus Postgres

The Accords runs as two containers, our own app server (game, API, Phase timer) and Postgres, started by the **Operator** with one published `compose.yaml` and `docker compose up -d`. We chose this so an Operator needs no outside accounts, keys or setup wizard: secrets are generated on first start, and extras such as HTTPS (an optional bundled proxy turned on by `DOMAIN`) switch on only through environment variables.

## Considered Options

- **Hosted Supabase and Vercel** (what we built first, with a nine-stage setup wizard and Supabase's new publishable/secret API keys): dropped because every Operator needed several accounts and many manual steps.
- **Supabase's self-host stack**: about ten containers, and the Operator still generates JWT secrets and API keys before the first start.
