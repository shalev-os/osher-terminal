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
out=$(HOME="$tmp/user" PATH="$tmp/bin:$PATH" sh scripts/attach-session.sh)
printf '%s\n' "$out" | grep -x new-session
printf '%s\n' "$out" | grep -x -- -A
printf '%s\n' "$out" | grep -x osher-web
printf '%s\n' "$out" | grep -x /bin/bash
if [ -x /usr/bin/zsh ]; then
  : > "$tmp/user/.config/osher-web-zsh/.zshrc"
  out=$(HOME="$tmp/user" PATH="$tmp/bin:$PATH" sh scripts/attach-session.sh)
  printf '%s\n' "$out" | grep -x /usr/bin/zsh
  printf '%s\n' "$out" | grep -x "ZDOTDIR=$tmp/user/.config/osher-web-zsh"
fi
if OSHER_TERMINAL_SESSION='x;bad' sh scripts/attach-session.sh >/dev/null 2>&1; then exit 1; fi
if sh scripts/attach-session.sh bad >/dev/null 2>&1; then exit 1; fi
echo "Create-or-attach argv, profile selection and invalid argument rejection passed."
