# Tasks: Screen URL

- [x] 1. Model field, chrome render and samples.
  - _R1, R2, R4_
- [x] 2. `setUrl` and the `:url` command.
  - _R3_
- [x] 3. Tests, added to the existing files, nothing more:
  - a desktop render shows the url;
  - with no url it shows `yoursite.com/...`;
  - `:url a.com` then `u` restores the old url;
  - the url survives `serialize` and `deserialize`.
  - Then run the tests and `pnpm typecheck` once.
