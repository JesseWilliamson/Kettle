#!/bin/sh
# Starts the Next server inside Lambda, for the Lambda Web Adapter to pass
# requests to.
export HOSTNAME=127.0.0.1
exec node server.js
