#!/bin/sh
# Claude Code and di's chat belong to di.stro, and come by themselves the first time the phone is on a network that
# does not count megabytes (the app notes it in net-free). Typed before that, each comes at once.
claude=/root/.local/bin/claude
sleep 20 # di itself starts first
while :; do
    if [ "$(cat /opt/iiii/net-free 2>/dev/null)" = yes ]; then
        [ -x $claude ] || /opt/iiii/claude --version
        # Also when it is here: a newer di may want a newer one. It says nothing then.
        di chat get && [ -x $claude ] && exit
    elif [ -x $claude ] && [ -f /root/.di/chat/ready ]; then
        exit
    fi
    sleep 60
done
