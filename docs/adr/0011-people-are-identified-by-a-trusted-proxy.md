# ADR-0011: Identify people through a trusted proxy header; a fixed person in development

- Status: Superseded by [ADR-0034](0034-epsq-is-a-desktop-application-its-server-is-the-engine.md)
- Date: 2026-12-03
- The desktop editor names the person differently: [ADR-0031](0031-on-the-desktop-the-workstation-names-the-person.md).

## Context

"Agents propose, people commit" (ADR-0007) only holds if the server can tell a person from a
script. Until M1 the API was read-only and needed no identity. Options considered:

- accounts and passwords inside EPSq — more code to write, secure and maintain;
- an authenticating reverse proxy (OIDC, e.g. oauth2-proxy or the organisation's SSO) that
  forwards the signed-in user in a header — standard, no secrets in EPSq.

## Decision

- The server identifies the person making a request from one header, named by
  `EPSQ_AUTH_HEADER` (e.g. `X-Forwarded-User`). Its value is the person's name; the server
  finds or creates the matching `epsq.agent` of kind `person`.
- In development only, `EPSQ_DEV_PERSON` names a person used when no header is configured.
  The production compose file never sets it.
- A request with no identified person can read but cannot create, change, validate, commit or
  reject change sets, nor add sources or waive findings (HTTP 401).
- LLM and script agents (M3) act through their own code paths, which create drafts as agents
  of kind `llm` or `software`; none of them can commit (ADR-0007, ledger trigger).

## Consequences

- Production needs an authenticating proxy in front of the editor that **overwrites** the
  header on every request. If the header can reach the server unfiltered, anyone can claim to
  be anyone: never expose the web or server container directly when `EPSQ_AUTH_HEADER` is set.
- Identity is a name, not a stable id from the identity provider. Renaming a person in the IdP
  creates a new agent. Acceptable for M1; revisit with multi-user work (M4).
