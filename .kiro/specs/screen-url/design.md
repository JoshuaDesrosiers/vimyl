# Design: Screen URL

- `doc/model.ts`:
  - add `url?: string` to `Screen`;
  - give the samples their urls.
- `render/chrome.ts`:
  - change the signature to `chrome(screen: { id: string; dev: Dev; name: string; url?: string })`;
  - build the slug with the existing slug helper used for screen references.
- `doc/edit.ts`: add `setUrl`.
- `cmd/commands.ts`: add a `url` case next to `name`, plus the help row.
- Serialize: check that the field round-trips. It may already, if screens are copied whole.
