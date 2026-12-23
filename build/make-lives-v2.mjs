/**
 * 生成 resources/lives.json（v2）：整场视频 + 每首歌的精确时间码。
 *
 * 数据来源：B 站 UP「黯雨流年」各场全场视频下 AqueXD_official / Wimper-8 的置顶时间轴评论，
 * 已去掉括号里的评价，只保留曲名/朗读段落与时间。
 *
 * 用法：node build/make-lives-v2.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(import.meta.dirname, '..', 'resources', 'lives.json');

/** "1:02:03" / "2:37" → 秒 */
function sec(t) {
  const parts = String(t).split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

const LIVES = [
  {
    id: 'zense-2021',
    title: 'ヨルシカ LIVE 2021「前世」',
    date: '2021',
    venue: '前世 2021',
    fullBvid: 'BV1tQxzz3EgL',
    raw: [
      ['02:37', '藍二乗'],
      ['07:16', 'だから僕は音楽を辞めた'],
      ['11:44', '雨とカプチーノ'],
      ['16:20', 'パレード'],
      ['21:40', '言って。'],
      ['27:25', 'ただ君に晴れ'],
      ['32:08', 'ヒッチコック'],
      ['36:08', '青年期、空き巣', 'inst'],
      ['37:30', '春ひさぎ'],
      ['41:15', '思想犯'],
      ['45:48', '花人局'],
      ['52:20', '春泥棒'],
      ['57:10', '海底、月明かり', 'inst'],
      ['58:27', 'ノーチラス'],
      ['1:03:20', 'Elma'],
      ['1:07:50', 'flashback', 'inst'],
      ['1:10:43', '冬眠'],
    ],
  },
  {
    id: 'moon-2022',
    title: 'ヨルシカ LIVE 2022「月光」',
    date: '2022',
    venue: '月光 2022',
    fullBvid: 'BV1Bg4vz2ENd',
    raw: [
      ['0:00', 'Poetry -海底にて-', 'reading'],
      ['01:11', '夕凪、某、花惑い'],
      ['04:44', '八月、某、月明かり'],
      ['09:28', 'Poetry -関町にて-', 'reading'],
      ['11:49', '藍二乗'],
      ['15:51', '神様のダンス'],
      ['20:21', '夜紛い'],
      ['24:04', 'Poetry -雨の街について-', 'reading'],
      ['25:34', '雨とカプチーノ'],
      ['30:06', '六月は雨上がりの街を書く'],
      ['34:39', '雨晴るる'],
      ['39:08', 'Poetry -ヴィスビーにて-', 'reading'],
      ['40:30', '踊ろうぜ'],
      ['44:43', '歩く'],
      ['48:24', '心に穴が空いた'],
      ['52:58', 'flashback', 'inst'],
      ['54:35', 'パレード'],
      ['59:43', '海底、月明かり', 'inst'],
      ['1:01:00', '憂一乗'],
      ['1:05:43', 'ノーチラス'],
      ['1:09:56', 'Poetry -走馬灯-', 'reading'],
      ['1:11:15', 'だから僕は音楽を辞めた'],
      ['1:15:44', 'Poetry -生まれ変わり-', 'reading'],
      ['1:18:36', 'elma 收信', 'reading'],
    ],
  },
  {
    id: 'moon-cat-2024',
    title: 'ヨルシカ LIVE 2024「月と猫のダンス」',
    date: '2024',
    venue: '月と猫のダンス',
    fullBvid: 'BV1Lwsxz5E7G',
    raw: [
      ['0:01', '朗読「絵描きの男」', 'reading'],
      ['4:32', 'ブレーメン'],
      ['10:40', '雨とカプチーノ'],
      ['15:24', '朗読「カナリア」', 'reading'],
      ['22:04', 'さよならモルテン'],
      ['27:07', '又三郎'],
      ['31:05', '朗読「蛙」', 'reading'],
      ['36:24', '月に吠える'],
      ['40:54', '451'],
      ['44:53', '朗読「電話」', 'reading'],
      ['50:52', '都落ち'],
      ['55:27', 'ただ君に晴れ'],
      ['58:52', 'チノカテ'],
      ['1:04:00', '朗読「砂浜」', 'reading'],
      ['1:13:45', '第五夜'],
      ['1:17:51', '雪国'],
      ['1:22:58', 'いさな'],
      ['1:27:51', '朗読「電話」', 'reading'],
      ['1:30:19', '斜陽'],
      ['1:33:49', '靴の花火'],
      ['1:39:03', '朗読「猫」', 'reading'],
      ['1:44:14', '左右盲'],
      ['1:48:48', '春泥棒'],
      ['1:53:59', 'アルジャーノン'],
      ['2:01:00', '朗読「個展」', 'reading'],
    ],
  },
  {
    id: 'zense-2024',
    title: 'ヨルシカ LIVE 2024「前世」',
    date: '2024',
    venue: '前世 2024',
    fullBvid: 'BV1Zc2FByEtn',
    raw: [
      ['0:29', '演出开始铃声', 'intro'],
      ['0:57', '朗読「緑道」', 'reading'],
      ['8:17', '負け犬にアンコールはいらない'],
      ['12:16', '言って。'],
      ['16:29', '朗読「夜鷹」', 'reading'],
      ['22:15', '靴の花火'],
      ['27:27', 'ヒッチコック'],
      ['31:51', 'ただ君に晴れ'],
      ['35:20', '朗読「虫、花」', 'reading'],
      ['40:14', 'ルバート'],
      ['44:20', '雨とカプチーノ'],
      ['49:08', '朗読「魚」', 'reading'],
      ['55:49', '嘘月'],
      ['1:00:48', '忘れてください'],
      ['1:04:37', '花に亡霊'],
      ['1:09:15', '朗読「櫻」', 'reading'],
      ['1:16:09', '晴る'],
      ['1:20:57', '冬眠'],
      ['1:27:55', '朗読「青年」', 'reading'],
      ['1:33:05', '詩書きとコーヒー'],
      ['1:37:19', 'パレード'],
      ['1:42:25', 'だから僕は音楽を辞めた'],
      ['1:46:43', '朗読「前世」', 'reading'],
      ['1:53:34', '左右盲'],
      ['1:58:08', '春泥棒'],
      ['2:03:57', '朗読「陽台」', 'reading'],
      ['2:12:37', 'n-buna + suis 致谢幕', 'outro'],
    ],
  },
  {
    id: 'tousaku-2025',
    title: 'ヨルシカ LIVE 2025「盗作」',
    date: '2025',
    venue: '盗作 2025',
    fullBvid: 'BV1owHt6cEr4',
    raw: [
      ['0:00', '朗読「追憶」', 'reading'],
      ['3:23', '春ひさぎ'],
      ['7:02', '思想犯'],
      ['11:24', '強盗と花束'],
      ['14:57', '朗読「バスを降りて」', 'reading'],
      ['17:02', '昼鳶'],
      ['20:19', 'レプリカント'],
      ['25:06', '花人局'],
      ['31:20', '朗読「山の草原」', 'reading'],
      ['37:02', '逃亡'],
      ['42:01', '風を食む'],
      ['46:34', '夜行'],
      ['50:18', '幼年期、思い出の中'],
      ['51:16', '嘘月'],
      ['56:21', '朗読「夏祭り」', 'reading'],
      ['59:53', '盗作'],
      ['1:03:57', '爆弾魔'],
      ['1:08:33', '春泥棒'],
      ['1:14:59', '花に亡霊'],
      ['1:20:00', '朗読「前世」', 'reading'],
      ['1:24:37', '前世（纯音乐 + 朗诵）', 'inst'],
      ['1:25:50', '前世（终曲）'],
    ],
  },
];

/** 整场视频实际时长（秒），来自 B 站接口 data.duration，用于光盘/录音时长匹配 */
const FULL_DURATION = {
  'zense-2021': 4638,
  'moon-2022': 4848,
  'moon-cat-2024': 8130,
  'zense-2024': 8088,
  'tousaku-2025': 5263,
};

const lives = LIVES.map((l) => {
  const fullDuration = FULL_DURATION[l.id];
  const songs = l.raw.map(([time, title, kind], i) => {
    const t = sec(time);
    const next = i + 1 < l.raw.length ? sec(l.raw[i + 1][0]) : fullDuration;
    const item = { title, t, dur: next - t, time };
    if (kind) item.kind = kind;
    return item;
  });
  return {
    timelineBy: {"zense-2021":"AqueXD_official","moon-2022":"AqueXD_official","moon-cat-2024":"AqueXD_official","zense-2024":"AqueXD_official","tousaku-2025":"Wimper-8"}[l.id],
    id: l.id,
    title: l.title,
    date: l.date,
    venue: l.venue,
    fullBvid: l.fullBvid,
    fullDuration,
    songs,
  };
});

fs.writeFileSync(OUT, JSON.stringify({ version: 3, uploader: { name: '黯雨流年', mid: 21968124 }, lives }, null, 2) + '\n', 'utf8');
for (const l of lives) console.log(l.id, l.songs.length, '段', l.songs[0].time, '→', l.songs[l.songs.length - 1].time, '| 全场', Math.floor(l.fullDuration / 60) + '分');
console.log('written', OUT);
