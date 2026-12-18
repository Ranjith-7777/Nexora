# ADR 0002 — Opaque browser sessions and explicit seller approval

**Status:** Accepted

The React app and API use the same origin through Vite locally and Nginx in
Compose. Credentials remain in host-only, HttpOnly, SameSite=Strict cookies.
The configured HTTPS origin enables Secure cookies, and production requires
HTTPS. The access cookie is scoped to `/api/v1`. The refresh cookie reaches
only `/api/v1/auth`. The browser application stores account data in React
state and lets the browser manage cookies.

Use separate 32-byte random access and refresh tokens. PostgreSQL stores their
SHA-256 digests, expiry, user, and revocation time. The default access lifetime
is ten minutes and the session expires after seven days, including after
refresh. Refresh rotates both digests inside a locked transaction. A
superseded refresh token is rejected, including when two requests race.
The React API client shares in-flight refresh requests within the page.
Logging out revokes the session in PostgreSQL and clears both cookies. New
protected requests read the current role with the session, so an approval is
effective without waiting for an embedded claim to expire.

Unsafe API requests must supply the exact configured browser Origin and
`X-Nexora-Request: 1`. Reject cross-origin requests and requests missing
either header, including authentication endpoints. Leave cross-origin browser
access disabled. Argon2id handles password hashing and password verification.
Login returns the same error for unknown users and incorrect passwords.
[OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) ·
[OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

Public registration always creates a customer. First-party operators create
new administrators with the interactive database CLI. Customers submit a
pending seller profile, then an administrator approves it in one transaction
that changes the user role and writes an audit event. Sellers retain access
to their personal account and addresses. Seller profile operations apply the
seller role and database ownership checks. The admin surface is limited to
seller application review and approval.

Database-backed sessions add a lookup to each protected request and provide
immediate revocation for subsequent requests. Deploy an ingress with TLS and
credential-attempt limits before public exposure. Email ownership verification,
password reset, MFA, and automatic expiry cleanup are follow-up work.
