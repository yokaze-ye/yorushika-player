export interface RankableCandidate {
  bvid: string;
  title: string;
  author: string;
  duration: number;
  play?: number;
  pic?: string;
  mid?: number;
}

const BANNED = /翻唱|cover|伴奏|off\s*vocal|纯音乐|钢琴|吉他|指弹|架子鼓|教学|乐谱|谱|卡拉ok|ktv|鬼畜|混剪|片段|试听|音源|提取|无损|扒带|remix|串烧|合集/i;
const norm = (s: string): string =>
  String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\u3000·・、,，。.!！?？「」『』【】()（）\-–—_/\\]/g, '');

export function rankBiliCandidates<T extends RankableCandidate>(
  song: string,
  list: T[],
): { auto: T | null; candidates: T[]; all: T[] } {
  const target = norm(song);
  const artistRe = /ヨルシカ|yorushika|夜鹿|夜未眠/i;
  const scored = list
    .map((c) => {
      const t = norm(c.title + ' ' + c.author);
      let score = 0;
      if (t.includes(target) && target.length >= 2) score += 12;
      if (artistRe.test(c.title) || artistRe.test(c.author)) score += 6;
      if (/mv|official|公式|官方/i.test(c.title)) score += 2;
      if (BANNED.test(c.title)) score -= 30;
      if (c.duration < 60 || c.duration > 900) score -= 12;
      if (c.duration >= 120 && c.duration <= 420) score += 2;
      if (c.play && c.play > 50000) score += 2;
      return { ...c, score };
    })
    .sort((a, b) => b.score - a.score);
  const plausible = scored.filter((c) => c.score >= 12);
  const auto =
    plausible.length && plausible[0].score >= 18 && (plausible.length === 1 || plausible[0].score - plausible[1].score >= 4)
      ? plausible[0]
      : null;
  return {
    auto,
    candidates: plausible.slice(0, 8).map(({ score: _s, ...c }) => c as unknown as T),
    all: scored.slice(0, 12).map(({ score: _s, ...c }) => c as unknown as T),
  };
}
