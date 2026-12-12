#!/bin/bash
# Creates the replica-set key on a volume. Not a committed secret.
set -eu
if [ ! -s /keyfile/mongo-keyfile ]; then
  umask 077
  head -c 756 /dev/urandom | base64 > /keyfile/mongo-keyfile
  echo >> /keyfile/mongo-keyfile
fi
# The community server image runs mongod as uid 1000.
chown 1000:1000 /keyfile/mongo-keyfile
chmod 400 /keyfile/mongo-keyfile
echo "telco-odl: mongo keyfile ready"
