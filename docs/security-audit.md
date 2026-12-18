# Nexora Security Audit

## Controls Verified

1. **Authentication & Session Lifecycle**
   - Argon2id password hashing; opaque `HttpOnly`, `SameSite=Strict`, HTTPS-conditional `Secure` cookies; SHA-256 token digests stored server-side.
   - Public registration strictly creates `CUSTOMER` accounts; seller/admin privilege escalation is rejected server-side.
   - Bounded `prune_sessions()` removes expired and >24h-revoked `auth_sessions` in batches via CLI and `twin-worker`.
2. **CSRF & Origin Enforcement**
   - All unsafe browser mutations (`POST`, `PUT`, `PATCH`, `DELETE`) require exact `Origin == NEXORA_PUBLIC_ORIGIN` and `X-Nexora-Request: 1`.
3. **Distributed Rate Limiting & Fail-Closed Design**
   - `DistributedThrottle` uses atomic Redis Lua `INCR` + `EXPIRE` and fails closed to bounded LRU `LocalThrottle` (`OrderedDict`) on `RedisError`—never failing open and never allowing throttle-table exhaustion to lock out legitimate users.
   - Enforced at both Nginx (`limit_req` zones) and FastAPI (`login`, `register`, `refresh`, `intelligence/*`, `bundles/optimize`).
4. **Request Body Limits & Proxy Hardening**
   - Middleware enforces `json_byte_limit` (1 MB) and multipart limits (`image_byte_limit + 65_536`) on both `Content-Length` and chunked/streaming `_receive` bodies (HTTP `413`).
   - Nginx sets `server_tokens off`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `proxy_hide_header X-Powered-By`, and conditional HSTS (`map $nexora_forwarded_proto $nexora_hsts`).
5. **Observability & Secret Hygiene**
   - `GET /api/v1/metrics` requires either `NEXORA_METRICS_TOKEN` (`hmac.compare_digest`) or an authenticated `ADMIN` session.
   - Structured JSON logs emit route templates and `request_id` without passwords, tokens, or private query values.
6. **Dependency Audits**
   - `npm audit --omit=dev`: `0` vulnerabilities.
   - `pip-audit`: `No known vulnerabilities found` (local/CPU-wheel packages `nexora-api 0.1.0`, `torch 2.13.0+cpu`, `torchvision 0.28.0+cpu` skipped as non-PyPI distributions).

## Residual Risks

- Email ownership verification, password recovery, and MFA are not yet integrated (deployment-dependent; documented in `PLANS.md`).
- `compose.yaml` (local dev) binds `backend` to `127.0.0.1:8000` for OpenAPI docs; production deployments must use `compose.prod.yaml`, which isolates `backend`, `postgres`, `redis`, and workers on `internal: true`.
- External TLS termination is required in front of `frontend` in production to activate `Secure` cookies and HSTS.
