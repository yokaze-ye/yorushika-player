/** 播放页的场景特效：墨迹（藍二乗）与樱花（春泥棒）。与歌词、进度条逻辑分离。 */
import { computed, nextTick, ref } from 'vue';
import { player, setCaptionColor } from '../lib/store';

type Egg = { kind: 'enter' } | { kind: 'timed'; at: number; duration: number };
const EGGS: Record<string, Egg> = {
  藍二乗: { kind: 'enter' },
  春泥棒: { kind: 'timed', at: 212, duration: 8 },
};
const eggKey = (title: string): string =>
  String(title || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .trim();
const EGG_BY_KEY: Record<string, Egg> = Object.fromEntries(Object.entries(EGGS).map(([k, v]) => [eggKey(k), v]));
const eggFor = (title?: string): Egg | null => (title ? EGG_BY_KEY[eggKey(title)] ?? null : null);

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

function makePetals(n: number): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  for (let i = 0; i < n; i++) {
    out.push({
      '--x': (Math.random() * 104 - 2).toFixed(1) + '%',
      '--s': (10 + Math.random() * 12).toFixed(1) + 'px',
      '--dur': (5.2 + Math.random() * 2).toFixed(2) + 's',
      '--delay': (Math.random() * 2.2).toFixed(2) + 's',
      '--sway': (Math.random() * 260 - 130).toFixed(0) + 'px',
      '--r0': (Math.random() * 140 - 70).toFixed(0) + 'deg',
      '--r1': (Math.random() * 460 - 140).toFixed(0) + 'deg',
      '--o': (0.7 + Math.random() * 0.28).toFixed(2),
    });
  }
  return out;
}

/** 每片花瓣「起飞时间 + 下落时长」，用来算出整批飘完的时刻 */
function petalEndMs(p: Record<string, string>): number {
  return (parseFloat(p['--delay'] || '0') + parseFloat(p['--dur'] || '0')) * 1000;
}

export function useNowPlayingScene() {
  const npEgg = computed(() => eggFor(player.title));
  const sceneOn = ref(false);
  const skyOn = ref(false);
  const inkBleed = ref(false);
  const inkBaked = ref(false);
  const wrapFade = ref(false);
  const sakuraSky = ref(false);
  const inkStyle = {
    backgroundImage: 'url(/ink.png)',
    backgroundSize: '100% 100%',
    backgroundPosition: '0 0',
    backgroundRepeat: 'no-repeat',
  };
  const washShow = ref(false);
  const washSettle = ref(false);
  const petals = ref<Array<Record<string, string>>>([]);

  let timers: number[] = [];
  function later(fn: () => void, ms: number): void {
    timers.push(window.setTimeout(fn, ms));
  }
  function clearTimers(): void {
    timers.forEach((timer) => window.clearTimeout(timer));
    timers = [];
  }

  /* ---------------- 墨迹彩蛋（藍二乗） ---------------- */
  function playInkEgg(): void {
    const egg = npEgg.value;
    if (!egg || egg.kind !== 'enter') return;
    clearTimers();
    sceneOn.value = true;
    inkBleed.value = false;
    wrapFade.value = false;
    skyOn.value = false;
    void nextTick(() => {
      // 重新触发 CSS 动画
      requestAnimationFrame(() => {
        inkBleed.value = true;
      });
    });
    later(() => {
      // 墨迹晕开的同时，天空渐变与标题栏一起变蓝：同缓动、同时长
      skyOn.value = true;
      setCaptionColor('#5cb3ef', 1900, 'sky');
      later(() => {
        wrapFade.value = true;
      }, 1900);
    }, 700);
  }

  /* ---------------- 春泥棒樱花彩蛋 ---------------- */
  let timedFired = false;
  let prewarmed = false;

  function playSakuraEgg(egg: Egg & { kind: 'timed' }): void {
    clearTimers();
    const total = egg.duration || 8;
    const dur = Math.max(2, Math.min(total, egg.at + total - (player.current || 0)));
    sceneOn.value = true;
    washSettle.value = false;
    washShow.value = true;
    sakuraSky.value = false;
    setCaptionColor('#f9c4d5', 1500, 'sakura');

    const spawned = makePetals(38);
    petals.value = spawned;
    const lastFall = Math.max(...spawned.map(petalEndMs));

    // 晕染完成后整页过渡成「上粉下白」，雾层再慢慢化掉
    later(() => {
      sakuraSky.value = true;
      setCaptionColor('#f7a6c4', 1900, 'sakura');
      later(() => {
        washSettle.value = true;
      }, 1500);
    }, 820);

    // 花瓣不硬切：等每一片都自然落完（动画里已经淡出）再清空节点，粉色背景保留
    later(() => {
      petals.value = [];
      washShow.value = false;
      washSettle.value = false;
    }, Math.max(lastFall, dur * 1000) + 400);
  }

  function checkTimedEgg(t: number): void {
    const egg = npEgg.value;
    if (!egg || egg.kind !== 'timed') return;
    if (!timedFired && t >= egg.at && t <= egg.at + (egg.duration || 12)) {
      timedFired = true;
      playSakuraEgg(egg);
    }
    if (!prewarmed && t >= egg.at - 12) {
      prewarmed = true;
      void preloadImage('/sakura-wash.png');
      void preloadImage('/sakura-petal.png');
    }
  }

  /* ---------------- 进场 / 离场 / 换歌 ---------------- */
  function resetScene(): void {
    clearTimers();
    sceneOn.value = false;
    skyOn.value = false;
    inkBleed.value = false;
    wrapFade.value = false;
    sakuraSky.value = false;
    washShow.value = false;
    washSettle.value = false;
    petals.value = [];
  }

  function enter(): void {
    const egg = npEgg.value;
    if (egg?.kind === 'enter') {
      void preloadImage('/ink.png').then(() => {
        inkBaked.value = true;
      });
      later(() => {
        if (npEgg.value === egg && !sceneOn.value) playInkEgg();
      }, 900);
    } else if (egg?.kind === 'timed') {
      void preloadImage('/sakura-wash.png');
      void preloadImage('/sakura-petal.png');
    }
  }

  function leave(): void {
    resetScene();
    timedFired = false;
    prewarmed = false;
    setCaptionColor('#e7e4dc', 600, 'paper');
  }

  function resetForTrackChange(): void {
    timedFired = false;
    prewarmed = false;
    resetScene();
    setCaptionColor('#e7e4dc', 600, 'paper');
  }

  function replay(): void {
    if (npEgg.value?.kind === 'enter') playInkEgg();
  }

  return {
    sceneOn,
    skyOn,
    inkBleed,
    inkBaked,
    wrapFade,
    sakuraSky,
    inkStyle,
    washShow,
    washSettle,
    petals,
    checkTimedEgg,
    enter,
    leave,
    resetForTrackChange,
    replay,
  };
}
