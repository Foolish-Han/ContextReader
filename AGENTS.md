# Context Reader contributor instructions

## Collaboration tier & docs

**Collaboration tier: Lightweight (`轻量档`)**

- Go straight to implementation for small features and routine bug fixes. For every change, run focused tests, then the required repository and CI checks.
- Require upfront design and an independent blind review in a fresh session only for:
  - Changes to data structures used for persistence or merging.
  - Changes to security boundaries for the credential vault, `TRUSTED_CONTEXTS` or Google sync.
  - Major refactors of the reading card UI.
- Update `AGENTS.md` or `docs/` in the same PR as any change to architecture, contracts or commands.

Core references:

- Product: [reading and re-encounter principles](docs/philosophy.md), [store listing and artwork](CHROMEWEBSTORE.md).
- Implementation: [architecture and data flow](docs/architecture.md), [model calls](docs/model-calling.md), [UI review](docs/ui-review.md).
- Data: [privacy and permissions](docs/privacy.md), [Google Drive sync setup](docs/google-sync-setup.md).
- Project: [development and tests](docs/development.md), [troubleshooting](docs/troubleshooting.md), [releases](docs/releases.md), [roadmap](docs/roadmap.md).

## Product contract

- Readers choose what to explain across articles, captions and papers. Keep the 11 study languages, 12 explanation languages and two UI locales distinct. UI language never changes knowledge or cache identity.
- Match/hover/history actions read saved knowledge and never infer. Explicit explain/regenerate actions may call the selected model.
- Ordinary HTTP/HTTPS sites start enabled. Per-origin opt-outs persist and update all matching tabs; never overwrite them when saving model settings.
- Known, collected or hovered does not mean mastered. Only the reader changes `stage` (active, dimmed, internalized, paused). Separate common meanings, current context and historical contexts. Scanning never records a revisit; `revisits` stay out of sync and exports.
- New context adds history. Regeneration bypasses cache and replaces the selected context only after success; preserve previous content on failure and preserve human edits.
- Background jobs are persisted before dispatch, concurrency is two, quick explanations take priority and at most one learning request runs. Closing a page is not cancellation. Never silently replay an unconfirmed request after worker/browser termination.

## Boundaries

- UI: `src/ui/`; page matching/anchoring: `src/content/`; inference/tasks/sync: `src/background/`; knowledge persistence/merge & PDF text layout: `src/shared/`; Zotero 8–10 plugin host/reader/bridge: `src/zotero/` and `zotero/`.
- `dist/`, `dist-zotero/`, `dist-site/`, generated auth runtimes, browser profiles, test-results and release archives are ignored build/runtime artifacts.
- Use the root `dist` for daily development. Run `npm run build`, reload the extension, and refresh articles. Do not copy builds into historical release folders.
- Keep `extension/public-key.json` stable: it fixes extension ID `hndhiknbifkbmpebjflifdecfpcliddd` and its storage/OAuth origins. A public extension key and Google client ID are application identifiers, not secrets.
- Google appDataFolder sync excludes credentials, tasks, appearance and site settings. Never claim a successful upload before Google acknowledges it.
- Keep page-facing reading/appearance messages narrow. Never relax `TRUSTED_CONTEXTS` access to credentials or OAuth receipts. Bind API keys, including OpenRouter PKCE results, to `apiKeyOrigin`; only strict HTTP loopback may omit a key.
- ChatGPT token plaintext stays in worker memory. Persist credentials only as AES-GCM ciphertext in the extension-origin IndexedDB vault with its nonextractable Web Crypto key; keep this vault separate from knowledge, exports and sync. Pending authorization stays in TRUSTED_CONTEXTS-restricted chrome.storage.session. Resume valid login across browser restarts; do not replay an uncertain refresh. No native helper, inference forwarding, Codex use or credential logging.
- Do not initiate, revoke or reset a real person's authorization for tests. Live tests are manual, optional and outside CI.

## UI

- Use Radix color scales and Lucide; keep four text sizes (14/16/20/44px), 0.5px borders and a shared component vocabulary.
- Literata is the English word face, Noto Serif SC the Chinese reading face; Inter handles IPA and Geist/Noto Sans SC controls.
- The article card has exactly one body scroll area. Keep header dismissal visible, preserve expanded cards on resize and preserve drafts/focus/scroll on background updates.
- Keep learning details initially open. Show British/American IPA separately; never relabel one old IPA as both accents.
- Respect reduced motion/transparency, support keyboard focus/tabs and avoid theme-transition contrast flashes.
- Skip DOM replacement for unchanged reading markup: background notifications must not detach a pressed submit button or reset manually collapsed details.
- No decorative gradients, repeated marketing copy, or middle-dot separators.

## Delivery

- Read `docs/development.md`, `CONTRIBUTING.md` and the relevant source before changing behavior.
- Prefer existing dependencies. Keep vendored skill source/provenance/licenses unchanged.
- The root MIT license does not relicense the noncommercial DevKit or modifications incorporated into its runtime. Preserve all notices and document adaptation changes.
- Browser tests use isolated profiles and synthetic services. Keep human-confirmed service behavior separate from mocks.
- `npm run build:site` is local only. Keep both static homepages, the no-script English Drive explanation, `privacy.html#zh` and `privacy.html#en` accessible. Publish only curated synthetic captures. Deployment and store upload require explicit release authorization.
- Run `npm run verify:repo` before publication. Never stage private discovery notes, historical personal screenshots, credentials, browser profiles or exports.
- GitHub Releases are built from clean tracked source plus generated distribution files, with a checksum and version/client-ID checks. Never upload a historical local ZIP without re-auditing it.
- On every release, keep all three distribution surfaces synchronized: (1) GitHub Release (`vX.Y.Z` tag and archive), (2) Chrome Web Store (`npm run package:store`, item `banjmjolcpgknnlnkkbghnegkenohofp`, listing copy/screenshots/privacy URL), and (3) the official product site (`site/contextreader/`, deployed via `npm run deploy:site` to `https://foolish-han.cn/products/contextreader/`).
