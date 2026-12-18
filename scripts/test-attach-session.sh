#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/bin" "$tmp/user/.config/osher-web-zsh"
cat > "$tmp/bin/tmux" <<'STUB'
#!/bin/sh
printf '%s\n' "$@"
STUB
chmod 700 "$tmp/bin/tmux"
# An archived profile and old login-shell environment must not affect new sessions.
: > "$tmp/user/.config/osher-web-zsh/.zshrc"
check_argv() {
  expected=$(printf '%s\n' new-session -A -s "$1" -n Terminal -c "$tmp/user" /bin/bash -i)
  actual=$(HOME="$tmp/user" PATH="$tmp/bin:$PATH" OSHER_TERMINAL_SESSION="$2" \
    SHELL=/usr/bin/zsh ZDOTDIR="$tmp/user/.config/osher-web-zsh" sh scripts/attach-session.sh)
  [ "$actual" = "$expected" ]
}
check_argv osher-web ''
check_argv test_session-2 test_session-2
if OSHER_TERMINAL_SESSION='x;bad' sh scripts/attach-session.sh >/dev/null 2>&1; then exit 1; fi
if OSHER_TERMINAL_SESSION="$(printf '%065d' 0)" sh scripts/attach-session.sh >/dev/null 2>&1; then exit 1; fi
if sh scripts/attach-session.sh bad >/dev/null 2>&1; then exit 1; fi
echo "Exact create-or-attach argv, Bash-only first shell and invalid argument rejection passed."
