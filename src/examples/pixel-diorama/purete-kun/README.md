# purete-kun

ピュルテくん（SINN PURETÉ）の 3D 部品一式。**正式な見た目 = v2 の形 + 毛**（2026-12-08 決定）。ゼリー・普通の材質にも切り替えられる。
sinn-purete の試験画面（`?piece=purete-lab`）と**画素単位で同じ見た目**になることを確かめてある（下の「同じ見た目の確かめ方」）。

## 中身

- `assets/purete-kun-v2.glb`（3.9MB。テクスチャなし）: 形・骨・動き（idle・walk）・目・鼻・口。次のものも入っている:
  - 毛の層用の粗い体 `BodyFur`
  - 前もって測った頂点ごとの厚み `_PK_THICK_SOLID`
  - 腕と耳を動かす骨（`{L,R}_PK_Arm_Root/Tip/Mid1/Mid2`・`{L,R}_PK_Ear_Base/Tip`）
  - 腕を上げたときに体の側面のへこみを戻す量 `_PK_FILL`・`_PK_FILLN`
- `src/PureteKun.tsx`: 部品本体（読み込み・材質・揺れ・触る反応・視線・まばたき・動き）
- `src/pureteFur.ts`（毛）・`pureteJelly.ts`（ゼリー）・`pureteMatte.ts`（普通の材質）・`pureteSoft.ts`（揺れ・触ったへこみ・腕を上げたときのへこみ戻し）・`pureteShape.ts`（厚み）・`pureteFace.ts`（顔の種類ごとの値）・`pureteLimbs.ts`（手を振る・耳）
- `src/PureteStage.tsx`・`pureteStudio.ts`: 撮影台（光・映り込みの光の箱・トーンマッピング・霧・背景・床）と、Canvas の設定 `PURETE_CANVAS`
- `src/FrameCap.tsx`: 描く回数の上限（触っている間 60 回/秒、3 秒触らなければ 30 回/秒）

## 必要なもの

- three `^0.187`・@react-three/fiber `^9`・React `^19`（peerDependencies。ほかのライブラリは要らない）
- WebGL2
- glb の場所は `new URL("../assets/purete-kun-v2.glb", import.meta.url)` で決めている。Vite・webpack 5 はそのまま書き出しに含める。ほかの道具なら glb を公開の場所に置いて `src` で渡す

## 入れ方

どちらか。

1. **コピー（いちばん確実）**: このフォルダごと案件に置き、`import { … } from "./purete-kun/src"`
2. **場所で参照**: Vite の `resolve.alias` で `"purete-kun"` をこのフォルダの `src/index.ts` に向ける（sinn-purete はこの形）。案件の外のフォルダを読むときは、three が 2 つ読み込まれないように `resolve.dedupe: ["three", "react", "react-dom", "@react-three/fiber"]` を足す

## 使い方（いちばん短い形）

```tsx
import { Canvas } from "@react-three/fiber";
import { Suspense } from "react";
import { FrameCap, PureteKun, PureteStage, PURETE_BACK_LIGHT, PURETE_CANVAS } from "./purete-kun/src";

<Canvas {...PURETE_CANVAS} camera={{ fov: 24, position: [0, 1.27, 6] }} onCreated={({ camera }) => camera.lookAt(0, 1.06, 0)}>
  <FrameCap />
  <PureteStage />
  <Suspense fallback={null}>
    <PureteKun backLight={PURETE_BACK_LIGHT} />
  </Suspense>
</Canvas>;
```

- 自分の場面に置くとき: `<PureteStage backdrop={false} floor={false} />` で光と環境だけ使える。光を自分で置くなら、`STAGE` の値に合わせるか、`backLight` に場面の裏からの光を渡す（毛・ゼリーの見え方は光と映り込みで大きく変わる）
- 材質: `look="fur"`（初めの値）・`"jelly"`・`"matte"`
- 口: `mouth="neutral"`（人の形）・`"smile"`（にっこり ω）・`"open"`（口を開ける）・`"munch"`（もぐもぐ）。切り替えると約 0.2 秒でなめらかに移る。顔の `sheet` のときだけ効く
- 動き: `clip="idle" | "walk"`。揺れ `wobble`、触る `touchable`、視線 `follow`、腕 `armsDown`。`ref` で `poke(point, power)`・`blow(dir, power)`
- 手を振る: `wave`（true の間、キャラクターの右手を肩から横へ上げて振る。false で下ろす）。耳: `ears`（初めは true。ときどきひとりでにぴょこっと動く）、`ref` の `twitch(side?, power?)` で動かす（`"L"` = キャラクターの左耳、渡さなければ両方）。腕と耳の骨が無い glb では何もしない
- 大きさ・置き場所: `height`（身長。初めは glb のまま 約 1.75）・`position`・`rotationY`。足もとが原点、正面が +z

## 軽さの設定（実機で確かめた値）

- `PURETE_CANVAS`: `frameloop: "demand"`（`FrameCap` が決めた回数だけ描く）、解像度の上限 2 倍（指で触る端末は 1.5 倍）、柔らかい影、MSAA
- 指で触る端末（`COARSE`）: 毛の層 12 枚（PC 20 枚）、影の細かさ 1024
- 層の数を変える: 読み込む前に `FUR.shells = 8` など
- 実測（iPhone 16 Pro・Safari、2026-12-08）: 表示まで 3.6 秒（うちシェーダーの準備 2.3 秒）、1 回の描画 7ms、撫でても止まらない、端末は暖かい程度。古い iPhone・安い Android は未確認
- **最初の描画の約 2 秒は画面の処理が止まる。** ローディングは CSS の `transform`・`opacity` だけで動かすか、three の `compileAsync` で先に準備する

## 主な値の置き場所

- 毛: `src/pureteFur.ts` の `FUR`（層の数・長さ 0.05・細かさ 105・房 34・垂れ 0.6・根元 0.7・先 1.06 ほか）
- 色: `src/pureteFace.ts` の `FACES.sheet.color`（上 `#C598EE` → 下 `#8A9CE6`）
- 口: `src/pureteMouth.ts` の `MOUTH`（線の太さ 0.0055、中の色 `#3A1B3C`、形ごとの値 `shapes`、もぐもぐの速さ 3.2 回/秒）。元の glb の口の線は使わず、顔の面に沿って作り直した線と中身を描く
- 手を振る・耳: `src/pureteLimbs.ts` の `LIMBS`（`wave`: 振る手 `"R"`・上げる角度 2.0 ラジアン・前へ 0.2・振る幅 0.25・先の遅れ 0.35・振る回数 2 回/秒・へこみを戻す角度 0.2〜0.9。`ear`: ばね 4.2 回/秒・減り方 0.22・ぴょこの強さ 10・ひとりでに動く間隔 3.5〜8 秒）
- 光と環境: `src/PureteStage.tsx` の `STAGE`（主の光 左上手前 2.4、裏の光 右奥上 `#FFF1E6` 2.6、環境 0.5、霧 10〜26、トーンマッピング Neutral）、光の箱は `src/pureteStudio.ts`

## 同じ見た目の確かめ方

sinn-purete の `?piece=purete-lab&freeze=2`（時刻を 2 秒で止める）と、同じカメラ（縦の画角 24°、位置 `[0, 1.2703, 6]`、見る点 `[0, 1.0615, 0]`）・`pureteClock.override = 2` で描いた絵を画素で比べる。2026-12-08、このフォルダをコピーした別の案件で差 0 画素。

## 気をつけること

- 正本は sinn-purete の `packages/purete-kun/`。直すときはそこを直す（コピーした先で直すと、ずれる）
- 形（頂点）を作り直したら、厚みを測り直して glb に入れる（sinn-purete の `scripts/assets/purete-sheet/bake_thick.mjs`）。入れないと、読み込むたびに測る（iPhone で十数秒）
- 腕と体は肩だけでつながっていて、肩より下はすき間で分けてある。体の側面には、腕の形のへこみがある。作り方は sinn-purete の `scripts/assets/purete-sheet/README.md` の「腕を肩から上げる」
  - 腕を下ろしている間は、腕のふくらみでへこみが隠れる。上げると、シェーダーが角度に合わせてへこみを戻す
  - へこみが戻るのは `wave` で上げたときだけ。骨を外から直接回すと、へこみが見える
- 腕を上げると、付け根のすぐ下（脇の奥）が少し伸びる。3 倍に拡大すると細い段が見える
- 形の元は依頼主が Tripo で作ったもの。**Tripo の利用条件（商用・公開の可否）は未確認**
- 胴の正面に元の「人」の溝が彫ってある。毛では隠れるが、`matte`・`jelly` では口を変えても溝が見える（消すなら Blender でならして厚みを入れ直す）
- `window.__frameNow`（描いたコマの時刻）を置く。測定用で、見た目には関係しない
