# Arcania as the public browser game

The default development server, production build, Pages and standalone file use Arcania. New matches start on [version 3](0032-arcania-arena.md). The previous Arcania bookmark redirects to the site root. The journal key and version selection remain unchanged. Back up a standalone file before replacing it and keep its path if the browser associates storage with the path.

This supersedes the [Workshop Pages release](0026-browser-solo-workshop.md) and the separate entry point in [ADR 0030](0030-arcania.md). The public build excludes the Workshop JavaScript, WebAssembly exports and static asset directory. Its regression suite covers Arcania only. Workshop presets and matches stay in their own storage keys. They cannot be replayed as Arcania commands.

Hosted Accounts, shared matches, the CLI and historical streams still depend on the older domain. Keep that code isolated pending the migration checks in ADR 0030. Use `bun run dev:hosted` for maintenance. The optional Workshop adapter builds into a separate directory so a maintenance build cannot change the public engine. To inspect historical browser data the maintenance client needs the same origin and browser profile as the original save. Do not copy private journals into a public deployment.
