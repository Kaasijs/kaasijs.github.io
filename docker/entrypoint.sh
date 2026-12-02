#!/bin/sh
# ssh refuses a key file that is group/world readable or owned by someone else, and a mounted secret often is: use a private copy.
set -e
if [ -f /run/secrets/box_key ]; then
  install -m 600 /run/secrets/box_key "$HETZNER_SSH_KEY_PATH"
else
  echo "no key at /run/secrets/box_key: the Storage Box cannot be reached (see docker-compose.yml)" >&2
fi
exec "$@"
