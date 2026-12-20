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
    hint: 'いつもの感じに近いものを選んでね。',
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
 * 結果画面の追加データ(キャラ名・強み・1日のスケジュール・成分の目安)
 * kanji: バッジの文字 / hue: バッジの色(style.cssの emb-○○)
 * ============================================================ */
const TYPE_EXTRA = {
  normal: {
    nick: '安定のバランサー', kanji: '普', hue: 'norm',
    strengths: ['トラブルが少なく、基本のケアの手ごたえを感じやすい', '季節や生活に合わせて、少し調整するだけで保ちやすい'],
    cautions: ['「大丈夫」と油断して、ケアをさぼりがち', '成長期は、急に肌の状態が変わることがある'],
    morning: ['ぬるま湯で洗う(または軽く洗顔)', '化粧水で水分を足す', '日焼け止めをぬる'],
    night: ['洗顔料をよく泡立てて、やさしく洗う', '化粧水で整える(乾く日は乳液も)', '枕カバーやタオルは清潔に'],
    good: [['グリセリン', '水分をとどめやすい、定番の保湿成分'], ['ヒアルロン酸', 'うるおいを保つ目安になる成分']],
    careful: 'アルコール(エタノール)が多いものは、ヒリヒリするときは避けて、少量から試そう。',
  },
  oily: {
    nick: 'フルパワー型', kanji: '脂', hue: 'oil',
    strengths: ['うるおいは保ちやすく、カサつきは少なめ', '洗顔と軽い保湿を整えるだけで、印象がぐっと変わりやすい'],
    cautions: ['テカリが気になって洗いすぎると、かえって乾きやすい', '汗をかいたあとそのままにすると、ニキビのもとになりやすい'],
    morning: ['ぬるま湯で洗う(皮脂が気になる日は洗顔料を少量)', 'さっぱり系の化粧水で水分を足す', 'さらっとした日焼け止めをぬる'],
    night: ['洗顔料をよく泡立てて、Tゾーンから洗う', 'ぬるま湯でしっかりすすぐ', 'ジェルなど軽い保湿で仕上げる'],
    good: [['グリセリン', '水分をとどめる定番の保湿成分'], ['ヒアルロン酸', 'さっぱりした使い心地で水分を補いやすい'], ['「ノンコメドジェニック」表示', '毛穴がつまりにくいかを試験したことを示す目安']],
    careful: 'こってりしたクリームや油分が多いものは、ベタつきやすいので少量から。',
  },
  dry: {
    nick: 'クールなドライ型', kanji: '乾', hue: 'dry',
    strengths: ['テカリやベタつきが少なく、さっぱりした印象', 'ニキビは比較的できにくい人も多い(個人差あり)'],
    cautions: ['つっぱりや粉ふきを放っておくと、赤みやかゆみにつながることも', '熱いお湯や洗いすぎで、さらに乾きやすくなる'],
    morning: ['ぬるま湯だけ、またはやさしく洗う', '化粧水のあと、乳液で水分にフタをする', '保湿タイプの日焼け止めをぬる'],
    night: ['泡でなでるように洗う', 'タオルは押さえるだけ。1分以内に保湿する', '乾く部分は乳液やクリームを重ねづけ'],
    good: [['セラミド', '肌にもともとある、水分をためこむ成分'], ['ヒアルロン酸', '水分をかかえこみやすい保湿成分'], ['グリセリン', '手に入りやすく、使いやすい保湿成分']],
    careful: 'アルコール(エタノール)が多いものや、スースーする強い使用感のものは、乾燥が気になるときは控えめに。',
  },
  mixed: {
    nick: 'ツインフェイス型', kanji: '混', hue: 'mix',
    strengths: ['部位ごとに調整できると、ケアの手ごたえを感じやすい', 'Tゾーンとほおで使い分けるだけで、ぐっとラクになる'],
    cautions: ['顔全体を同じケアにすると、どこかが「やりすぎ」か「足りない」になりやすい', 'テカリを気にして強く洗うと、ほおが乾きやすい'],
    morning: ['ぬるま湯で洗う(Tゾーンだけ洗顔料でもOK)', '化粧水は顔全体に', '乾くほおだけ乳液を足して、日焼け止めをぬる'],
    night: ['Tゾーンから泡をのせて、ほおは最後に短く', 'ぬるま湯でしっかりすすぐ', 'Tゾーンは軽く、ほお・口まわりは多めに保湿'],
    good: [['グリセリン', '顔全体に使いやすい保湿成分'], ['ヒアルロン酸', '乾く部分の水分補給に'], ['ジェルタイプの保湿', 'Tゾーン用の、軽い使い心地の目安']],
    careful: 'こってり系は顔全体につけず、乾く部分だけに使うのがコツ。',
  },
};

const SENS_EXTRA = {
  nick: 'センサー型', kanji: '敏', hue: 'sens',
  strengths: ['肌の変化に気づきやすく、早めに対処しやすい', '合わないものを見つけたら、ケアをシンプルにできる'],
  cautions: ['新しい商品を一度に試すと、原因がわからなくなる', 'かゆいときに強くかくと、赤みが長引きやすい'],
  good: [['「無香料」「無着色」の表示', '刺激になりにくいものを選ぶ目安'], ['シンプルな成分', 'アイテム数と成分が少ないほど、合わない原因を見つけやすい'], ['パッチテスト', '新しいものは、腕の内側で先に試す']],
  careful: 'どれも全員に合う保証はありません。赤み・かゆみが出たら使うのをやめて、ひどいときは皮膚科へ。',
};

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

/* ----- 結果 ----- */
function buildMeter(info, value) {
  const high = THRESHOLDS[info.threshold];
  const level = levelOf(value, high);

  const wrap = el('div', 'meter');
  const head = el('div', 'meter-head');
  head.append(el('span', 'meter-label', info.label), el('span', 'meter-value', value.toFixed(1) + ' / 10(' + level + ')'));

  const track = el('div', 'meter-track');
  track.setAttribute('role', 'meter');
  track.setAttribute('aria-label', info.label);
  track.setAttribute('aria-valuemin', '0');
  track.setAttribute('aria-valuemax', '10');
  track.setAttribute('aria-valuenow', String(value));
  track.setAttribute('aria-valuetext', '10点中' + value.toFixed(1) + '点、' + level);
  const fill = el('div', 'meter-fill axis-' + info.key);
  track.append(fill);

  wrap.append(head, el('p', 'meter-desc', info.desc), track);

  requestAnimationFrame(() => requestAnimationFrame(() => {
    fill.style.width = Math.max(0, Math.min(100, value * 10)) + '%';
  }));
  return wrap;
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

function emblem(ex, size) {
  const b = el('span', 'emblem emblem-' + size + ' emb-' + ex.hue);
  b.append(el('span', 'emblem-char', ex.kanji));
  b.setAttribute('aria-hidden', 'true');
  return b;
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

  // 1) タイプ名(キャラクター)と説明
  const hero = el('section', 'card result-hero');
  hero.append(el('p', 'eyebrow', 'YOUR SKIN TYPE'), emblem(ex, 'lg'));
  hero.append(el('p', 'result-nick', '〜 ' + ex.nick + ' 〜'));
  const h2 = el('h2', 'result-title', title);
  h2.id = 'result-title';
  h2.tabIndex = -1;
  hero.append(h2, el('p', 'result-catch', catchCopy));

  const chips = el('ul', 'chips');
  if (r.sensitive && !onlySensitive) chips.append(el('li', 'chip chip-sens', '敏感肌も重なっています'));
  if (onlySensitive) chips.append(el('li', 'chip', 'あぶらと水分のバランスは普通'));
  if (r.acne) chips.append(el('li', 'chip chip-sens', 'ニキビができやすい傾向'));
  if (chips.children.length) hero.append(chips);

  paragraphs.forEach((p) => hero.append(el('p', null, p)));

  const termsBox = el('div', 'terms');
  termsBox.append(el('p', 'terms-title', 'ことばメモ'));
  const dl = el('dl');
  terms.forEach(([word, meaning]) => {
    dl.append(el('dt', null, word), el('dd', null, meaning));
  });
  termsBox.append(dl);
  hero.append(termsBox);
  root.append(hero);

  // 2) スコアバー
  const meters = makeCard('3つのチェック結果');
  AXES_INFO.forEach((info) => meters.append(buildMeter(info, r.score[info.key])));
  meters.append(el('p', 'meter-note', 'スコアは10問の答えから計算した目安(0〜10)です。成長期は肌の状態が変わりやすいので、ときどき診断し直してみよう。'));
  root.append(meters);

  // 3) 強み / 気をつけたいところ
  const strengths = ex.strengths.slice();
  const cautions = ex.cautions.concat(r.sensitive && !onlySensitive ? SENS_EXTRA.cautions : []);
  const duo = el('div', 'duo');
  const good = makeCard('このタイプの強み', 'card-good');
  good.append(bulletList(strengths));
  const warn = makeCard('気をつけたいところ', 'card-warn');
  warn.append(bulletList(cautions, 'avoid-list'));
  duo.append(good, warn);
  root.append(duo);

  // 4) おすすめケア
  const care = makeCard('おすすめのケア');
  CARE_SECTIONS.forEach(([key, label]) => {
    const block = el('div', 'care-block');
    block.append(el('h4', 'care-title', label), bulletList(type.care[key]));
    care.append(block);
  });
  root.append(care);

  // 5) 1日のケアスケジュール
  const sch = makeCard('1日のケアスケジュール');
  const cols = el('div', 'schedule');
  [['朝', plan.morning], ['夜', plan.night]].forEach(([label, steps]) => {
    const col = el('div', 'sch-col');
    col.append(el('h4', 'sch-title', label));
    const ol = el('ol', 'steps');
    steps.forEach((t) => ol.append(el('li', null, t)));
    col.append(ol);
    cols.append(col);
  });
  sch.append(cols);
  root.append(sch);

  // 6) 相性のいい成分・選び方の目安
  const ing = makeCard('選ぶときの目安(相性のいい成分・表示)');
  const ul = el('ul', 'ing');
  const goodList = ex.good.concat(r.sensitive && !onlySensitive ? SENS_EXTRA.good.slice(0, 1) : []);
  goodList.forEach(([name, why]) => {
    const li = el('li');
    li.append(el('strong', null, name), el('span', null, why));
    ul.append(li);
  });
  ing.append(ul, el('p', 'note', ex.careful));
  root.append(ing);

  // 7) 敏感肌のプラスアドバイス
  if (r.sensitive) {
    const sens = makeCard('敏感肌さんのプラスアドバイス');
    sens.append(bulletList(SENSITIVE.tips));
    root.append(sens);
  }

  // 8) ニキビ傾向の専用アドバイス
  if (r.acne) {
    const acne = makeCard(ACNE.title);
    acne.append(el('p', null, ACNE.desc), el('div', 'care-block'));
    acne.lastChild.append(bulletList(ACNE.tips));
    acne.append(el('p', 'note' + (r.acneSevere ? ' note-strong' : ''), ACNE.derm));
    if (r.acneSevere) acne.append(el('p', 'note note-strong', ACNE.dermSevere));
    root.append(acne);
  }

  // 9) 避けたいこと
  const avoidItems = COMMON_AVOID.concat(type.avoid, r.sensitive ? SENSITIVE.avoid : []);
  const avoid = makeCard('避けたいこと');
  avoid.append(bulletList(avoidItems, 'avoid-list'));
  root.append(avoid);

  // 10) 他のタイプ
  const others = makeCard('ほかの肌タイプ');
  const grid = el('ul', 'type-grid');
  renderTypeGrid(grid, [r.base === 'normal' && r.sensitive ? 'sens' : r.base].concat(r.sensitive && r.base !== 'normal' ? ['sens'] : []));
  others.append(grid);
  root.append(others);

  // 11) コピー / もう一度 / 注意書き(いちばん下)
  const actions = el('div', 'actions');
  const copy = el('button', 'btn btn-ghost btn-block', '結果をテキストでコピー');
  copy.type = 'button';
  const status = el('p', 'copy-status');
  status.setAttribute('role', 'status');
  copy.addEventListener('click', async () => {
    const text = '肌タイプ診断の結果は「' + title + '」(' + ex.nick + ')でした。\n'
      + '皮脂 ' + r.score.oil.toFixed(1) + ' / 水分不足 ' + r.score.dry.toFixed(1) + ' / 敏感さ ' + r.score.sens.toFixed(1) + '(各10点満点)'
      + (r.acne ? '\nニキビができやすい傾向あり' : '');
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'コピーしました。';
    } catch (e) {
      status.textContent = 'コピーできませんでした。';
    }
  });
  const again = el('button', 'btn btn-primary btn-block', 'もう一度診断する');
  again.type = 'button';
  again.addEventListener('click', restart);
  actions.append(copy, status, again);
  root.append(actions);

  root.append(el('p', 'disclaimer', DISCLAIMER));
}

/* ----- トップのタイプ一覧 ----- */
(() => {
  const grid = $('type-grid');
  if (grid) renderTypeGrid(grid, null);
})();
