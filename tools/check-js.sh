#!/bin/sh
# Syntax-check every UI script. `node --check file.js` skips ES modules on Node 22 (it exits 0
# even on a syntax error), so pack modules are fed in on stdin as a module instead.
status=0
for file in ui/classic/*.js ui/classic/pages/*.js ui/wallboard/*.js ui/pocket/*.js ui/modbench/*.js ui/roster/*.js ui/stationcontrol/*.js; do
  node --input-type=module --check < "$file" 2> /tmp/check-js.$$ || { echo "$file:"; cat /tmp/check-js.$$; status=1; }
done
for file in ui/explorer/*.js ui/_app/*.js tools/preview/stub.js; do
  node --check "$file" || status=1
done
rm -f /tmp/check-js.$$
exit $status
