#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v python3 >/dev/null 2>&1; then
  echo "Python 3 is required. Install it from https://www.python.org/downloads/ and run again."
  read -n 1 -s -r -p "Press any key..."
  exit 1
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Administrator permission is needed for DNS port 53 and HTTPS port 443."
  exec sudo python3 "$(pwd)/tester_host.py" --auto
fi
python3 "$(pwd)/tester_host.py" --auto
