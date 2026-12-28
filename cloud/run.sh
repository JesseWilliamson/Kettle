#!/bin/sh
# Starts the Next server inside Lambda, for the Lambda Web Adapter to pass
# requests to.
export HOSTNAME=127.0.0.1
# Lambda freezes this between requests. By default the server ends a connection
# that was idle for five seconds, and does so on waking, when the adapter has
# just sent the next request on it. That request would fail.
export KEEP_ALIVE_TIMEOUT=3600000
exec node server.js
