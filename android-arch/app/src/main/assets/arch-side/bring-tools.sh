#!/bin/sh
# Claude Code and di's chat belong to di.stro, and come by themselves the first time the phone is on a network that
# does not count megabytes (the app notes it in net-free). Typed before that, each comes at once.
# `bring-tools.sh stand` is the greeting's line: what is here.
claude() { [ -x /root/.local/bin/claude ] || [ -x /usr/bin/claude ]; }
chat() { [ -n "$(ls /root/.di/chat/opencode-*/ready 2>/dev/null)" ]; }
free() { [ "$(cat /opt/iiii/net-free 2>/dev/null)" = yes ]; }
if [ "$1" = stand ]; then
    claude && chat && exec echo 'diiii, claude'
    free && exec echo 'diiii, claude; on their way'
    exec echo 'diiii, claude; they come on Wi-Fi'
fi

# What was begun on a free network ends with it, and does not go on over the person's own megabytes.
bring() {
    setsid "$@" & it=$!
    while kill -0 $it 2>/dev/null; do
        free || kill -- -$it 2>/dev/null
        sleep 3
    done
    wait $it
}
sleep 20 # di itself starts first
tries=0
# Five times each time the app starts: a full phone, or a country Anthropic does not serve, is the same a minute later.
while [ $tries -lt 5 ]; do
    if ! free; then
        claude && chat && exit
    elif [ "$(df -m / | awk 'END { print $4 }')" -lt 1500 ]; then
        echo 'Less than 1.5 GB of room: Claude Code and the chat wait.'
        exit
    else
        tries=$((tries + 1))
        claude || bring /opt/iiii/claude --version
        # Also when it is here: a newer di may want a newer one. It says nothing then.
        bring di chat get && claude && exit
    fi
    sleep 60
done
