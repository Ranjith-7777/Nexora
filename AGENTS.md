# Working on Nexora

- Follow [the architecture](docs/architecture.md) and keep changes within the
  requested phase. Add dependencies when the code first uses them.
- Keep API schemas and transport code separate from application services,
  domain rules, and persistence. Call another module through its public
  application service or a versioned event.
- Put PC and furnishing rules in their own modules. Keep credentials in local
  environment configuration and keep payment flows simulated until an
  integration phase is authorized.
- Keep migrations versioned, log operational failures without exposing
  credentials or private payloads, and preserve the API error envelope.
- Run database tests through `infra/test-backend.ps1` on Windows. Review
  Alembic autogeneration and use a disposable database for downgrade tests.
- Keep public registration customer-only. Authorize role and ownership on the
  server and keep new browser mutations behind the origin/header check.
- Keep model identities and content hashes with vectors. Exclude placeholders,
  never fetch arbitrary image URLs, and keep customer query images ephemeral.
- Run backend Pytest and Ruff and frontend ESLint, Prettier, and Vite checks.
  Validate Compose when infrastructure changes. Report which checks ran and
  their results.
