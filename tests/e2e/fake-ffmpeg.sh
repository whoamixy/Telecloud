#!/bin/bash
# Test double for FFmpeg: copies input → output so the pipeline (convert → upload → index → stream) can be exercised
# without the real encoder. Real conversions use the genuine ffmpeg binary in production.
if [ "$1" = "-version" ]; then echo "fake-ffmpeg"; exit 0; fi
args=("$@")
out="${args[${#args[@]}-1]}"
in=""
for ((i=0;i<${#args[@]};i++)); do
  if [ "${args[$i]}" = "-i" ]; then in="${args[$((i+1))]}"; fi
done
cp "$in" "$out"
