'use strict';

/* ============================================================
 * 調整用の定数(ここだけ変えれば判定が変わります)
 * スコアはどれも 0〜10 に正規化した値です。
 * ============================================================ */
const THRESHOLDS = Object.freeze({
  OIL_HIGH: 4.0,          // 皮脂が「高い」と判定するライン
  DRY_HIGH: 4.0,          // 水分不足が「高い」と判定するライン
  SENS_HIGH: 3.3,         // 敏感さが「高い」と判定するライン
  ACNE_FLAG: 4.0,         // ニキビ傾向フラグのライン(ニキビ軸スコア)
  ACNE_ANSWER_FLAG: 2,    // 「ニキビの場所と頻度」の回答がこの点以上なら、スコアに関係なくフラグON
  ACNE_ANSWER_SEVERE: 3,  // 同じ回答がこの点以上なら、皮膚科の案内を強めに表示
  MIX_OIL_MIN: 2.5,       // 「Tゾーンはテカるのに頬は乾く」と答えた人を混合肌にする最低皮脂スコア
  MIX_DRY_MIN: 1.5,       // 同じく最低水分不足スコア
});

// バーの下に出す言葉(しきい値に対する割合)
const LEVEL_NEAR_RATIO = 0.8; // しきい値の80%以上で「やや高め」
const LEVEL_LOW_RATIO = 0.4;  // しきい値の40%未満で「低め」

/* ============================================================
 * 次の診断(フォロワー限定)への案内の設定
 * FOLLOW_URL を空にすると、フォローボタンは出ず文章だけになります。
 * ============================================================ */
const NEXT_DIAGNOSIS = Object.freeze({
  FOLLOW_URL: 'https://www.instagram.com/koninao_52chan?igsh=YnNnc3l0YnBoZHNj&utm_source=qr',
  FOLLOW_LABEL: 'インスタをフォローして、一式診断を受ける',
});

/* ============================================================
 * 質問データ
 * s: その選択肢で加点される値(oil=皮脂, dry=水分不足, sens=敏感さ, acne=ニキビ)
 * mixed: 「場所によって状態が違う」ことを示す選択肢
 * 軸ごとの満点は、この配列から自動で計算されます。
 * 質問や点数を変えても、0〜10のスコアに自動で正規化されます。
 * ============================================================ */
const QUESTIONS = [
  {
    id: 'after-wash',
    text: '洗顔したあと、何もつけずに10分たつと、顔はどんな感じ?',
    hint: '洗顔してから、何もつけずに10分待って試してみてな。そのときの感じで選んでね。',
    options: [
      { label: '特に何も感じない', s: {} },
      { label: '少しつっぱる感じがする', s: { dry: 2 } },
      { label: 'かなりつっぱる。顔が引っぱられる感じや、粉っぽさがある', s: { dry: 3 } },
      { label: 'つっぱるどころか、もうテカってきている', s: { oil: 3 } },
    ],
  },
  {
    id: 'shine',
    text: '午後(昼すぎ〜夕方)、おでこや鼻のテカリはどのくらい?',
    hint: '',
    options: [
      { label: 'ほとんどテカらない', s: {} },
      { label: '夕方になると少しテカる', s: { oil: 1 } },
      { label: '昼ごろにはテカって、ティッシュなどで押さえたくなる', s: { oil: 2 } },
      { label: '朝からテカる。ほおなど顔全体もテカりやすい', s: { oil: 3 } },
    ],
  },
  {
    id: 'dryness',
    text: 'ほおのつっぱり、粉ふき、カサつきはどのくらい?',
    hint: '「粉ふき」は、肌がカサカサして白い粉のように見える状態のことだよ。',
    options: [
      { label: 'ほとんどない', s: {} },
      { label: 'ときどきつっぱる・カサつく', s: { dry: 2 } },
      { label: 'よく粉をふく、白っぽくなる、かゆくなる', s: { dry: 3 } },
      { label: 'おでこや鼻はテカるのに、ほおだけつっぱる・粉をふく', s: { oil: 2, dry: 2 }, mixed: true },
    ],
  },
  {
    id: 'acne',
    text: 'ニキビができやすい場所と、できる頻度は?',
    hint: '',
    options: [
      { label: 'ほとんどできない', s: {} },
      { label: 'たまにできる(月に1〜2個くらい)', s: { oil: 1, acne: 1 } },
      { label: 'おでこ・鼻のまわりに、いつも数個ある', s: { oil: 2, acne: 2 } },
      { label: 'ほお・あご・顔全体に何個もできて、赤くはれることもある', s: { oil: 2, acne: 3 } },
    ],
  },
  {
    id: 'sweat',
    text: '部活や体育で、汗をかく頻度は?',
    hint: '',
    options: [
      { label: 'ほとんどかかない', s: {} },
      { label: '週に1〜2回くらい', s: { oil: 1 } },
      { label: '週に3〜4回くらい', s: { oil: 2, acne: 1 } },
      { label: 'ほぼ毎日。練習のあと、すぐに洗えないことも多い', s: { oil: 3, acne: 2 } },
    ],
  },
  {
    id: 'shave',
    text: '髭剃りやマスクで、赤くなったりヒリヒリしたりする?',
    hint: '髭を剃らない人は、マスクや汗がこすれたときのことを思い出して選んでね。',
    options: [
      { label: 'まったくない', s: {} },
      { label: 'たまに少し赤くなる', s: { sens: 1 } },
      { label: 'よく赤くなる・ヒリヒリする', s: { sens: 2 } },
      { label: 'いつも赤くなって、ブツブツやかゆみも出る', s: { sens: 3, acne: 1 } },
    ],
  },
  {
    id: 'new-product',
    text: '新しい洗顔料や整髪料(ワックスなど)を使って、かゆみや赤みが出た経験は?',
    hint: '使ったことがない人は「ない」を選んでOK。',
    options: [
      { label: 'ない', s: {} },
      { label: '1回だけある', s: { sens: 1 } },
      { label: '何回かある', s: { sens: 2 } },
      { label: 'よくあって、使えるものが限られている', s: { sens: 3 } },
    ],
  },
  {
    id: 'sleep',
    text: '平日の睡眠時間は、だいたいどのくらい?',
    hint: '',
    options: [
      { label: '7時間以上', s: {} },
      { label: '6〜7時間', s: { acne: 1 } },
      { label: '5〜6時間', s: { acne: 1, sens: 1 } },
      { label: '5時間より短い', s: { acne: 2, sens: 1, dry: 1 } },
    ],
  },
  {
    id: 'sunscreen',
    text: '日焼け止めは使っている?',
    hint: '',
    options: [
      { label: '毎日ぬっている', s: {} },
      { label: '外で長く過ごす日(体育・行事など)だけぬっている', s: {} },
      { label: 'ほとんど使わない・持っていない', s: { dry: 1 } },
      { label: '使ったことはあるが、ヒリヒリ・赤み・ニキビが出た', s: { sens: 2, acne: 1 } },
    ],
  },
  {
    id: 'season',
    text: '季節の変わり目に、肌荒れしやすい?',
    hint: '',
    options: [
      { label: 'とくに変わらない', s: {} },
      { label: '冬や乾燥する時期に、カサカサ・粉ふきが出る', s: { dry: 2 } },
      { label: '季節の変わり目に、赤み・かゆみ・ヒリヒリが出る', s: { sens: 3 } },
      { label: '夏や湿気の多い時期に、ベタつき・ニキビが増える', s: { oil: 2, acne: 1 } },
    ],
  },
];

/* ============================================================
 * 結果の文章データ(特定の商品名・ブランド名は入れない)
 * ============================================================ */
const AXES_INFO = [
  { key: 'oil', label: '皮脂の量', desc: '皮脂(肌のあぶら)の多さ。高いほど、テカリ・毛穴・ニキビ・汗が気になりやすい。', threshold: 'OIL_HIGH' },
  { key: 'dry', label: '水分不足', desc: '肌の水分の足りなさ。高いほど、つっぱり・粉ふき・カサつきが気になりやすい。', threshold: 'DRY_HIGH' },
  { key: 'sens', label: '敏感さ', desc: '刺激への反応しやすさ。高いほど、しみる・赤くなる・かゆくなりやすい。', threshold: 'SENS_HIGH' },
];

const CARE_SECTIONS = [
  ['wash', '洗顔(回数・やり方)'],
  ['moisture', '保湿'],
  ['sunscreen', '日焼け止め'],
  ['shave', '髭剃り後のケア'],
  ['life', '生活習慣'],
];

const TYPES = {
  normal: {
    name: '普通肌',
    catchCopy: 'あぶらも水分も、ちょうどいいバランス',
    desc: '皮脂(肌から出る天然のあぶら)と水分のバランスがとれていて、いまのところ大きな悩みは少ないタイプです。ただ、中高生は成長でホルモンのバランスが変わりやすく、肌の調子も急に変わることがあります。基本のケアをコツコツ続けるのがいちばんの近道です。',
    terms: [
      ['皮脂', '肌から出る天然のあぶら。肌を守る役目もあるので、ゼロにする必要はありません。'],
      ['保湿', '肌に水分をあたえて、うるおいをにげにくくすること。'],
    ],
    care: {
      wash: [
        '朝と夜の1日2回、ぬるま湯で洗う。',
        '洗顔料はよく泡立てて、泡を顔にのせてなでるように洗う(指が肌に直接ふれないくらいがちょうどいい)。',
        'すすぎは生え際・あご・小鼻のまわりまで、ぬるま湯で20回くらい。',
        '汗をかいたあとは、ぬるま湯ですすぐだけでもOK。洗顔料を使うのは1日2回まで。',
      ],
      moisture: [
        '洗顔後はできるだけ早く(目安は1〜3分以内)、化粧水で水分を足す。',
        '乾燥を感じる日は、乳液やジェルを少量のせて、うるおいにフタをする。',
      ],
      sunscreen: [
        '通学や体育の日は、SPF30・PA+++くらいを目安に朝ぬる(SPF・PAは、日焼けを防ぐ強さの目安)。',
        '汗をかく日は、2〜3時間おきを目安にぬり直す。',
        '夜は洗顔でしっかり落とす。',
      ],
      shave: [
        '剃る前に、ぬるま湯で毛と肌をやわらかくする。',
        'シェービングフォームやジェルをつけて、毛の流れにそってやさしく。刃は清潔で新しいものを使う。',
        '剃ったあとは冷たい水でさっと流して、化粧水で保湿。(剃らない人は、マスクがこすれる部分の保湿におきかえてOK)',
      ],
      life: [
        '睡眠は、できれば8時間前後をめざす。',
        '食事はかたよらず、水分もこまめにとる。',
        '枕カバー・タオル・マスクは清潔に。',
        '手で顔をさわりすぎない。',
      ],
    },
    avoid: [],
  },

  oily: {
    name: '脂性肌',
    catchCopy: 'テカリやすいけれど、うるおいはある肌',
    desc: 'おでこや鼻を中心に皮脂が多めで、テカリ・毛穴の目立ち・ニキビが気になりやすいタイプです。思春期は皮脂を増やすホルモンがはたらきやすいので、中高生にはよくある状態です。皮脂は肌を守る大切なものでもあるので、「とりきる」のではなく「ととのえる」ことを目標にしよう。',
    terms: [
      ['毛穴', '皮脂が出る小さな出口。皮脂やよごれがつまると、ニキビのもとになりやすい。'],
      ['ノンコメドジェニック', 'ニキビのもと(毛穴のつまり)ができにくいかをテストした商品につく表示。全員にニキビができない保証ではありません。'],
    ],
    care: {
      wash: [
        '朝と夜の1日2回。夜はしっかり、朝はやさしめでOK。',
        '洗顔料はたっぷり泡立てて、Tゾーン(おでこ〜鼻)→ほお→あごの順にのせる。',
        '泡を30秒ほどのせたら、こすらずにぬるま湯でしっかりすすぐ(生え際とあごの下の泡残しに注意)。',
        '洗いすぎると、肌が乾いてかえって皮脂が出やすくなるといわれます。洗顔料を使うのは1日2回まで。汗はぬるま湯ですすぐだけでもOK。',
      ],
      moisture: [
        '「ベタつくから保湿しない」はもったいない。水分が足りないと、皮脂が増えることもあるといわれます。',
        'さっぱりタイプの化粧水と、油分が少ないジェルや乳液を少量。',
        '「ノンコメドジェニック」「オイルフリー」などの表示を、選ぶときの目安にする。',
      ],
      sunscreen: [
        'ジェルやミルクなど、さらっとしたタイプが使いやすい。',
        'SPF30・PA+++くらいを目安に。汗や皮脂で落ちやすいので、ぬり直しは2〜3時間おき。',
        '帰ったら、その日のうちに洗顔でしっかり落とす。',
      ],
      shave: [
        'ニキビがある部分はなるべく避けて、清潔で新しい刃でやさしく剃る。',
        'シェービングフォームを使って、毛の流れにそって1回ずつ。',
        '剃ったあとは、ベタつきにくいジェルや化粧水で保湿。',
      ],
      life: [
        '汗やテカリは、ティッシュやタオルで「そっと押さえる」(こすらない)。',
        '前髪や整髪料がおでこにつくのが気になる人は、洗い流しをていねいに。',
        '枕カバーやタオルをこまめに洗う。',
        '睡眠をしっかりとって、食事はかたよらないように。',
      ],
    },
    avoid: [
      'テカリが気になって、洗顔を1日に何回もする',
      'ふき取りシートやタオルで、こすって皮脂をとりきろうとする',
      'スースーする刺激の強いものを、大量に顔に使う',
    ],
  },

  dry: {
    name: '乾燥肌',
    catchCopy: '水分が足りなくて、つっぱりやすい肌',
    desc: '肌の水分が足りなくて、洗顔後につっぱったり、粉をふいたり、カサカサしやすいタイプです。肌の表面には、水分をにがさず外からの刺激を防ぐ「バリア機能」というはたらきがあり、乾燥が続くとこのはたらきが弱りやすくなります。冬やエアコンのきいた部屋では、とくに気になりやすいです。',
    terms: [
      ['バリア機能', '肌の水分をにがさず、ほこりや刺激から守るはたらき。'],
      ['セラミド', '肌にもともとある、水分をためこむ成分。保湿アイテムの成分表示で見かけます。'],
    ],
    care: {
      wash: [
        '朝はぬるま湯だけ、またはやさしい洗顔でもOK。夜はしっかり洗う。',
        '洗顔料は泡立てて、泡でなでるように。お湯は「少しぬるいかな?」と感じるくらいにする。',
        'タオルでふくときは、こすらずに「そっと押さえる」。',
        '洗顔後は1分以内を目安に、すぐ保湿する。',
      ],
      moisture: [
        '化粧水で水分を足したあと、乳液やクリームでフタをする。',
        'セラミド・ヒアルロン酸・グリセリンなどの保湿成分が入っているものを、選ぶときの目安にする。',
        'カサつく部分(ほお・口のまわり)は、少し重ねづけ。',
      ],
      sunscreen: [
        'ミルクやクリームなど、保湿成分が入ったタイプが合いやすい。',
        'SPF30・PA+++くらいを目安に、通学や体育の日にぬる。',
        '落とすときも、こすらずに洗顔料の泡でやさしく。',
      ],
      shave: [
        '剃る前にぬるま湯で毛をやわらかくして、シェービングフォームやジェルをたっぷり使う。',
        '同じ場所を何度も往復しない。',
        '剃ったあとは、乳液やクリームでしっかり保湿。',
      ],
      life: [
        'お風呂は熱すぎないお湯で、長湯しすぎない。',
        '部屋が乾燥しているときは加湿して、水分もこまめにとる。',
        'エアコンの風が顔に直接当たらないようにする。',
        '睡眠をしっかりとる。',
      ],
    },
    avoid: [
      '熱いお湯での洗顔',
      '洗顔後に何もつけずに放っておく',
      'スクラブや角質ケアのやりすぎ',
      'カサカサの皮を、むりにはがす',
    ],
  },

  mixed: {
    name: '混合肌',
    catchCopy: 'Tゾーンはテカるのに、ほおは乾く肌',
    desc: 'おでこや鼻(Tゾーン)はテカるのに、ほおやあごのまわりは乾いてつっぱる、というように、場所によって肌の状態がちがうタイプです。顔全体を同じケアにすると、どこかがやりすぎ・足りなさすぎになりやすいので、「場所ごとに少し調整する」のがコツです。',
    terms: [
      ['Tゾーン', 'おでこから鼻すじにかけての、アルファベットの「T」の形の部分。皮脂が出やすい。'],
    ],
    care: {
      wash: [
        '朝と夜の1日2回。泡はTゾーンから先にのせて、ほおは最後に短めに。',
        'ごしごしせず、泡でなでる。熱いお湯は避けて、ぬるま湯でしっかりすすぐ。',
        '洗顔料を使うのは1日2回まで。汗はぬるま湯ですすぐだけでもOK。',
      ],
      moisture: [
        '化粧水は顔全体に。',
        '乳液やクリームは、乾くほお・口のまわりに多め、Tゾーンは少なめ(つけない日があってもOK)。',
        'ベタつきが気になる部分は、ジェルなど軽いものを選ぶ。',
      ],
      sunscreen: [
        'さらっとしたミルクやジェルタイプが使いやすい。',
        'SPF30・PA+++くらいを目安に、汗をかく日は2〜3時間おきにぬり直す。',
        'ほおが乾きやすい日は、日焼け止めの前に保湿をしっかり。',
      ],
      shave: [
        '剃る前にぬるま湯で毛をやわらかくして、シェービング剤を使い、毛の流れにそってやさしく。',
        '剃ったあとは、乾きやすいほお・あごのまわりを多めに保湿。',
      ],
      life: [
        '汗やテカリは、こすらずに押さえてオフ。',
        '寒い時期や乾燥する日は、保湿を少しふやす。',
        '睡眠と水分補給をしっかり。',
        '枕カバー・タオルは清潔に。',
      ],
    },
    avoid: [
      'Tゾーンのテカリが気になって、顔全体を強く洗う・ふき取る',
      'ほおの乾燥を気にせず、保湿をさぼる',
    ],
  },
};

const SENSITIVE = {
  catchCopy: '刺激に反応しやすい、デリケートな肌',
  desc: '外からの刺激に反応しやすく、しみる・赤くなる・かゆくなるといったことが起きやすい状態です。肌のバリア機能(肌を守るはたらき)が弱まっているときにも、起きやすいといわれます。あなたの肌が悪いわけではなく、やさしくあつかうことで、負担を減らしやすくなります。',
  normalNote: 'あぶらと水分のバランスは、いまのところ大きくは崩れていません。基本のケアは「普通肌」のものを土台にして、下の「敏感肌さんのプラスアドバイス」を足してみてね。',
  terms: [
    ['パッチテスト', '新しいものを少量、腕の内側などにぬって、肌に合うか先に確かめること。'],
  ],
  tips: [
    '新しい洗顔料・整髪料・日焼け止めは、一度に1つずつ。まず腕の内側などに少量ぬって、1日くらいようすを見る(パッチテスト)。',
    '「無香料」「無着色」「低刺激」「アルコール(エタノール)少なめ」などの表示を、選ぶときの目安にする(どれも全員に合う保証ではありません)。',
    '成分がシンプルなものを選んで、使うアイテムの数をふやしすぎない。',
    '洗顔はこすらず、泡でなでる。スクラブやピーリングなどの強い角質ケアはおやすみ。',
    'マスクは清潔なものを使う。こすれる部分は、洗顔後にしっかり保湿してから。',
    '整髪料が顔につくと赤みが出る人は、前髪まわりに注意して、洗顔でしっかり流す。',
    '赤み・かゆみが出たら、そのアイテムは使うのをやめて、ぬるま湯で流す。ひどいときは皮膚科へ。',
  ],
  avoid: [
    '新しいスキンケアを、一度に何個も試す',
    'かゆいからといって、強くかく・こする',
    '香りや「スースー感」が強いものを顔に使う',
  ],
};

const COMMON_AVOID = [
  'ニキビをつぶす・爪でいじる・白い芯をおし出す(赤みや跡が残る原因になります)',
  'ゴシゴシ洗い、タオルでこする',
  '熱いお湯での洗顔や、シャワーを顔に直接当てる',
  '友だちとのスキンケアやカミソリの共用',
  '日焼け止めや汗・よごれを落とさずに寝る',
];

const ACNE = {
  title: 'ニキビができやすい傾向があります',
  desc: 'ニキビは、毛穴に皮脂やよごれがつまって、そこで炎症(赤くはれること)が起きるとできやすくなります。思春期は皮脂がふえやすいので、多くの人が経験します。あせらず、やさしいケアを続けよう。',
  tips: [
    '洗顔は1日2回、泡でやさしく。洗いすぎやゴシゴシは、かえって刺激になります。',
    'ニキビはさわらない・つぶさない。つぶすと赤みや跡が残りやすくなります。',
    '保湿はやめない。ニキビがあっても、油分の少ないジェルや「ノンコメドジェニック」表示のあるものを少量。',
    '部活や体育のあとは、汗をぬるま湯で流すか、タオルでそっと押さえて、着替える。',
    '前髪や整髪料がおでこに当たるのが気になる人は、前髪を上げてみる・整髪料をしっかり洗い流す。',
    '枕カバー・タオル・マスクをこまめに交換する。',
    'ニキビ用の商品には、ニキビのもとにはたらく成分が入ったものもあります。刺激を感じる人もいるので、使用上の注意をよく読んで、少量から、1つずつ試す。',
    'よく寝て、食事をととのえて、ストレスをため込みすぎない。',
  ],
  derm: '次のようなときは、がまんせずに皮膚科に相談しよう:赤く大きくはれる/痛い/うみがある/跡が残りそう/市販のケアを続けても2〜3か月たってもよくならない/どんどんふえている。',
  dermSevere: 'あなたの答えでは、ニキビがかなり多めのようです。一度、皮膚科で相談してみるのがおすすめです。保護者の人にも話してみよう。',
};

const DISCLAIMER = 'この診断は目安です。ニキビがひどい、痛い、跡が残りそう、肌トラブルが続く場合は皮膚科に相談してください。';

/* ============================================================
 * 結果画面の追加データ(キャラ名・ひとこと・アイコン用の短い文)
 * kanji: バッジの文字 / hue: バッジの色(style.cssの emb-○○)
 * say: キャラのセリフ / quick: ケアの一行まとめ / sched: 1日の流れ
 * ============================================================ */
const TYPE_EXTRA = {
  normal: {
    nick: '安定のバランサー', kanji: '普', hue: 'norm',
    say: 'ええ感じやん! このまま続けたら勝ちやで!',
    strengths: ['トラブルが少なく、ケアの手ごたえを感じやすい', '季節に合わせて少し調整するだけでOK'],
    cautions: ['「大丈夫」と油断してサボりがち', '成長期は急に状態が変わることも'],
    quick: { wash: '朝晩2回、泡でやさしく', moisture: '化粧水+ときどき乳液', sunscreen: 'SPF30・PA+++が目安', shave: '剃る前にぬるま湯、後に保湿', life: '8時間ねて、水をのむ' },
    sched: {
      morning: [['🚿', 'ぬるま湯で洗う'], ['🧴', '化粧水'], ['☀️', '日焼け止め']],
      night: [['🧼', '泡で洗う'], ['🧴', '化粧水'], ['😴', '清潔な枕でねる']],
    },
    good: [['グリセリン', '水分をとどめる保湿成分'], ['ヒアルロン酸', 'うるおいを保つ目安']],
    careful: 'アルコール(エタノール)が多いものは、ヒリヒリするときは避けて少量から。',
  },
  oily: {
    nick: 'フルパワー型', kanji: '脂', hue: 'oil',
    say: 'テカリパワー全開やな! 洗いすぎだけ注意や!',
    strengths: ['うるおいは保ちやすく、カサつきは少なめ', '洗顔+軽い保湿で印象がぐっと変わる'],
    cautions: ['洗いすぎると、かえって乾きやすい', '汗をそのままにするとニキビのもとに'],
    quick: { wash: '泡30秒。洗いすぎ注意', moisture: 'ベタつかないジェルで保湿', sunscreen: 'さらっとタイプ。2〜3時間でぬり直し', shave: 'ニキビを避けてやさしく', life: '汗は押さえてオフ。枕カバーこまめに' },
    sched: {
      morning: [['🚿', 'ぬるま湯+少量の洗顔料'], ['🧴', 'さっぱり化粧水'], ['☀️', 'さらっと日焼け止め']],
      night: [['🧼', 'Tゾーンから洗う'], ['🚿', 'しっかりすすぐ'], ['🧴', 'ジェルで保湿']],
    },
    good: [['グリセリン', '水分をとどめる定番の保湿成分'], ['ヒアルロン酸', 'さっぱり水分補給'], ['ノンコメドジェニック', '毛穴がつまりにくいか試験した目安']],
    careful: 'こってりしたクリームや油分が多いものは、ベタつきやすいので少量から。',
  },
  dry: {
    nick: 'クールなドライ型', kanji: '乾', hue: 'dry',
    say: 'ちょい乾いてるで! 保湿サボったらアカンで!',
    strengths: ['テカリやベタつきが少なくてさっぱり', 'ニキビは比較的できにくい人も多い(個人差あり)'],
    cautions: ['粉ふきを放っておくと、赤みやかゆみも', '熱いお湯・洗いすぎでさらに乾く'],
    quick: { wash: '朝はぬるま湯、夜はしっかり', moisture: '化粧水のあと、クリームでフタ', sunscreen: '保湿タイプを選ぶ', shave: '泡をたっぷり、後は乳液', life: '加湿して、エアコンの風をさける' },
    sched: {
      morning: [['🚿', 'ぬるま湯で洗う'], ['🧴', '化粧水+乳液'], ['☀️', '保湿タイプの日焼け止め']],
      night: [['🧼', '泡でなでる'], ['⏱️', '1分以内に保湿'], ['🧴', '乾く所は重ねづけ']],
    },
    good: [['セラミド', '水分をためこむ、肌にもともとある成分'], ['ヒアルロン酸', '水分をかかえこみやすい'], ['グリセリン', '使いやすい保湿成分']],
    careful: 'アルコール(エタノール)が多いものや、スースーする強いものは控えめに。',
  },
  mixed: {
    nick: 'ツインフェイス型', kanji: '混', hue: 'mix',
    say: 'おでことほっぺで別人やん! ケアも分けたろ!',
    strengths: ['部位ごとに調整すると手ごたえが出やすい', 'Tゾーンとほおで使い分けるとラク'],
    cautions: ['全体を同じケアにすると、やりすぎ・足りないが出る', '強く洗うとほおが乾きやすい'],
    quick: { wash: 'Tゾーンから。ほおは短め', moisture: 'ほおは多め、Tゾーンは少なめ', sunscreen: 'さらっと系。ほおは先に保湿', shave: 'あごまわりを多めに保湿', life: '汗はこすらず、水分をとる' },
    sched: {
      morning: [['🚿', 'Tゾーンだけ洗顔料'], ['🧴', '化粧水は顔全体'], ['☀️', 'ほおは乳液を足す']],
      night: [['🧼', 'Tゾーンから洗う'], ['🚿', 'しっかりすすぐ'], ['🧴', 'ほおは多め・Tは軽く']],
    },
    good: [['グリセリン', '顔全体に使いやすい'], ['ヒアルロン酸', '乾く部分の水分補給に'], ['ジェルタイプ', 'Tゾーン用の軽い使い心地']],
    careful: 'こってり系は顔全体につけず、乾く部分だけに使うのがコツ。',
  },
};

const SENS_EXTRA = {
  nick: 'センサー型', kanji: '敏', hue: 'sens',
  say: 'デリケートやな! 1個ずつゆっくり試そ!',
  strengths: ['肌の変化に気づきやすい', '合わないものを早めに見つけやすい'],
  cautions: ['新商品を一気に試すと原因不明に', 'かゆいときに強くかくと赤みが長引く'],
  good: [['無香料・無着色', '刺激になりにくい目安'], ['シンプルな成分', '合わない原因を見つけやすい'], ['パッチテスト', '腕の内側で先に試す']],
  careful: 'どれも全員に合う保証はないよ。赤み・かゆみが出たら使うのをやめて、ひどいときは皮膚科へ。',
};

/* ----- 質問中にキャラが言うひとこと(質問と同じ順) ----- */
const COACH = [
  'まずは肩の力ぬいていこか!',
  'テカリ、正直にな〜',
  'ほっぺの感じ、思い出してや',
  'ニキビ、だれにも言わへんから正直にな',
  '部活がんばっとるな!',
  'ヒリヒリ、あるあるやな',
  '合わんかったやつ、思い出してみ',
  '睡眠、意外と大事やで',
  '日焼け止め、あなどれへんで',
  'ラスト! ここまでよう頑張った!',
];

/* ============================================================
 * スコア計算
 * ============================================================ */
const AXIS_KEYS = ['oil', 'dry', 'sens', 'acne'];

// 軸ごとの満点(各質問の最大加点の合計)を、QUESTIONSから自動計算
const AXIS_MAX = (() => {
  const max = { oil: 0, dry: 0, sens: 0, acne: 0 };
  QUESTIONS.forEach((q) => {
    AXIS_KEYS.forEach((k) => {
      max[k] += Math.max(0, ...q.options.map((o) => (o.s && o.s[k]) || 0));
    });
  });
  return max;
})();

function round1(n) {
  return Math.round(n * 10) / 10;
}

function diagnose(answers) {
  const raw = { oil: 0, dry: 0, sens: 0, acne: 0 };
  let mixedSignature = false;
  let acneAnswerPoints = 0;

  answers.forEach((optIndex, qIndex) => {
    const q = QUESTIONS[qIndex];
    const opt = q.options[optIndex];
    AXIS_KEYS.forEach((k) => { raw[k] += (opt.s && opt.s[k]) || 0; });
    if (opt.mixed) mixedSignature = true;
    if (q.id === 'acne') acneAnswerPoints = (opt.s && opt.s.acne) || 0;
  });

  const score = {};
  AXIS_KEYS.forEach((k) => {
    score[k] = AXIS_MAX[k] > 0 ? round1((raw[k] / AXIS_MAX[k]) * 10) : 0;
  });

  const T = THRESHOLDS;
  const oilHigh = score.oil >= T.OIL_HIGH;
  const dryHigh = score.dry >= T.DRY_HIGH;

  let base;
  if (oilHigh && dryHigh) base = 'mixed';
  else if (oilHigh) base = 'oily';
  else if (dryHigh) base = 'dry';
  else if (mixedSignature && score.oil >= T.MIX_OIL_MIN && score.dry >= T.MIX_DRY_MIN) base = 'mixed';
  else base = 'normal';

  return {
    score,
    base,
    sensitive: score.sens >= T.SENS_HIGH,
    acne: score.acne >= T.ACNE_FLAG || acneAnswerPoints >= T.ACNE_ANSWER_FLAG,
    acneSevere: acneAnswerPoints >= T.ACNE_ANSWER_SEVERE,
  };
}

function levelOf(value, high) {
  if (value >= high) return '高め';
  if (value >= high * LEVEL_NEAR_RATIO) return 'やや高め';
  if (value >= high * LEVEL_LOW_RATIO) return 'ふつう';
  return '低め';
}

/* ============================================================
 * 画面まわり
 * ============================================================ */
const state = {
  current: 0,
  answers: new Array(QUESTIONS.length).fill(null),
};

const $ = (id) => document.getElementById(id);
const refs = {
  start: $('start'),
  quiz: $('quiz'),
  result: $('result'),
  resultRoot: $('result-root'),
  form: $('quiz-form'),
  legend: $('q-legend'),
  hint: $('q-hint'),
  options: $('q-options'),
  error: $('q-error'),
  backBtn: $('back-btn'),
  nextBtn: $('next-btn'),
  progressText: $('progress-text'),
  progressBar: $('progress-bar'),
  progressFill: $('progress-fill'),
  coachSay: $('coach-say'),
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function bulletList(items, extraClass) {
  const ul = el('ul', 'bullets' + (extraClass ? ' ' + extraClass : ''));
  items.forEach((t) => ul.append(el('li', null, t)));
  return ul;
}

function makeCard(title, extraClass) {
  const sec = el('section', 'card' + (extraClass ? ' ' + extraClass : ''));
  if (title) sec.append(el('h3', 'card-title', title));
  return sec;
}

function showScreen(name) {
  refs.start.hidden = name !== 'start';
  refs.quiz.hidden = name !== 'quiz';
  refs.result.hidden = name !== 'result';
  window.scrollTo(0, 0);
}

/* ----- 質問 ----- */
function renderQuestion() {
  const total = QUESTIONS.length;
  const idx = state.current;
  const q = QUESTIONS[idx];
  const n = idx + 1;

  refs.legend.replaceChildren(el('span', 'q-label', 'Q' + n), el('span', null, q.text));
  refs.hint.textContent = q.hint || '';
  refs.error.textContent = '';

  refs.options.replaceChildren();
  q.options.forEach((opt, i) => {
    const label = el('label', 'option');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'answer';
    input.value = String(i);
    input.checked = state.answers[idx] === i;
    label.append(input, el('span', 'option-text', opt.label));
    refs.options.append(label);
  });

  refs.progressText.textContent = '質問 ' + n + ' / ' + total;
  refs.progressBar.setAttribute('aria-valuemax', String(total));
  refs.progressBar.setAttribute('aria-valuenow', String(n));
  refs.progressBar.setAttribute('aria-valuetext', total + '問中' + n + '問目');
  refs.progressFill.style.width = (n / total) * 100 + '%';
  refs.coachSay.textContent = COACH[idx] || '';

  refs.nextBtn.textContent = n === total ? '結果を見る' : '次へ';
  refs.legend.focus({ preventScroll: true });
}

refs.options.addEventListener('change', (e) => {
  if (e.target && e.target.name === 'answer') {
    state.answers[state.current] = Number(e.target.value);
    refs.error.textContent = '';
  }
});

refs.form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.answers[state.current] === null) {
    refs.error.textContent = '1つ選んでね。';
    const first = refs.options.querySelector('input');
    if (first) first.focus();
    return;
  }
  if (state.current === QUESTIONS.length - 1) {
    renderResult(diagnose(state.answers));
    showScreen('result');
    const title = $('result-title');
    if (title) title.focus({ preventScroll: true });
  } else {
    state.current += 1;
    renderQuestion();
    window.scrollTo(0, 0);
  }
});

refs.backBtn.addEventListener('click', () => {
  if (state.current === 0) {
    showScreen('start');
    $('start-title').focus({ preventScroll: true });
  } else {
    state.current -= 1;
    renderQuestion();
    window.scrollTo(0, 0);
  }
});

document.querySelectorAll('[data-start]').forEach((b) => b.addEventListener('click', () => {
  showScreen('quiz');
  renderQuestion();
}));

function restart() {
  state.current = 0;
  state.answers.fill(null);
  refs.resultRoot.replaceChildren();
  showScreen('start');
  $('start-title').focus({ preventScroll: true });
}

/* ----- 結果(図・アイコン中心) ----- */
const CARE_UI = {
  wash: ['🧼', '洗顔'],
  moisture: ['🧴', '保湿'],
  sunscreen: ['☀️', '日焼け止め'],
  shave: ['🪒', '髭剃り後'],
  life: ['😴', '生活習慣'],
};
const NG_COMMON = [['🚫', 'ニキビをつぶす'], ['😖', 'ゴシゴシ洗い'], ['🔥', '熱いお湯で洗う'], ['🤝', 'カミソリの共用'], ['🛏️', '落とさず寝る']];
const NG_TYPE = { normal: [], oily: [['🧻', '洗顔のしすぎ']], dry: [['🌵', '洗顔後ほったらかし']], mixed: [['💥', '顔全体を強く洗う']] };
const NG_SENS = [['🧪', '新商品を一気に試す']];
const SENS_QUICK = [['🔰', '1個ずつ試す'], ['💪', '腕の内側で先にテスト'], ['🤲', 'こすらず泡でなでる']];
const ACNE_QUICK = [['🙅', 'つぶさない'], ['🧼', '洗いすぎない'], ['🧴', '保湿はやめない'], ['😴', 'しっかり寝る']];

function levelClass(level) {
  return level === '高め' ? 'lv-hi' : level === 'やや高め' ? 'lv-mid' : 'lv-lo';
}

function buildMeter(info, value) {
  const level = levelOf(value, THRESHOLDS[info.threshold]);
  const wrap = el('div', 'meter');
  const head = el('div', 'meter-head');
  const val = el('span', 'meter-value', value.toFixed(1) + ' / 10');
  val.append(el('em', 'lv ' + levelClass(level), level));
  head.append(el('span', 'meter-label', info.label), val);

  const track = el('div', 'meter-track');
  track.setAttribute('role', 'meter');
  track.setAttribute('aria-label', info.label);
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '10');
  track.setAttribute('aria-valuenow', String(value));
  track.setAttribute('aria-valuetext', '10点中' + value.toFixed(1) + '点、' + level);
  const fill = el('div', 'meter-fill axis-' + info.key);
  track.append(fill);
  wrap.append(head, track);

  requestAnimationFrame(() => requestAnimationFrame(() => {
    fill.style.width = Math.max(0, Math.min(100, value * 10)) + '%';
  }));
  return wrap;
}

/* ----- 顔マップ(Tゾーン=皮脂、ほお=水分不足、あご=敏感さ) ----- */
const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs) {
  const n = document.createElementNS(SVGNS, tag);
  Object.keys(attrs).forEach((k) => n.setAttribute(k, attrs[k]));
  return n;
}

function buildFaceMap(score) {
  const ink = '#14112b';
  const svg = svgEl('svg', {
    viewBox: '0 0 200 250', class: 'facemap', role: 'img',
    'aria-label': '顔マップ。Tゾーンの皮脂は' + score.oil.toFixed(1) + '点、ほおの水分不足は' + score.dry.toFixed(1)
      + '点、あごまわりの敏感さは' + score.sens.toFixed(1) + '点(各10点満点)。色が濃いほど高めです。',
  });
  const op = (v) => (0.18 + 0.82 * Math.min(10, v) / 10).toFixed(2);
  svg.append(svgEl('ellipse', { cx: 100, cy: 128, rx: 72, ry: 98, fill: '#fff', stroke: ink, 'stroke-width': 4 }));

  function zone(color, value, shapes) {
    const g = svgEl('g', { opacity: op(value) });
    shapes.forEach(([tag, a]) => g.append(svgEl(tag, Object.assign({ fill: color }, a))));
    svg.append(g);
    shapes.forEach(([tag, a]) => svg.append(svgEl(tag, Object.assign({}, a, { fill: 'none', stroke: ink, 'stroke-width': 2.5, 'stroke-dasharray': '5 4' }))));
  }
  zone('#ffe600', score.oil, [
    ['rect', { x: 66, y: 66, width: 68, height: 26, rx: 12 }],
    ['rect', { x: 89, y: 92, width: 22, height: 66, rx: 11 }],
  ]);
  zone('#00e5ff', score.dry, [
    ['circle', { cx: 62, cy: 156, r: 24 }],
    ['circle', { cx: 138, cy: 156, r: 24 }],
  ]);
  zone('#ff6bf0', score.sens, [
    ['ellipse', { cx: 100, cy: 208, rx: 32, ry: 15 }],
  ]);
  // 髪・目・口(ちょっとふてくされ顔)
  svg.append(svgEl('path', { d: 'M28 112 C26 44 74 20 100 20 C128 20 174 44 172 112 C152 76 124 62 100 62 C76 62 48 76 28 112Z', fill: ink }));
  svg.append(svgEl('circle', { cx: 77, cy: 112, r: 5, fill: ink }));
  svg.append(svgEl('circle', { cx: 123, cy: 112, r: 5, fill: ink }));
  svg.append(svgEl('path', { d: 'M84 178 Q100 170 116 178', fill: 'none', stroke: ink, 'stroke-width': 4, 'stroke-linecap': 'round' }));
  return svg;
}

/* ----- 小さな部品 ----- */
function img(src, cls, alt, w, h) {
  const i = document.createElement('img');
  i.src = src; i.className = cls; i.alt = alt || ''; i.width = w; i.height = h; i.decoding = 'async';
  return i;
}

function coach(text) {
  const box = el('div', 'coach');
  box.append(img('char-face.webp', 'avatar', '', 294, 320), el('p', 'say', text));
  return box;
}

function more(label, fill) {
  const d = el('details', 'more');
  d.append(el('summary', null, label));
  const body = el('div', 'more-body');
  fill(body);
  d.append(body);
  return d;
}

function tiles(items, cls) {
  const ul = el('ul', 'tiles ' + (cls || ''));
  items.forEach(([ico, label]) => {
    const li = el('li', 'tile');
    const i = el('span', 'tile-ico', ico);
    i.setAttribute('aria-hidden', 'true');
    li.append(i, el('span', null, label));
    ul.append(li);
  });
  return ul;
}

function emblem(ex, size) {
  const b = el('span', 'emblem emblem-' + size + ' emb-' + ex.hue);
  b.append(el('span', null, ex.kanji));
  b.setAttribute('aria-hidden', 'true');
  return b;
}

/* ----- タイプ一覧(トップと結果で共用) ----- */
function allTypeCards() {
  return [
    { key: 'normal', name: TYPES.normal.name, catchCopy: TYPES.normal.catchCopy, ex: TYPE_EXTRA.normal },
    { key: 'oily', name: TYPES.oily.name, catchCopy: TYPES.oily.catchCopy, ex: TYPE_EXTRA.oily },
    { key: 'dry', name: TYPES.dry.name, catchCopy: TYPES.dry.catchCopy, ex: TYPE_EXTRA.dry },
    { key: 'mixed', name: TYPES.mixed.name, catchCopy: TYPES.mixed.catchCopy, ex: TYPE_EXTRA.mixed },
    { key: 'sens', name: '敏感肌', catchCopy: SENSITIVE.catchCopy, ex: SENS_EXTRA },
  ];
}

function renderTypeGrid(container, activeKeys) {
  container.replaceChildren();
  allTypeCards().forEach((t) => {
    const here = activeKeys && activeKeys.indexOf(t.key) !== -1;
    const li = el('li', 'type-card' + (here ? ' is-active' : ''));
    li.append(emblem(t.ex, 'sm'));
    const body = el('div', 'type-body');
    body.append(el('p', 'type-nick', t.ex.nick), el('p', 'type-name', t.name), el('p', 'type-desc', t.catchCopy));
    li.append(body);
    if (here) li.append(el('span', 'type-here', 'あなた'));
    container.append(li);
  });
}

/* ----- 次の診断(フォロワー限定)への案内カード ----- */
function makeFollowButton() {
  const a = el('a', 'btn btn-primary btn-block btn-link');
  a.href = NEXT_DIAGNOSIS.FOLLOW_URL;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  a.append(el('span', 'btn-link-label', NEXT_DIAGNOSIS.FOLLOW_LABEL));
  const arrow = el('span', 'btn-link-arrow', '↗');
  arrow.setAttribute('aria-hidden', 'true');
  a.append(arrow);
  a.append(el('span', 'sr-only', '(インスタグラムが新しいタブで開きます)'));
  return a;
}
const HAS_FOLLOW_URL = () => /^https?:\/\//.test(NEXT_DIAGNOSIS.FOLLOW_URL);

function buildNextCard() {
  const sec = el('section', 'card next-card');
  sec.setAttribute('aria-labelledby', 'next-title');

  sec.append(el('p', 'next-badge', 'NEXT ▶ フォロワー限定'));

  const h3 = el('h3', 'next-title');
  h3.id = 'next-title';
  h3.append(el('span', 'next-line', 'あなたの'), el('span', 'next-line next-hl', 'スキンケア一式も診断します!'));
  sec.append(h3);

  if (HAS_FOLLOW_URL()) sec.append(makeFollowButton());

  const lines = [
    'この診断の結果をもとに、',
    '悩みをさらに細かく聞いて、',
    'あなたに合ったスキンケア一式を',
    'おすすめする診断を作ってるで。',
  ];
  const lines2 = [
    '配信はフォロワー限定の「親しい友達」で。',
    '下のボタンからフォローして、待っててな!',
  ];
  [lines, lines2].forEach((group) => {
    const p = el('p', 'next-text');
    group.forEach((t) => p.append(el('span', 'next-line-t', t)));
    sec.append(p);
  });

  const steps = [
    ['フォローする', 'まずはフォローして、待っててな。'],
    ['親しい友達に追加', 'フォローしてくれた人から、順番に追加していくで。'],
    ['そこから診断スタート', '追加されたら、そこから診断できるで。'],
  ];
  const ol = el('ol', 'next-steps');
  steps.forEach(([t, d], i) => {
    const li = el('li');
    const no = el('span', 'next-no', String(i + 1));
    no.setAttribute('aria-hidden', 'true');
    const body = el('span', 'next-body');
    body.append(el('strong', null, t), el('span', null, d));
    li.append(no, body);
    ol.append(li);
  });
  sec.append(ol);

  if (HAS_FOLLOW_URL()) {
    const again = makeFollowButton();
    again.classList.add('btn-link-bottom');
    sec.append(again);
  }
  sec.append(el('p', 'next-note', '※「親しい友達」への追加まで、約6時間くらいかかります。'));
  return sec;
}

/* ============================================================
 * 結果を画像にして保存する(外部ライブラリなし。canvasで描く)
 * スマホ: 共有シートが開くので「画像を保存」で写真に入る
 * パソコン: PNGがダウンロードされる
 * ============================================================ */
const SHARE_COLORS = {
  ink: '#14112b', muted: '#55506e', cyan: '#00e5ff', lime: '#b8ff2c', yellow: '#ffe600',
  purple: '#b68bff', pink: '#ff6bf0', softCyan: '#dcfbff', softPink: '#ffe6fc',
};
const HUE_COLOR = { norm: SHARE_COLORS.cyan, oil: SHARE_COLORS.yellow, dry: SHARE_COLORS.purple, mix: SHARE_COLORS.lime, sens: SHARE_COLORS.pink };
const SHARE_FONT = 'system-ui, -apple-system, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", "Noto Sans JP", Meiryo, sans-serif';
const SHARE_MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

function loadImage(src) {
  return new Promise((resolve) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => resolve(null);
    i.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// 太い黒フチ+ずらした影のボックス
function popBox(ctx, x, y, w, h, r, fill, shadow, line) {
  const C = SHARE_COLORS;
  if (shadow) {
    roundRect(ctx, x + shadow, y + shadow, w, h, r);
    ctx.fillStyle = C.ink;
    ctx.fill();
  }
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = line || 6;
  ctx.strokeStyle = C.ink;
  ctx.stroke();
}

// 日本語を1文字ずつ測って折り返す
function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  Array.from(text).forEach((ch) => {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      // 句読点や「!」が行頭に来ないようにする
      if (/^[、。!?!?」』)]$/.test(ch)) { line += ch; return; }
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  });
  if (line) lines.push(line);
  return lines;
}

function shareData(r) {
  const type = TYPES[r.base];
  const onlySensitive = r.sensitive && r.base === 'normal';
  const ex = onlySensitive ? SENS_EXTRA : TYPE_EXTRA[r.base];
  const chips = [];
  if (r.sensitive && !onlySensitive) chips.push(['敏感肌も重なってる', true]);
  if (onlySensitive) chips.push(['あぶらと水分のバランスは普通', false]);
  if (r.acne) chips.push(['ニキビができやすい傾向', true]);
  return {
    ex,
    title: onlySensitive ? '敏感肌' : type.name,
    catchCopy: onlySensitive ? SENSITIVE.catchCopy : type.catchCopy,
    chips,
  };
}

async function drawResultImage(r) {
  const C = SHARE_COLORS;
  const d = shareData(r);
  const charImg = await loadImage('char.webp');
  if (document.fonts && document.fonts.ready) { try { await document.fonts.ready; } catch (e) { /* なにもしない */ } }

  const W = 1080;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const F = (size, weight, mono) => (weight || 900) + ' ' + size + 'px ' + (mono ? SHARE_MONO : SHARE_FONT);

  // --- 先に高さを決める(可変の部分だけ測る) ---
  const cardX = 60, cardW = 960, inX = 110, inW = 860;
  ctx.font = F(38);
  // セリフは「! 」の区切りで改行する
  const sayLines = [].concat.apply([], d.ex.say.split(' ').map((part) => wrapText(ctx, part, 700)));
  ctx.font = F(36, 800);
  const catchLines = wrapText(ctx, d.catchCopy, inW);
  const stageH = 640;
  const nameH = 170;
  const chipsH = d.chips.length ? 30 + d.chips.length * 76 : 0;
  const meterH = 3 * 118;
  const cardTop = 190;
  const cardH = 90 + stageH + 40 + nameH + 30 + catchLines.length * 54 + chipsH + 50 + 60 + meterH + 40;
  const footerH = 170;
  const H = Math.max(1920, cardTop + cardH + footerH);
  canvas.width = W;
  canvas.height = H;

  // --- 背景(白+ドット) ---
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(20,17,43,.09)';
  for (let y = 20; y < H; y += 40) for (let x = 20; x < W; x += 40) {
    ctx.beginPath(); ctx.arc(x, y, 2.8, 0, Math.PI * 2); ctx.fill();
  }

  const offset = Math.max(0, (H - (cardTop + cardH + footerH)) / 2);
  const top = cardTop + offset;

  // --- ヘッダー ---
  popBox(ctx, 60, top - 120, 76, 76, 22, C.lime, 6);
  ctx.fillStyle = C.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = F(40);
  ctx.fillText('S', 98, top - 81);
  ctx.textAlign = 'left';
  ctx.font = F(42);
  ctx.fillText('肌タイプ診断', 160, top - 80);

  // --- カード ---
  popBox(ctx, cardX, top, cardW, cardH, 44, '#fff', 12);
  let y = top + 60;
  ctx.textAlign = 'center';
  ctx.fillStyle = C.ink;
  ctx.font = F(26, 800, true);
  ctx.fillText('Y O U R   S K I N   T Y P E', W / 2, y);
  y += 30;

  // ステージ(色+ななめストライプ)
  const sx = 100, sw = 880;
  popBox(ctx, sx, y, sw, stageH, 40, HUE_COLOR[d.ex.hue] || C.cyan, 0);
  ctx.save();
  roundRect(ctx, sx + 3, y + 3, sw - 6, stageH - 6, 37);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  ctx.lineWidth = 34;
  for (let k = -stageH; k < sw + stageH; k += 68) {
    ctx.beginPath(); ctx.moveTo(sx + k, y); ctx.lineTo(sx + k + stageH, y + stageH); ctx.stroke();
  }
  // ふきだし
  ctx.font = F(38);
  const bw = Math.max.apply(null, sayLines.map((l) => ctx.measureText(l).width)) + 64;
  const bh = sayLines.length * 52 + 32;
  const bx = W / 2 - bw / 2, by = y + 30;
  // キャラ(下にくっつける)
  const charTop = by + bh + 34;
  if (charImg) {
    const ch = y + stageH - charTop + 20;
    const cw = ch * 581 / 760;
    ctx.drawImage(charImg, W / 2 - cw / 2, charTop, cw, ch);
  }
  ctx.restore();
  popBox(ctx, bx + 5, by + 5, bw, bh, 30, C.ink, 0, 0.01);
  popBox(ctx, bx, by, bw, bh, 30, '#fff', 0);
  // しっぽ
  ctx.save();
  ctx.translate(W / 2, by + bh);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#fff';
  ctx.fillRect(-14, -14, 28, 28);
  ctx.lineWidth = 6;
  ctx.strokeStyle = C.ink;
  ctx.beginPath(); ctx.moveTo(14, -14); ctx.lineTo(14, 14); ctx.lineTo(-14, 14); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = C.ink;
  ctx.font = F(38);
  sayLines.forEach((l, i) => ctx.fillText(l, W / 2, by + 16 + 26 + i * 52));
  // ステージのフチをもう一度(キャラの上に)
  roundRect(ctx, sx, y, sw, stageH, 40);
  ctx.lineWidth = 6; ctx.strokeStyle = C.ink; ctx.stroke();
  y += stageH + 40;

  // --- バッジ + ニックネーム + タイプ名 ---
  const embS = 150;
  ctx.font = F(34);
  const nickW = ctx.measureText(d.ex.nick).width;
  ctx.font = F(92);
  const titleW = ctx.measureText(d.title).width;
  const groupW = embS + 36 + Math.max(nickW, titleW);
  const gx = W / 2 - groupW / 2;
  popBox(ctx, gx, y + 10, embS, embS, 40, HUE_COLOR[d.ex.hue] || C.cyan, 7);
  ctx.fillStyle = C.ink;
  ctx.font = F(76);
  ctx.textAlign = 'center';
  ctx.fillText(d.ex.kanji, gx + embS / 2, y + 10 + embS / 2 + 4);
  ctx.textAlign = 'left';
  ctx.fillStyle = C.muted;
  ctx.font = F(34);
  ctx.fillText(d.ex.nick, gx + embS + 36, y + 48);
  ctx.fillStyle = C.ink;
  ctx.font = F(92);
  ctx.fillText(d.title, gx + embS + 36, y + 122);
  y += nameH + 30;

  // --- キャッチコピー ---
  ctx.textAlign = 'center';
  ctx.font = F(36, 800);
  catchLines.forEach((l) => { ctx.fillText(l, W / 2, y + 20); y += 54; });

  // --- チップ ---
  if (d.chips.length) {
    y += 30;
    ctx.font = F(32, 800);
    d.chips.forEach(([t, sens]) => {
      const w = ctx.measureText(t).width + 60;
      popBox(ctx, W / 2 - w / 2, y, w, 60, 30, sens ? C.softPink : C.softCyan, 0, 4);
      ctx.fillStyle = C.ink;
      ctx.fillText(t, W / 2, y + 32);
      y += 76;
    });
  }
  y += 50;

  // --- 3つのスコア ---
  ctx.font = F(36);
  const stw = ctx.measureText('3つのスコア').width + 48;
  ctx.save();
  ctx.translate(inX, y);
  ctx.rotate(-0.021);
  popBox(ctx, 0, -10, stw, 64, 18, C.lime, 6);
  ctx.fillStyle = C.ink;
  ctx.textAlign = 'left';
  ctx.fillText('3つのスコア', 24, 23);
  ctx.restore();
  y += 80;

  const axisColor = { oil: C.yellow, dry: C.cyan, sens: C.pink };
  AXES_INFO.filter((info) => axisColor[info.key]).slice(0, 3).forEach((info) => {
    const v = r.score[info.key];
    const level = levelOf(v, THRESHOLDS[info.threshold]);
    ctx.textAlign = 'left';
    ctx.fillStyle = C.ink;
    ctx.font = F(34);
    ctx.fillText(info.label, inX, y + 20);
    // レベルのピル(右端)
    ctx.font = F(26, 800);
    const lw = ctx.measureText(level).width + 36;
    const lx = inX + inW - lw;
    popBox(ctx, lx, y, lw, 42, 21, level === '高め' ? C.ink : level === 'やや高め' ? C.yellow : '#fff', 0, 4);
    ctx.fillStyle = level === '高め' ? '#fff' : C.ink;
    ctx.textAlign = 'center';
    ctx.fillText(level, lx + lw / 2, y + 22);
    ctx.textAlign = 'right';
    ctx.fillStyle = C.ink;
    ctx.font = F(30, 800, true);
    ctx.fillText(v.toFixed(1) + ' / 10', lx - 14, y + 22);
    // バー
    const ty = y + 52, th = 40;
    roundRect(ctx, inX, ty, inW, th, th / 2);
    ctx.fillStyle = '#fff'; ctx.fill();
    const fw = Math.max(0, Math.min(1, v / 10)) * inW;
    if (fw > 0) {
      ctx.save();
      roundRect(ctx, inX, ty, inW, th, th / 2);
      ctx.clip();
      ctx.fillStyle = axisColor[info.key];
      ctx.fillRect(inX, ty, fw, th);
      ctx.fillStyle = 'rgba(255,255,255,.45)';
      ctx.fillRect(inX, ty, fw, th * 0.45);
      ctx.fillStyle = C.ink;
      ctx.fillRect(inX + fw - 3, ty, 6, th);
      ctx.restore();
    }
    roundRect(ctx, inX, ty, inW, th, th / 2);
    ctx.lineWidth = 6; ctx.strokeStyle = C.ink; ctx.stroke();
    y += 118;
  });

  // --- フッター ---
  const fy = top + cardH + 80;
  ctx.textAlign = 'center';
  ctx.fillStyle = C.ink;
  ctx.font = F(38);
  ctx.fillText('あなたも診断してみてな!', W / 2, fy);
  if (/^https?:/.test(location.protocol)) {
    ctx.fillStyle = C.muted;
    ctx.font = F(28, 800, true);
    ctx.fillText(location.host + location.pathname.replace(/index\.html$/, ''), W / 2, fy + 56);
  }

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
    } catch (e) {
      reject(e);
    }
  });
}

function buildSaveImage(r) {
  const wrap = el('div', 'save-image');
  const btn = el('button', 'btn btn-ghost btn-block', '結果を画像で保存');
  btn.type = 'button';
  const status = el('p', 'copy-status');
  status.setAttribute('role', 'status');
  const preview = el('figure', 'save-preview');
  preview.hidden = true;

  const fileName = 'hada-shindan-' + (r.sensitive && r.base === 'normal' ? 'sensitive' : r.base) + '.png';
  let file = null;
  let url = null;
  // 結果が出た時点で先に作っておく(iPhoneはタップ直後でないと共有シートが開かないため)
  const ready = drawResultImage(r).then((blob) => {
    file = new File([blob], fileName, { type: 'image/png' });
    url = URL.createObjectURL(blob);
    return file;
  }).catch(() => null);

  const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  function showPreview(msg) {
    if (!url) return;
    preview.replaceChildren();
    const im = img(url, '', '診断結果の画像', 1080, 1920);
    preview.append(im, el('figcaption', null, msg));
    preview.hidden = false;
  }

  function download() {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.append(a);
    a.click();
    a.remove();
  }

  btn.addEventListener('click', async () => {
    status.textContent = '';
    const f = file || await ready;
    if (!f) {
      status.textContent = '画像を作れませんでした。画面のスクショで保存してな。';
      return;
    }
    if (isTouch && navigator.canShare && navigator.canShare({ files: [f] })) {
      try {
        await navigator.share({ files: [f] });
        status.textContent = '「画像を保存」を選ぶと、写真に保存されるで。';
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') return; // 自分で閉じたとき
      }
    }
    if (isTouch) {
      showPreview('この画像を長押しして「写真に保存」(「画像を保存」)を選んでな。');
      status.textContent = '下の画像を長押しすると保存できるで。';
      return;
    }
    download();
    status.textContent = '画像を保存しました。';
  });

  wrap.append(btn, status, preview);
  return wrap;
}

/* ----- 結果画面 ----- */
function renderResult(r) {
  const root = refs.resultRoot;
  root.replaceChildren();

  const type = TYPES[r.base];
  const onlySensitive = r.sensitive && r.base === 'normal';
  const ex = onlySensitive ? SENS_EXTRA : TYPE_EXTRA[r.base];
  const plan = TYPE_EXTRA[r.base];
  const title = onlySensitive ? '敏感肌' : type.name;
  const catchCopy = onlySensitive ? SENSITIVE.catchCopy : type.catchCopy;
  const paragraphs = onlySensitive
    ? [SENSITIVE.desc, SENSITIVE.normalNote]
    : r.sensitive ? [type.desc, SENSITIVE.desc] : [type.desc];
  const terms = type.terms.concat(r.sensitive ? SENSITIVE.terms : []);

  // 1) キャラ + タイプ名(短く)
  const hero = el('section', 'card result-hero hue-' + ex.hue);
  hero.append(el('p', 'eyebrow', 'YOUR SKIN TYPE'));
  const stage = el('div', 'res-stage');
  stage.append(el('p', 'say', ex.say), img('char.webp', '', '「関西人」Tシャツのキャラクター', 581, 760));
  hero.append(stage);

  const name = el('div', 'res-name');
  const nameText = el('div');
  nameText.append(el('p', 'result-nick', ex.nick));
  const h2 = el('h2', 'result-title', title);
  h2.id = 'result-title';
  h2.tabIndex = -1;
  nameText.append(h2);
  name.append(emblem(ex, 'lg'), nameText);
  hero.append(name, el('p', 'result-catch', catchCopy));

  const chips = el('ul', 'chips');
  if (r.sensitive && !onlySensitive) chips.append(el('li', 'chip chip-sens', '敏感肌も重なってる'));
  if (onlySensitive) chips.append(el('li', 'chip', 'あぶらと水分のバランスは普通'));
  if (r.acne) chips.append(el('li', 'chip chip-sens', 'ニキビができやすい傾向'));
  if (chips.children.length) hero.append(chips);

  hero.append(more('くわしい説明を読む', (body) => {
    paragraphs.forEach((p) => body.append(el('p', null, p)));
    const dl = el('dl', 'terms');
    terms.forEach(([word, meaning]) => dl.append(el('dt', null, word), el('dd', null, meaning)));
    body.append(dl);
  }));
  root.append(hero);

  // 1.5) 次の診断(フォロワー限定)への案内:診断結果のすぐ下
  root.append(buildNextCard());

  // 2) スコア(顔マップ + バー)
  const meters = makeCard('3つのスコア', 'tone-lime');
  const grid = el('div', 'score-grid');
  const fm = el('div', 'facemap-box');
  fm.append(buildFaceMap(r.score));
  const legend = el('p', 'legend');
  [['#ffe600', 'Tゾーン=皮脂'], ['#00e5ff', 'ほお=水分不足'], ['#ff6bf0', 'あご=敏感さ']].forEach(([c, t]) => {
    const sp = el('span', null, t);
    sp.style.setProperty('--c', c);
    legend.append(sp);
  });
  fm.append(legend);
  const bars = el('div', 'bars');
  AXES_INFO.forEach((info) => bars.append(buildMeter(info, r.score[info.key])));
  grid.append(fm, bars);
  meters.append(grid, more('スコアの見かた', (body) => {
    AXES_INFO.forEach((info) => body.append(el('p', null, info.label + ':' + info.desc)));
    body.append(el('p', 'meter-desc', 'スコアは10問の答えから計算した目安(0〜10)。成長期は肌が変わりやすいから、ときどき診断し直してみよう。'));
  }));
  root.append(meters);

  // 3) 強み / 注意
  const duo = el('div', 'duo');
  const good = makeCard('強み', 'tone-cyan');
  good.append(bulletList(ex.strengths));
  const warn = makeCard('気をつけたい', 'tone-pink');
  warn.append(bulletList(ex.cautions.concat(r.sensitive && !onlySensitive ? SENS_EXTRA.cautions : []), 'avoid-list'));
  duo.append(good, warn);
  root.append(duo);

  // 4) ケア(タップで開く)
  const care = makeCard('おすすめのケア', 'tone-cyan');
  care.append(el('p', 'tap-hint', 'タップするとやり方が見られるよ'));
  const cg = el('div', 'care-grid');
  CARE_SECTIONS.forEach(([key]) => {
    const d = el('details', 'care-tile care-' + key);
    const sm = el('summary');
    const ico = el('span', 'care-ico', CARE_UI[key][0]);
    ico.setAttribute('aria-hidden', 'true');
    const tx = el('span', 'care-text');
    tx.append(el('span', 'care-name', CARE_UI[key][1]), el('span', 'care-quick', plan.quick[key]));
    sm.append(ico, tx);
    d.append(sm, bulletList(type.care[key]));
    cg.append(d);
  });
  care.append(cg);
  root.append(care);

  // 5) 1日の流れ
  const sch = makeCard('1日のケアの流れ', 'tone-lime');
  [['☀️ 朝', plan.sched.morning, 'day'], ['🌙 夜', plan.sched.night, 'night']].forEach(([label, steps, cls]) => {
    sch.append(el('h4', 'flow-title', label));
    const ol = el('ol', 'flow ' + cls);
    steps.forEach(([ico, t]) => {
      const li = el('li');
      const i = el('span', 'tile-ico', ico);
      i.setAttribute('aria-hidden', 'true');
      li.append(i, el('span', null, t));
      ol.append(li);
    });
    sch.append(ol);
  });
  root.append(sch);

  // 6) 選ぶときの目安
  const ing = makeCard('選ぶときの目安', 'tone-purple');
  const ul = el('ul', 'tiles ing');
  ex.good.concat(r.sensitive && !onlySensitive ? SENS_EXTRA.good.slice(0, 1) : []).forEach(([n, why]) => {
    const li = el('li', 'tile');
    li.append(el('span', null, n), el('small', null, why));
    ul.append(li);
  });
  ing.append(ul, el('p', 'note', ex.careful));
  root.append(ing);

  // 7) 敏感肌のコツ
  if (r.sensitive) {
    const sens = makeCard('敏感肌のコツ', 'tone-pink');
    sens.append(tiles(SENS_QUICK, 'tips'), more('ぜんぶ見る', (body) => body.append(bulletList(SENSITIVE.tips))));
    root.append(sens);
  }

  // 8) ニキビ傾向
  if (r.acne) {
    const acne = makeCard('ニキビができやすい傾向', 'tone-pink');
    acne.append(tiles(ACNE_QUICK, 'tips'), el('p', 'note' + (r.acneSevere ? ' note-strong' : ''), ACNE.derm));
    if (r.acneSevere) acne.append(el('p', 'note note-strong', ACNE.dermSevere));
    acne.append(more('ニキビのケアをくわしく', (body) => {
      body.append(el('p', null, ACNE.desc), bulletList(ACNE.tips));
    }));
    root.append(acne);
  }

  // 9) NG行動(キャラが注意)
  const avoid = makeCard('これはアカン!', 'tone-pink');
  avoid.append(coach('やりがちやけど、肌には逆効果やで!'));
  const ng = NG_COMMON.concat(NG_TYPE[r.base] || [], r.sensitive ? NG_SENS : []);
  avoid.append(tiles(ng), more('くわしい理由', (body) => {
    body.append(bulletList(COMMON_AVOID.concat(type.avoid, r.sensitive ? SENSITIVE.avoid : []), 'avoid-list'));
  }));
  root.append(avoid);

  // 10) ほかのタイプ
  const others = makeCard('ほかの肌タイプ', 'tone-cyan');
  const tg = el('ul', 'type-grid');
  renderTypeGrid(tg, [onlySensitive ? 'sens' : r.base].concat(r.sensitive && !onlySensitive ? ['sens'] : []));
  others.append(tg);
  root.append(others);

  // 11) 画像で保存 / もう一度 / 注意書き(いちばん下)
  const actions = el('div', 'actions');
  actions.append(coach('ほな、また試してみてな!'));
  const save = buildSaveImage(r);
  const again = el('button', 'btn btn-primary btn-block', 'もう一度診断する');
  again.type = 'button';
  again.addEventListener('click', restart);
  actions.append(save, again);
  root.append(actions);

  root.append(el('p', 'disclaimer', DISCLAIMER));
}

/* ----- トップのタイプ一覧 ----- */
(() => {
  const grid = $('type-grid');
  if (grid) renderTypeGrid(grid, null);
})();
