# Osher Terminal

Source code for Osher Terminal, an Osher browser terminal interface. The repository is public; the running terminal remains private and requires authorization. New sessions use interactive Bash. Includes an iPhone-friendly on-screen keyboard, a connection indicator, terminal search and reconnect support. Production is protected by Cloudflare Access. No public demo executes a shell.

## Local development

```sh
npm ci --ignore-scripts
npm test
npm run preview
```

The preview at `http://127.0.0.1:18765` is a mock: it does not execute server commands. The source has no server credentials, Access identifiers or keys.

## Production boundary

The Node gateway verifies the Cloudflare-issued JWT and exact Origin before attaching a same-user ttyd/tmux session through private Unix sockets. Do not expose the gateway or ttyd directly to the internet. Provision owner access and process configuration outside Git. The tests exercise foreground reconnect and Access token validation. GitHub Actions validates the code; it does not deploy to the server.

See [ops notes](DEPLOYMENT.md) for the required checks before applying any production update.
