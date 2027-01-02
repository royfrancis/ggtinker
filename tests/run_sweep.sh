#!/bin/sh
# Evaluate sample plots in R, sharded over N processes.
# Usage: tests/run_sweep.sh <Rscript> <samples.json> [shards]   e.g. tests/run_sweep.sh "$(which Rscript)" tests/samples/geoms.json 4
set -eu
if [ "$#" -lt 2 ] || [ "$#" -gt 3 ]; then
  echo "Usage: $0 <Rscript> <samples.json> [shards]" >&2
  exit 2
fi
R="$1"; FILE="$2"; N="${3:-4}"
case "$N" in
  ''|*[!0-9]*) echo "shards must be a positive integer" >&2; exit 2 ;;
esac
if [ "$N" -eq 0 ]; then
  echo "shards must be a positive integer" >&2
  exit 2
fi
if [ ! -f "$FILE" ]; then
  echo "Sample file not found: $FILE" >&2
  exit 2
fi
OUT=$(mktemp -d "${TMPDIR:-/tmp}/ggtinker-sweep.XXXXXX")
trap 'rm -rf "$OUT"' 0
pids=""
i=0
while [ "$i" -lt "$N" ]; do
  EVAL_SHARD="$i/$N" "$R" tests/eval_codes.R "$FILE" > "$OUT/$i.log" 2>&1 &
  pids="$pids $!"
  i=$((i + 1))
done
status=0
for pid in $pids; do
  if ! wait "$pid"; then status=1; fi
done
echo "== $FILE"
awk '!/OMP|^ggplot2 |geom_smooth\(\)|^TOTAL|using formula|samples, 0 errors, 0 warnings-only/' "$OUT"/*.log
if ! awk -v expected="$N" '/^TOTAL / {n++; s+=$2; e+=$4; w+=$6}
  END {
    if (n != expected) {print "Incomplete sweep results: " n " of " expected " shards reported totals"; exit 1}
    print "totals: " s+0 " samples, " e+0 " errors, " w+0 " warnings-only"
    if (e > 0) exit 1
  }' "$OUT"/*.log; then status=1; fi
if [ "$status" -ne 0 ]; then echo "Sweep failed: $FILE" >&2; fi
exit "$status"
