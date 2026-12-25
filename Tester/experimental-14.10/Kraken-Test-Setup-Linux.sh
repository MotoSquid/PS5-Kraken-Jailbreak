#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is required. Install it with your package manager and run again."
  exit 1
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Administrator permission is needed for DNS port 53 and HTTPS port 443."
  if command -v pkexec >/dev/null 2>&1; then
    exec pkexec python3 "$(pwd)/tester_host.py" --auto
  fi
  exec sudo python3 "$(pwd)/tester_host.py" --auto
fi
python3 "$(pwd)/tester_host.py" --auto
