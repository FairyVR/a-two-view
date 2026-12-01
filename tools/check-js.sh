#!/bin/sh
# Syntax-check every UI script: each folder under ui/, the UI tests and the preview stub.
# A folder whose HTML loads type="module" is checked as ES modules, the rest as classic scripts.
# `node --check file.js` skips ES modules on Node 22 (it exits 0 even on a syntax error), so
# modules are fed in on stdin as a module instead.
#   sh tools/check-js.sh --list    print "<mode> <file>" for each script instead of checking
status=0
check() { # mode file
  if [ "$list" ]; then echo "$1 $2"; return; fi
  if [ "$1" = module ]; then
    out=$(node --input-type=module --check < "$2" 2>&1) || { echo "$2:"; echo "$out"; status=1; }
  else
    node --check "$2" || status=1
  fi
}
[ "$1" = --list ] && list=1
for dir in ui/*/; do
  [ "$dir" = ui/tests/ ] && continue
  mode=classic
  grep -qs 'type="module"' "$dir"*.html && mode=module
  # shortcut: splits on spaces, fine while script names are kebab-case.
  for file in $(find "$dir" -name '*.js' | sort); do check "$mode" "$file"; done
done
for file in ui/tests/*.mjs; do check module "$file"; done
check classic tools/preview/stub.js
for file in crates/web/static/*.js; do check classic "$file"; done
exit $status
