#!/bin/sh
# ttyd runs this as its authorized unprivileged user, with no client-supplied arguments.
set -eu
[ "$#" -eq 0 ] || { echo "Session launcher does not accept client arguments." >&2; exit 64; }
[ "$(id -u)" -ne 0 ] || { echo "Refusing to start a privileged shell." >&2; exit 77; }
name=${OSHER_TERMINAL_SESSION:-osher-web}
case "$name" in
  ''|*[!abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-]*)
    echo "Invalid terminal session name." >&2; exit 64 ;;
esac
[ "${#name}" -le 64 ] || { echo "Terminal session name is too long." >&2; exit 64; }
start_dir=${HOME:?Missing home directory}
zdotdir="$start_dir/.config/osher-web-zsh"
# One tmux operation both creates and attaches; simultaneous reconnects reuse it.
# A genuinely lost session gets a new shell, not reconstructed history.
if [ -x /usr/bin/zsh ] && [ -r "$zdotdir/.zshrc" ]; then
  exec tmux new-session -A -s "$name" -n Zsh -c "$start_dir" /usr/bin/env "ZDOTDIR=$zdotdir" /usr/bin/zsh -i
fi
exec tmux new-session -A -s "$name" -n Terminal -c "$start_dir" /bin/bash -i
