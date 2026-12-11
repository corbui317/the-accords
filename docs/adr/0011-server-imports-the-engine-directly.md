# The server imports the engine directly, no generated bundle

The app server imports `@accords/engine` and `@accords/maps` as TypeScript and Node strips the types when it runs them (Node 24 LTS, no flag). We chose this over the generated `apps/server/rules.js` bundle (built by rolldown, committed, with a CI check for drift) because the bundle lost the engine's types on the server (every Order, state and Map was `unknown`) and could silently go stale.

## Consequences

- The engine and Maps use explicit `.ts` import paths and only syntax Node can strip: TypeScript's `erasableSyntaxOnly` is on for every package, so the type check fails on enums, namespaces and constructor parameter properties.
- The Maps package has a data-only entry, `@accords/maps/data`, that Node can load (a JSON import with an attribute). The main entry also draws the Map's SVG with a bundler-only `?raw` import and is for the web app.
- The Docker image copies the packages' source next to the server. The image and every CI job pin Node 24 LTS. Node refuses to strip types under `node_modules`, so the workspace packages must stay symlinked to their real folders, which they are.
- Fallback, not used: if type stripping ever fails in the image, compile the packages at image build time and run the server from the output.
