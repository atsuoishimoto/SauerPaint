'use strict';
// npm run package:mac のあとに動き、dist/ の Mac 版に署名する。
// MACOS_SIGNING_IDENTITY に証明書の名前があればそれで署名し、なければ証明書を使わない署名(ad-hoc)にする
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const dist = path.join(__dirname, '..', 'dist');
const identity = process.env.MACOS_SIGNING_IDENTITY || '-', adhoc = identity === '-';

// どちらの署名でも hardened runtime を有効にする。公証に必要で、ふだんのテストでも同じ制限のもとで動かすため。
// ad-hoc には作者の情報がなく、自分の中のライブラリーも別の作者のものとして拒まれるので、その検査だけを外す
const entitlements = ['com.apple.security.cs.allow-jit', ...(adhoc ? ['com.apple.security.cs.disable-library-validation'] : [])];

(async () => {
  const { sign } = await import('@electron/osx-sign');
  const apps = fs.readdirSync(dist).filter((d) => /-darwin-/.test(d)).map((d) => path.join(dist, d, 'Sauer Paint.app'));
  if (!apps.length) throw new Error('dist/ に Mac 版がありません');
  for (const app of apps) {
    await sign({
      app, identity, platform: 'darwin', identityValidation: !adhoc, preAutoEntitlements: false, preEmbedProvisioningProfile: false,
      optionsForFile: () => ({ hardenedRuntime: true, entitlements: [...entitlements], ...(adhoc && { timestamp: 'none' }) }),
    });
    execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
    console.log(`${adhoc ? 'ad-hoc で' : '証明書で'}署名しました: ${path.relative(process.cwd(), app)}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
