#!/bin/sh
# Evaluate every topic, theme and dedicated facet sample in R. Usage: tests/run_all_sweeps.sh <Rscript> [topic ...]
set -eu
if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <Rscript> [topic ...]" >&2
  exit 2
fi
R="$1"; shift
if [ "$#" -gt 0 ]; then
  for t in "$@"; do tests/run_sweep.sh "$R" "tests/samples/$t.json" "${SHARDS:-6}"; done
else
  for f in tests/samples/*.json tests/sample_codes.json tests/sample_codes_facets.json; do
    tests/run_sweep.sh "$R" "$f" "${SHARDS:-6}"
  done
fi
echo "SWEEPS DONE"
