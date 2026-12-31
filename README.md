# Sauer Paint 0.10.0（試作版）

Windows 10 / 11（64ビット）と、Apple シリコンの Mac 用の画像加工アプリです。スクリーンショットなどの画像に、図形や文字を描き込めます。

## 使い方

1. zip を展開し、`Sauer Paint.exe` を実行します。インストールは不要です。
   署名がないため「WindowsによってPCが保護されました」と出ることがあります。
2. 「ファイルを開く」で画像を選ぶか、画像をドロップするか、`Ctrl + V` で貼り付けます。
3. 描き込んで `Ctrl + Shift + C` でコピー、`Ctrl + S` で保存します。

Mac での始め方と違いは「[Mac で使う](#mac-で使う)」にあります。

もう一度起動すると、新しいウィンドウが開きます。色ボタンの色と欄の幅は、すべてのウィンドウで共通です。
タスクバーのアイコンの右クリックから、次の操作もできます。同じメニューの「Sauer Paint」を選ぶと、新しいウィンドウが開きます。

- クリップボードから作成: クリップボードの画像を開きます。画像がなければ、そのことを知らせるだけでウィンドウは開きません。
- スクリーンショット(ウィンドウ): クリックしたウィンドウを撮って、編集を始めます。ほかのウィンドウに隠れた部分は写りません。
- スクリーンショット(四角形): ドラッグした範囲を撮って、編集を始めます。

どちらのスクリーンショットも、Enter でその画面全体を撮り、Esc か右クリックで中止します。Sauer Paint のウィンドウは写りません。

ウィンドウをすべて閉じても常駐します。通知領域のアイコンを右クリックすると、同じ操作と「終了」を選べます。

| 操作 | キー |
|---|---|
| 選択 / 切り抜き | V / C |
| 四角 / 円 / 矢印 / 直線 | R / O / A / L |
| 曲線 / ペン / マーカー / 文字 / 吹き出し / モザイク | B / P / H / T / S / M |
| 前面へ / 背面へ | Ctrl + ] / Ctrl + [ |
| 最前面へ / 最背面へ | Ctrl + Shift + ] / Ctrl + Shift + [ |
| 文字の確定（Enterは改行） | Ctrl + Enter または Esc |
| 文字の打ち直し | 選択ツールでダブルクリック |
| 正方形・45度に揃える | Shift を押しながらドラッグ |
| 拡大縮小 / 移動 | Ctrl + ホイール / Space + ドラッグ |
| 編集データの保存 | Ctrl + Shift + S |
| 新しいウィンドウ | Ctrl + N |
| ファイルを開く / 最近使った項目 | Ctrl + O / Ctrl + Shift + O |

### 最近使ったファイルとフォルダー

開いたり保存したりしたファイル（10件まで）と、その場所のフォルダー（6件まで）が、起動直後の画面と「最近使った項目」に出ます。
ファイルを選ぶとすぐに開き、フォルダーを選ぶとその場所からファイルを選べます。
一覧はこのパソコンの中だけに保存します。「一覧を消す」で消せます。

### 元の画像の差し替えとキャンバス

レイヤー欄の下にある「元の画像」の「差し替え」で、図形とレイヤーを残したまま、元の画像だけを別の画像に替えられます。
キャンバスは新しい画像の大きさになり、図形の位置と大きさは変わりません。モザイクの位置も変わらないので、隠したい場所が隠れているか確認してください。

その下の「キャンバス」の「変更」で、画像と図形の大きさを変えずに、キャンバスだけを広げたり狭めたりできます。
背景色も選べます。広げた余白と、PNGなどの透けている部分に、その色が付きます。
「なし（透明）」のときは透けたままになり、画面には市松模様で表示します。JPEGで保存すると白になります。

### 画面右の欄の幅

プロパティ欄とレイヤー欄は、左端の境界をドラッグすると幅を変えられます。ダブルクリックで元の幅に戻ります。
変えた幅は次の起動でも使います。

### 設定

右端の「設定」から、スタートメニューとデスクトップに Sauer Paint のショートカットを追加できます。
ショートカットは、追加したときに使っていた Sauer Paint を起動します。フォルダーを移動したり別の版に替えたりしたら、もう一度追加してください。

画像ファイル（PNG、JPEG、WebP、BMP、GIF）の右クリックの「プログラムから開く」に、Sauer Paint を候補として追加することもできます。
今のユーザーのレジストリ（`HKEY_CURRENT_USER\Software\Classes`）だけに書き、既定のアプリは変えません。「候補から削除」で消せます。

### ベジエ曲線

クリックで角の点、ドラッグで曲線の点を置きます。Enter か、最後の点をもう一度クリックすると完成します。
最初の点をクリックすると閉じた形になります。Backspace で直前の点を取り消せます。

完成後は選択ツールで、点とハンドルをドラッグして形を変えられます。

- 線をダブルクリック：点を追加
- 点をダブルクリック：角と曲線を切り替え
- Alt + クリック：点を削除
- Alt を押しながらハンドルをドラッグ：片側だけ動かす

### 画像を重ねる

画像を開いた状態で Ctrl + V、画像ファイルのドロップ、または「画像」(I) で、別の画像を上に置けます。
図形と同じように、移動、変形、不透明度、枠線、角の丸み、レイヤー、描画順を変えられます。
角のドラッグは比率を保ち、Shift を押すと自由に変形できます。モザイクは下に置いた画像にもかかります。
編集する画像そのものを変えるときは「開く」を使います。

### 文字の貼り付けとフォント

クリップボードの中身が文字なら、Ctrl + V で文字として貼り付けます。画像と文字の両方が入っているときは画像を優先します。
画像の幅に収まらない行は折り返します。文字のフォント、太字、斜体は、画面右の設定欄で変えられます。

### 色

色ボタンは16個あり、最初は基本の16色です。クリックでその色を使います。
ダブルクリックか右クリックで色ダイアログが開き、そのボタンの色を好きな色に変えられます。変えた色は次の起動でも残ります。

四角は「背景」と「枠線」の色を別々に選べます。斜線の見本で「なし」にできますが、両方をなしにはできません。

### 文字の背景と枠線

文字を選ぶか文字ツールにすると、色見本の上に「文字」「背景」「枠線」が出ます。
変えたいものを選んでから色を押します。斜線の見本で「なし」に戻ります。

### 吹き出し

「吹き出し」(S) でドラッグすると吹き出しができ、そのまま文字を入力できます。文字は幅に合わせて折り返し、入りきらないときは吹き出しが下に広がります。
入力を終えると、しっぽの先に丸い点が出ます。ドラッグして、指したい場所に合わせてください。先を吹き出しの中に入れると、しっぽは消えます。
文字、背景、枠線の色と、フォント、文字サイズ、角の丸みを変えられます。背景と枠線の両方をなしにはできません。

### レイヤー

画像を開くと、画面の右端に「レイヤー」の列が出ます。色のついた行が描き込み先です。名前はダブルクリックで変更できます。
非表示のレイヤーは、コピーや保存した画像にも入りません。
描画順は、図形かレイヤー欄の図形名を右クリックして変えます。変更はレイヤーの中で働きます。モザイクは、隠した内容が見えないよう常に不透明です。

編集データ（`.sauerpaint`）には、切り抜く前・モザイクをかける前の元画像が入っています。
人に渡すときは PNG か JPEG で保存してください。

## Mac で使う

Mac版は、実機での確認が済んでいない試作です。Apple シリコン（M1 以降）の Mac で動きます。Intel の Mac には対応していません。

Mac版を含む最初のリリースを公開したあとは、[Homebrew](https://brew.sh/) で入れられます。

    brew install --cask atsuoishimoto/tap/sauer-paint
    brew upgrade --cask sauer-paint            # 新しい版にする
    brew uninstall --cask --zap sauer-paint    # 設定も含めて消す

Homebrew を使わないときは、次の手順で入れます。

1. 名前に `mac-arm64` の付いた zip を展開します。
2. `Sauer Paint.app` を「アプリケーション」フォルダーに移して開きます。
   リリースで配布する版は、Apple の公証を受けています。自分でビルドした版や、テストのたびに作られる `unsigned` の付いた版は公証を受けていないため、ほかの Mac では最初に「システム設定」の「プライバシーとセキュリティ」で「このまま開く」を選ぶ必要があります。
3. スクリーンショットを撮るときは、「システム設定」の「プライバシーとセキュリティ」の「画面収録」で Sauer Paint をオンにし、起動し直してください。
   公証を受けていない版では、新しい版に替えると、もう一度許可が必要になることがあります。

Windows版との違いは次のとおりです。

- キーは `Ctrl` の代わりに `Command`、`Alt` の代わりに `Option` を使います。やり直しは `Shift + Command + Z` です。
- 「クリップボードから作成」とスクリーンショットは、メニューバーのアイコン、「ファイル」メニュー、Dock のアイコンの右クリックから選びます。
- ウィンドウをすべて閉じても終了しません。終了は `Command + Q` です。
- 画像ファイルを右クリックした「このアプリケーションで開く」の候補には、設定をしなくても出ます。
- ウィンドウを専用の画面に広げるフルスクリーンには対応していません。

## 表示言語

Windows や macOS の表示言語が日本語なら日本語、それ以外なら英語で表示します。`npm start -- --lang=en` のように `--lang` を付けて起動すると、表示言語を指定できます。

文字列は `src/locales/ja.json` と `src/locales/en.json` にあります。2つのファイルには同じキーを入れてください。

## ライセンス

Copyright (C) 2026 atsuoishimoto

Sauer Paint は自由ソフトウェアです。Free Software Foundation が公開している GNU General Public License のバージョン2、またはそれ以降の任意のバージョンの条件で、再配布と改変ができます(SPDX識別子: `GPL-2.0-or-later`)。無保証です。全文は [LICENSE](LICENSE) にあります。

配布するWindows版とMac版には Electron と Chromium が入っています。これらには、それぞれのライセンスが適用されます。内容は、展開したフォルダーの `LICENSE` と `LICENSES.chromium.html` にあります。

## 開発

    npm install
    npm start
    npm test          # 実際に起動して操作するテスト
    npm run package   # dist/ に Windows 版を作る
    npm run test:package   # 作った版が起動することを確かめる

Mac では次も使います。

    npm run test:mac       # Mac だけにある動作のテスト
    npm run package:mac    # dist/ に Mac 版を作る

### リリース

`package.json` のバージョンに `v` を付けたタグをpushすると、GitHub Actionsがリリースを作ります。バージョンが `0.9.0` なら、タグは `v0.9.0` です。

    npm version 0.9.1 --no-git-tag-version   # package.json と package-lock.json のバージョンを変える
    git commit -am "Release 0.9.1"
    git tag v0.9.1
    git push origin main v0.9.1

テスト、ビルド、起動の確認がすべて成功したときだけ、zipを付けたリリースを公開します。タグとバージョンが違うときは、そこで止まります。`v0.9.1-beta.1` のように `-` を含むタグは、プレリリースになります。

GitHubのActionsの画面で「release」を手動で実行すると、リリースを作らずにビルドだけを試せます。Mac版の署名と公証も本番と同じように行います。zipは実行結果の画面から7日間ダウンロードできます。

### Mac版の署名と公証

リリースのMac版は、「Developer ID Application」の証明書で署名し、Appleの公証を受けます。必要な値は、リポジトリの `sign_macos` という環境のSecretsに置きます。足りないときや証明書の期限が切れているときは、そこで止まり、Windows版も含めてリリースを作りません。Secretsを直したあと、失敗したジョブだけを再実行できます。通常のテストはSecretsを使いません。

| 名前 | 値 |
|---|---|
| `MACOS_CERTIFICATE_P12` | 証明書と秘密鍵を書き出した .p12 を、base64 にしたもの |
| `MACOS_CERTIFICATE_PASSWORD` | .p12 を書き出すときに付けたパスワード |
| `MACOS_SIGNING_IDENTITY` | 証明書の名前。`Developer ID Application: 名前 (チームID)` の全体 |
| `MACOS_NOTARY_APPLE_ID` | Apple Developer Program に登録した Apple Account のメールアドレス |
| `MACOS_NOTARY_TEAM_ID` | 10文字のチームID |
| `MACOS_NOTARY_PASSWORD` | 公証用の「アプリ用パスワード」。Apple Account のパスワードではありません |

証明書のあるMacで、次の順に登録します。

1. 「キーチェーンアクセス」の「自分の証明書」で「Developer ID Application」の証明書を右クリックし、.p12 で書き出します。ここでは `~/Desktop/cert.p12` とし、パスワードを付けます。
2. [Apple Account](https://account.apple.com/) の「サインインとセキュリティ」で、アプリ用パスワードを作ります。
3. ターミナルで次を実行します。`gh secret set` は値の入力を求めるので、値はコマンドの履歴に残りません。証明書の名前は `security find-identity -v -p codesigning` で確かめられます。

        R=atsuoishimoto/SauerPaint
        gh api -X PUT repos/$R/environments/sign_macos
        base64 -i ~/Desktop/cert.p12 | gh secret set MACOS_CERTIFICATE_P12 --env sign_macos --repo $R
        gh secret set MACOS_CERTIFICATE_PASSWORD --env sign_macos --repo $R
        gh secret set MACOS_SIGNING_IDENTITY --env sign_macos --repo $R
        gh secret set MACOS_NOTARY_APPLE_ID --env sign_macos --repo $R
        gh secret set MACOS_NOTARY_TEAM_ID --env sign_macos --repo $R
        gh secret set MACOS_NOTARY_PASSWORD --env sign_macos --repo $R

4. `~/Desktop/cert.p12` を消します。
5. GitHubのActionsの画面で「release」を手動で実行し、`build-mac` が成功することを確かめます。
6. 実行結果の `package-mac` をMacにダウンロードして展開し、警告なしで開けることと、画面収録を許可してスクリーンショットを撮れることを確かめます。

証明書を更新したら、`MACOS_CERTIFICATE_P12` と `MACOS_CERTIFICATE_PASSWORD` を登録し直します。名前が変わったときは `MACOS_SIGNING_IDENTITY` も直します。

手元のMacで署名だけを試すときは、証明書の名前を渡してビルドします。公証は受けないので、作ったMacでの動作の確認に使います。

    MACOS_SIGNING_IDENTITY="Developer ID Application: 名前 (チームID)" npm run package:mac

### Homebrewのtap

リリースを公開すると、続けて `cask` ジョブが [homebrew-tap](https://github.com/atsuoishimoto/homebrew-tap) の `Casks/sauer-paint.rb` を新しい版に書き換えます。その前に、公開したzipが公証を受けていることと、`brew install` で入れられることを確かめます。失敗したときはtapを変えません。リリースはそのまま残ります。鍵などの設定が原因なら、直してからこのジョブだけを再実行できます。`build/cask.sh` を直したときは、次のリリースから反映されます。プレリリースのときは動きません。

caskの内容を変えるときは、tapではなく `build/cask.sh` を直します。

tapへの書き込みには、`homebrew-tap` だけに使えるデプロイキーを使います。秘密鍵は、このリポジトリのSecretsの `HOMEBREW_TAP_DEPLOY_KEY` に置きます。ないときは警告を出してtapの更新だけを飛ばします。登録するには、`gh` にログインしたMacのターミナルで次を実行します。鍵は画面に出ず、手元にも残りません。

    (
      set -e
      d=$(mktemp -d)
      trap 'rm -rf "$d"' EXIT
      ssh-keygen -q -t ed25519 -N '' -C 'SauerPaint release' -f "$d/key"
      gh repo deploy-key add "$d/key.pub" --allow-write --title 'SauerPaint release' --repo atsuoishimoto/homebrew-tap
      gh secret set HOMEBREW_TAP_DEPLOY_KEY --repo atsuoishimoto/SauerPaint < "$d/key"
    )

鍵に期限はありません。やめるときは、`homebrew-tap` の「Settings」の「Deploy keys」で消します。

## 設定の保存先

Windowsでは、設定とキャッシュを別のフォルダーに置きます。

- 設定: `%APPDATA%\Sauer Paint`（`settings.json` に色や線の太さ、欄の幅。`recent.json` に最近使った項目）
- キャッシュ: `%TEMP%\Sauer Paint`（アプリを終了していれば、消しても作り直されます）

Macでは、設定は `~/Library/Application Support/Sauer Paint`、キャッシュは `~/Library/Caches/Sauer Paint` です。
