#!/bin/sh
# The app's engine runs this.
for tool in claude diiii phone; do
    chmod +x /opt/iiii/$tool
    [ -e /usr/local/bin/$tool ] || ln -s /opt/iiii/$tool /usr/local/bin/$tool
done
(
    [ -f /opt/iiii/first-start-done ] || sh /opt/iiii/first-start.sh >/var/log/iiii-first-start.log 2>&1
    sh /opt/iiii/bring-tools.sh >/var/log/iiii-tools.log 2>&1
) </dev/null >/dev/null 2>&1 &
exec node /opt/iiii/start-di.mjs
