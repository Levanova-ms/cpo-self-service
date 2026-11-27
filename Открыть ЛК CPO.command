#!/bin/zsh
# Finder launches commands with a minimal PATH.
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
workspace="${0:A:h}"
python="$(command -v python3)"
if [[ -z "$python" ]]; then
  print -u2 "Для запуска ЛК нужен Python 3."
  read '?Нажмите Enter, чтобы закрыть окно.'
  exit 1
fi
"$python" "$workspace/local/server.py"
status=$?
if (( status != 0 )); then
  read '?Нажмите Enter, чтобы закрыть окно.'
fi
exit "$status"
