# メガバンク障害対応カードバトル

システムは統合された。派閥は統合されていない。

三つの旧銀行が合併した架空のメガバンクで、旧行派閥同士が障害対応を巡って争う、半協力型のカードバトルです。障害が収束すれば派閥間で勝敗が決まりますが、銀行の信用が尽きれば全員共通の敗北です。

- 遊び方: `index.html` をブラウザで開く（エンジンは `engine/` の submodule = [card-battle-engine](https://github.com/ypsilonmeister/card-battle-engine)）
- 仕様の正本: `spec-v0.3.md` / カード一覧: `cards-v0.2.md`
- 実装: `rules.js`（ルール宣言とハンドラ）/ `cards.js`（カードデータ）— エンジン本体には手を入れていません
- 検証: `node smoke.js` で CPU 同士の自動対戦100回が全件決着することと、相手指定・期限の動きを確認
- 調整: `node sim.js` で A の打ち方ごとの勝率・共通敗北率などを測る
- 画面操作の回帰確認（任意・Playwright と Chromium が必要）: `node tests/hand-navigation.js`。手札の横スクロールとキーボード操作を検証します。

旧試作（単一HTML）は `prototype/` に残しています。
