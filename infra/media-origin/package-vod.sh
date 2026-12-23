#!/usr/bin/env bash
set -euo pipefail
# Input, existing public root, business ID, unique release ID
[[ $# == 4 && $3 =~ ^[a-zA-Z0-9_-]{1,80}$ && $4 =~ ^[a-zA-Z0-9_-]{1,80}$ ]] || exit 2
src=$(realpath "$1")
root=$(realpath "$2")
business=$3
release=$4
mkdir -p "$root/$business"
cd "$root/$business"
[[ $(pwd -P) == "$root/$business" ]]
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(
  cd "$work"
  ffmpeg -nostdin -v error -i "$src" -map 0:v:0 -map '0:a:0?' \
    -vf 'scale=trunc(iw/2)*2:trunc(ih/2)*2' -c:v libx264 -pix_fmt yuv420p \
    -force_key_frames 'expr:gte(t,n_forced*4)' -c:a aac -f hls -hls_time 4 \
    -hls_playlist_type vod -hls_segment_filename "./${release}-%06d.ts" "./$release.m3u8"
  ffmpeg -nostdin -v error -xerror -i "./$release.m3u8" -f null -
)
for f in "$work"/*; do [[ ! -e "./${f##*/}" ]]; done
for f in "$work"/*; do ln "$f" "./${f##*/}"; done
node --input-type=module - "$business" "$work" <<'JS'
import {readdirSync} from 'node:fs'
const [business,dir]=process.argv.slice(2)
console.log(JSON.stringify(readdirSync(dir).map(file=>({business,file}))))
JS
