#!/bin/bash
# dist/ の Mac 版を公証に出し、結果をアプリに添付する。証明書で署名してから使う。
# 認証情報は、notarytool store-credentials で保存した名前を MACOS_NOTARY_PROFILE で渡す
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
login=(--keychain-profile "$MACOS_NOTARY_PROFILE")
if [ -n "${MACOS_NOTARY_KEYCHAIN:-}" ]; then login+=(--keychain "$MACOS_NOTARY_KEYCHAIN"); fi

mkdir "$work/apps"
for dir in dist/*-darwin-*; do ditto "$dir/Sauer Paint.app" "$work/apps/${dir##*-}/Sauer Paint.app"; done
ditto -c -k "$work/apps" "$work/apps.zip"

xcrun notarytool submit "$work/apps.zip" "${login[@]}" --wait --timeout 40m --output-format json > "$work/result.json" || true
cat "$work/result.json"; echo
status=$(plutil -extract status raw -o - "$work/result.json" || true)
if [ "$status" != Accepted ]; then
  id=$(plutil -extract id raw -o - "$work/result.json" || true)
  if [ -n "$id" ]; then xcrun notarytool log "$id" "${login[@]}" || true; fi
  echo "公証に通りませんでした: $status" >&2
  exit 1
fi

for dir in dist/*-darwin-*; do
  app="$dir/Sauer Paint.app"
  xcrun stapler staple "$app"
  xcrun stapler validate "$app"
  spctl --assess --type execute --verbose=2 "$app" # ダウンロードした人の Mac と同じ検査
done
