#!/bin/sh
# The app's engine runs this.
[ -f /opt/iiii/first-start-done ] || (sh /opt/iiii/first-start.sh >/var/log/iiii-first-start.log 2>&1 </dev/null &)
exec node /opt/iiii/start-di.mjs
