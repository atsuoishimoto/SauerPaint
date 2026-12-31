#!/bin/bash
# Homebrew の cask を作り、この Mac の tap に置いて、実際に入れて確かめる。
#   build/cask.sh バージョン arm64版のzip x64版のzip [--local]
# ふだんは、公開したリリースの zip を入れ、公証も確かめる。--local は、リリースせずに手元の zip を入れる。
# /Applications の Sauer Paint を入れ替えて最後に消すので、GitHub Actions で使う
set -euo pipefail
version=$1 arm=$2 intel=$3 mode=${4:-}
cask=atsuoishimoto/tap/sauer-paint
tap="$(brew --repository)/Library/Taps/atsuoishimoto/homebrew-tap"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sha() { shasum -a 256 "$1" | cut -d ' ' -f 1; }

if [ "$mode" = --local ]; then
  base="file://$work"
  cp "$arm" "$work/Sauer-Paint-$version-mac-arm64.zip"
  cp "$intel" "$work/Sauer-Paint-$version-mac-x64.zip"
  git init -q "$tap"
else
  base='https://github.com/atsuoishimoto/SauerPaint/releases/download/v#{version}'
  # 公証を受けていない版は、入れても開けないので配らない
  for zip in "$arm" "$intel"; do
    ditto -x -k "$zip" "$work/${zip##*/}.d"
    app=$(echo "$work/${zip##*/}.d"/*/"Sauer Paint.app")
    xcrun stapler validate "$app"
    spctl --assess --type execute --verbose=2 "$app"
  done
  git clone -q https://github.com/atsuoishimoto/homebrew-tap.git "$tap" # 空のリポジトリでもよい
fi

mkdir -p "$tap/Casks"
cat > "$tap/Casks/sauer-paint.rb" <<CASK
# このファイルは SauerPaint のリリースのたびに作り直される。直すときは SauerPaint の build/cask.sh を変える
cask "sauer-paint" do
  arch arm: "arm64", intel: "x64"

  version "$version"
  sha256 arm:   "$(sha "$arm")",
         intel: "$(sha "$intel")"

  url "$base/Sauer-Paint-#{version}-mac-#{arch}.zip"
  name "Sauer Paint"
  desc "Image editor for annotating screenshots"
  homepage "https://github.com/atsuoishimoto/SauerPaint"

  depends_on macos: :ventura

  app "Sauer Paint-darwin-#{arch}/Sauer Paint.app"

  uninstall quit: "io.github.atsuoishimoto.sauerpaint"

  zap trash: [
    "~/Library/Application Support/Sauer Paint",
    "~/Library/Caches/Sauer Paint",
    "~/Library/Preferences/io.github.atsuoishimoto.sauerpaint.plist",
    "~/Library/Saved Application State/io.github.atsuoishimoto.sauerpaint.savedState",
  ]
end
CASK
cat "$tap/Casks/sauer-paint.rb"

brew install --cask "$cask"
test "$(defaults read "/Applications/Sauer Paint.app/Contents/Info" CFBundleShortVersionString)" = "$version"
brew style --cask "$cask"
if [ "$mode" != --local ]; then brew audit --cask "$cask"; fi
brew uninstall --cask --zap "$cask"
test ! -e "/Applications/Sauer Paint.app"
