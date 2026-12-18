# Deployment and verification

- Use a supported Node release, pinned npm dependencies and the upstream-verified ttyd build. Keep the process under the authorized non-root user.
- The gateway and PTY use separate owner-only Unix sockets. Keep Cloudflare Access in front of the gateway and supply the expected hostname, team, exact audience and owner identity through protected instance configuration. Never disable Access or introduce a public listener.
- Back up the current release, check the immutable source files against the chosen commit, and stage changes before swapping live files. CSS/JS-only updates don't require restarting the session.
- Verify unauthenticated requests fail, the authenticated browser connects, and a reconnect returns to the same tmux session. Test Safari returning from the background on an actual iPhone.
- Use an existing independent maintenance session for rollback. Do not store credentials in the repository or use a production shell in CI.
