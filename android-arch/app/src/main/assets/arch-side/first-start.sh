#!/bin/sh
# Once per phone, beside di's first start: what Arch's packages would have done on a computer of their own
# kind, and pacman's own signing key, which is made here and never shipped.
set -e
ldconfig
systemd-sysusers
update-ca-trust
pacman-key --init
pacman-key --populate
touch /opt/iiii/first-start-done
