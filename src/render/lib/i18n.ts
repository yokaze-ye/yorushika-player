/**
 * 界面语言（中 / 英 / 日）。
 *
 * 移植自旧版 app/i18n.js：词表按「中文原文」建索引，渲染后对 DOM 做一次整树翻译，
 * 曲名 / 专辑名不在词表里，保持原文。这样 Vue 组件里继续写中文即可，不必到处塞 key。
 */
import { ref } from 'vue';
import { savePrefs } from './prefs';

export type Lang = 'zh' | 'en' | 'ja';
const KEY = 'yorushika.lang';

/** 没有存过偏好时跟随系统语言：日文系统用日文，英文系统用英文，其余中文 */
function systemLang(): Lang {
  const raw = (typeof navigator !== 'undefined' ? navigator.language : 'zh') || 'zh';
  const lang = raw.toLowerCase();
  if (lang.startsWith('ja')) return 'ja';
  if (lang.startsWith('en')) return 'en';
  return 'zh';
}

export const lang = ref<Lang>(systemLang());
try {
  const saved = localStorage.getItem(KEY);
  if (saved === 'en' || saved === 'ja' || saved === 'zh') lang.value = saved;
} catch {
  /* localStorage 不可用 */
}

const STATIC: Record<Lang, Record<string, string>> = {
  zh: {
    'nav.home': '首页', 'nav.albums': '专辑', 'nav.singles': '单曲', 'nav.mvs': 'MV 映像', 'nav.library': '我的曲库',
    'search.placeholder': '搜索歌曲、专辑、MV', 'search.label': '搜索',
    'player.none': '未在播放', 'player.pick': '选一首开始',
    'player.single': '单曲', 'unit.trackShort': '首', 'player.mute': '静音',
    'player.onlineTitle': '在线音源（有损）· 来源：lldazell', 'player.onlineBadge': '在线',
    'np.study': '假名注音（歌词放大）',
    'player.shuffle': '随机播放', 'player.order': '顺序播放', 'player.one': '单曲循环', 'player.prev': '上一首', 'player.play': '播放 / 暂停', 'player.next': '下一首',
    'player.repeat': '循环', 'player.volume': '音量', 'player.queue': '播放队列', 'player.mv': 'MV',
    'queue.title': '播放队列', 'queue.empty': '播放队列是空的', 'queue.hint': '把歌曲拖进这里，或点歌曲行右边的队列按钮手动加入；队列里的歌可以拖动排序', 'queue.remove': '移出队列', 'queue.added': '已加入播放队列', 'modal.open': '在浏览器打开', 'modal.externalPaused': '已在浏览器中打开，软件内 MV 已暂停。',
    'settings.title': '设置', 'settings.language': '语言', 'settings.close': '关闭', 'nav.works': '作品目录', 'lib.none': '未连接本地曲库',
    'nav.live': 'LIVE',
    'settings.note': '语言会立即切换；歌名、专辑名保留原文。',
    'settings.androidNote': 'Android 第一版：本地曲库、歌词与唱音学习（唱音数据来源 UtaTen）；暂不含 B 站在线音源、账号登录与 CD。',
    'desktopLyrics.title': '桌面歌词', 'desktopLyrics.buttonTitle': '桌面歌词：点击一次打开，点击两次锁定，点击三次关闭', 'desktopLyrics.note': '在桌面置顶显示当前歌词和中文逐字翻译；鼠标移入可拖动并调出控制面板（字号、上一首/下一首、播放/暂停、播放顺序、音量、锁定）。锁定后点击穿透且无法调出面板；按 {key} 解锁，或在主播放页连续点击三次关闭后再点击一次重新打开。', 'desktopLyrics.noteNoKey': '在桌面置顶显示当前歌词和中文逐字翻译；鼠标移入可拖动并调出控制面板（字号、上一首/下一首、播放/暂停、播放顺序、音量、锁定）。锁定后点击穿透且无法调出面板；在主播放页连续点击三次关闭后再点击一次重新打开即可解锁。', 'desktopLyrics.lock': '锁定桌面歌词', 'desktopLyrics.lockNote': '锁定后歌词窗口不拦截鼠标，也无法调出控制面板；按 {key} 或在主播放页连续点击三次关闭后再点击一次重新打开解锁。', 'desktopLyrics.lockNoteNoKey': '锁定后歌词窗口不拦截鼠标，也无法调出控制面板；在主播放页连续点击三次关闭后再点击一次重新打开解锁。',
    'about.title': '关于', 'about.author': '作者', 'about.version': '版本', 'about.build': '构建', 'about.buildId': '构建指纹',
    'about.license': '许可证', 'about.note': '官方发布包带 SHA-256 与签名；哈希或签名不符的包请勿运行。', 'about.diagnostics': '导出诊断包', 'update.check': '检查更新', 'update.checking': '正在检查更新…', 'update.latest': '已是最新版本（{v}）', 'update.available': '发现新版本 {v}', 'update.failed': '检查更新失败，请稍后再试', 'update.needsNewer': '此版本需要先升级到更新的版本', 'update.open': '前往下载', 'update.githubNote': '注意：检查更新需要使用 GitHub；若无法访问，请到 UP 动态使用网盘资源。', 'update.auto': '启动时自动检查更新', 'update.autoNote': '关闭后仍可在设置里手动检查；不会自动下载或安装。', 'notice.updateKicker': '发现更新', 'notice.updateTitle': '新版本 {v} 已发布', 'notice.updateBody': '可以前往 GitHub 查看更新说明并下载。',
    'about.expand': '展开', 'about.collapse': '收起',
    'bili.source': '使用 B 站作为音源', 'bili.note': '本机没有的歌，用 B 站视频的音轨来听（有损音质，仅个人试听）。',
    'bili.login': '登录 B 站', 'bili.account': 'B 站账号', 'bili.loggingIn': '正在登录 B 站…',
    'bili.loggedIn': '已登录', 'bili.loggedOut': '未登录 B 站', 'bili.logout': '退出',
    'bili.cache': '在线缓存', 'bili.clear': '清空',
    'bili.modeTitle': '音源模式', 'bili.modeMixShort': '本地优先', 'bili.modeBiliShort': '仅 B 站',
    'bili.modeMix': 'B 站音源与本地音源混合使用（本地优先）', 'bili.modeMixDesc': '有本地文件就播本地，没有时用 B 站音轨',
    'bili.modeBili': '仅使用 B 站音源', 'bili.modeBiliDesc': '本机有文件也使用 B 站视频音轨',
    'bili.cachePolicy': '在线音频缓存只保留最近 2 首，播放第 3 首时自动清掉最早一首；退出软件时清空音频缓存（登录态和歌词时间轴保留）。',
    'bili.pickTitle': '选择在线音源', 'bili.pickDesc': '没有找到官方视频，请选择要播放的 B 站视频：', 'bili.cancel': '取消',
    'bili.repickTitle': '重新选择在线来源', 'bili.repickDesc': '选择这首歌要使用的 B 站视频（换源后进度条与歌词会按新时长适配）：',
    'bili.current': '当前',
    'np.loading': '歌词加载中…', 'np.empty': '这首暂无歌词', 'np.failed': '歌词加载失败',
    'np.open': '打开歌词', 'np.pick': '先选一首歌', 'np.back': '返回',
    'np.sync': '歌词同步', 'np.sync.title': '歌词同步（在线音源 / 现场录音可微调）', 'np.sync.auto': '自动适配',
    'np.sync.offset': '当前偏移', 'np.sync.earlier': '歌词提前 0.5 秒', 'np.sync.later': '歌词延后 0.5 秒',
    'np.sync.reset': '重置', 'np.sync.resetTitle': '恢复自动适配',
    'np.sync.hintOnline': '在线音源已按视频时长自动适配；微调会按这个视频记住',
    'np.sync.hintLocal': '微调会按这首歌的本地文件记住',
    'np.sync.toastOffset': '歌词偏移', 'np.sync.toastResetOnline': '歌词已恢复自动适配', 'np.sync.toastResetLocal': '歌词已恢复默认同步',
    'nav.cd': 'CD', 'cd.title': 'CD / 光驱', 'cd.refresh': '刷新', 'cd.detecting': '检测光驱中…',
    'cd.noDrive': '没有检测到光驱', 'cd.noDisc': '光驱里没有可读的音乐 CD', 'cd.drive': '光驱',
    'cd.tracks': '{n} 轨', 'cd.total': '总时长 {t}', 'cd.track': '第 {n} 轨',
    'cd.cached': '已抓轨', 'cd.uncached': '未抓轨', 'cd.ripPlay': '抓轨并播放', 'cd.play': '播放',
    'cd.ripping': '抓轨中…', 'cd.ripAll': '全部抓轨', 'cd.ripAllProgress': '正在抓轨 {done}/{total}…',
    'cd.ripFail': '抓轨失败', 'cd.playFail': 'CD 音频播放失败', 'cd.done': '抓轨完成',
    'cd.needDisc': '请把音乐 CD 放入光驱后刷新',
    'cd.audioNote': '自动模式优先用 MCI 直接播放，暂停时立刻停转并记住位置、恢复时从原位继续；MCI 不可用时自动尝试 libcdio 缓冲流式，仍不可用再回退抓轨 WAV。也可以手动选择只用 MCI、只用 libcdio 缓冲流或只用抓轨 WAV；手动选择失败时不会自动切换到其他方式。',
    'cd.albumRecognized': '已识别专辑：{title}（按轨道时长匹配）', 'cd.liveRecognized': '疑似 LIVE：{title}（仅按时长，仍需音轨确认）',
    'cd.ambiguous': '时长相近，可能有歧义', 'cd.unknownDisc': '未识别的光盘——按轨道号显示，不加载歌词',
    'cd.mciFallback': 'MCI 不可用，自动改用 libcdio 缓冲流式',
    'cd.mciUnavailable': 'MCI 不可用；点击播放可重试，或换一种播放方式',
    'cd.mciStopped': 'MCI 已停止；再次点击播放会自动改用缓冲流式',
    'cd.streamFallback': '缓冲流式也不可用，已回退到抓轨 WAV 播放',
    'cd.streamUnavailable': 'libcdio 缓冲流不可用；点击播放可重试，或换一种播放方式',
    'cd.engineLabel': '播放方式', 'cd.engineAuto': '自动', 'cd.engineMci': 'MCI', 'cd.engineStream': 'libcdio 缓冲流', 'cd.engineWav': '抓轨 WAV',
    'cd.engineAutoToast': 'CD 播放方式：自动（优先 MCI，失败自动回退）', 'cd.engineMciToast': 'CD 播放方式：只用 MCI',
    'cd.engineStreamToast': 'CD 播放方式：只用 libcdio 缓冲流', 'cd.engineWavToast': 'CD 播放方式：抓轨 WAV（只用本地 WAV，不转光驱）',
    'cd.openWavDir': '打开 WAV 文件夹', 'cd.openWavDirFail': '无法打开 WAV 文件夹',
    'cd.recommended': '推荐',
    'bili.userFallback': 'B 站用户',
    'list.queue': '播放队列', 'list.work': '当前作品',
    'mode.order': '顺序播放', 'mode.shuffle': '随机播放', 'mode.one': '单曲循环',
    'toast.biliSourceOn': '已开启 B 站音源（有损音质，仅个人试听）', 'toast.biliSourceOff': '已关闭 B 站音源',
    'toast.biliModeBili': '仅使用 B 站音源', 'toast.biliModeMix': '本地优先：本地音源与 B 站音源混合使用',
    'toast.biliLoggedInAs': '已登录 B 站：', 'toast.biliLoginOk': 'B 站登录成功', 'toast.biliLoginOpenFail': '打开 B 站登录失败',
    'toast.biliLogoutOk': '已退出 B 站账号', 'toast.biliLogoutFail': '退出 B 站账号失败',
    'toast.biliCacheCleared': '在线缓存已清空', 'toast.biliCacheClearFail': '清空在线缓存失败',
    'toast.playFailLocal': '播放失败，可能是本地没有这首歌的音频',
    'toast.onlineNotice': '在线音源来自 B 站视频音轨（有损），仅个人试听',
    'toast.onlinePlayFail': '在线音源播放失败，请重试或导入本地文件',
    'toast.onlineUnavailable': '在线音源不可用', 'toast.onlineUnavailableDetail': '在线音源不可用：{e}',
    'toast.localNoAudioOpenMv': '本地暂无音频 · 为你打开 MV',
    'toast.localNoAudio': '本地没有这首音频 · 可在「我的曲库」导入，或在设置中开启 B 站音源',
    'toast.localReadFailOnlineFail': '本地文件读取失败，在线音源也不可用',
    'toast.localReadFailDetail': '本地文件读取失败，在线音源也不可用：{e}',
    'toast.localReadFail': '播放失败：音频无法读取（可在设置中开启 B 站音源）',
    'toast.noPlayable': '这里没有可播放的音频', 'toast.noPlayableLocal': '这里没有可播放的本地音频',
    'toast.noAudioFound': '没有找到音频文件', 'toast.importFail': '导入失败，请重试', 'toast.noTrackMatched': '没有识别到曲目',
    'error.map_path_not_allowed': '这个文件不在允许的曲库目录内', 'error.map_file_missing': '文件不存在，可能已被移动或删除', 'error.map_not_audio': '这不是支持的音频格式', 'error.map_failed': '保存匹配失败，请稍后重试',
    'toast.scanning': '曲库扫描中…', 'toast.scanFail': '扫描失败',
    'toast.importing': '正在导入 {n} 个文件…', 'toast.imported': '已入库 {n} 首', 'toast.importedPartial': '{n} 个没识别到',
    'toast.queueAdded': '已加入播放队列',
    'toast.noSourceCandidates': '没有找到可选的在线来源',
    'api.loginUnavailable': '登录服务不可用', 'api.onlineServiceUnavailable': '在线音源服务不可用', 'api.networkError': '网络异常，无法获取在线音源',
  },
  en: {
    'nav.home': 'Home', 'nav.albums': 'Albums', 'nav.singles': 'Singles', 'nav.mvs': 'Music Videos', 'nav.library': 'My Library',
    'search.placeholder': 'Search songs, albums, videos', 'search.label': 'Search',
    'player.none': 'Nothing playing', 'player.pick': 'Choose a song to start',
    'player.single': 'Single', 'unit.trackShort': 'tracks', 'player.mute': 'Mute',
    'player.onlineTitle': 'Online source (lossy) · uploaded by lldazell', 'player.onlineBadge': 'Online',
    'np.study': 'Furigana (enlarged lyrics)',
    'player.shuffle': 'Shuffle', 'player.order': 'Play in order', 'player.one': 'Repeat one', 'player.prev': 'Previous', 'player.play': 'Play / pause', 'player.next': 'Next',
    'player.repeat': 'Repeat', 'player.volume': 'Volume', 'player.queue': 'Queue', 'player.mv': 'MV',
    'queue.title': 'Queue', 'queue.empty': 'The queue is empty', 'queue.hint': 'Drag songs here, or use the queue button on a song row.', 'queue.remove': 'Remove from queue', 'queue.added': 'Added to queue', 'modal.open': 'Open in browser', 'modal.externalPaused': 'Opened in your browser. The in-app MV has been paused.',
    'bili.source': 'Use Bilibili as audio source', 'bili.note': 'For songs not on this PC, play the audio track of a Bilibili video (lossy, personal preview only).',
    'bili.login': 'Sign in to Bilibili', 'bili.account': 'Bilibili account', 'bili.loggingIn': 'Signing in to Bilibili…',
    'bili.loggedIn': 'Signed in', 'bili.loggedOut': 'Not signed in to Bilibili', 'bili.logout': 'Sign out',
    'bili.cache': 'Online cache', 'bili.clear': 'Clear',
    'bili.modeTitle': 'Audio source mode', 'bili.modeMixShort': 'Local first', 'bili.modeBiliShort': 'Bilibili only',
    'bili.modeMix': 'Mix Bilibili and local sources (local first)', 'bili.modeMixDesc': 'Use the local file when available, otherwise the Bilibili audio track',
    'bili.modeBili': 'Use Bilibili source only', 'bili.modeBiliDesc': 'Always use the Bilibili video audio, even when a local file exists',
    'bili.cachePolicy': 'Only the 2 most recent online audio tracks are kept; starting a 3rd track clears the oldest. On exit, the audio cache is cleared (sign-in and lyric timing are kept).',
    'bili.pickTitle': 'Choose an online source', 'bili.pickDesc': 'No official video was found. Choose the Bilibili video to play:', 'bili.cancel': 'Cancel',
    'bili.repickTitle': 'Choose another online source', 'bili.repickDesc': 'Choose the Bilibili video for this song (the progress bar and lyrics adapt to its length):',
    'bili.current': 'Current',
    'about.title': 'About', 'about.author': 'Author', 'about.version': 'Version', 'about.build': 'Build', 'about.buildId': 'Build ID',
    'about.license': 'License', 'about.note': 'Official packages include SHA-256 and a signature; never run a package whose hash or signature does not match.', 'about.diagnostics': 'Export diagnostics', 'update.check': 'Check for updates', 'update.checking': 'Checking…', 'update.latest': 'You’re up to date ({v})', 'update.available': 'New version {v} available', 'update.failed': 'Update check failed. Please try again later.', 'update.needsNewer': 'This version requires a newer release.', 'update.open': 'Open download page', 'update.githubNote': 'Note: update checks require GitHub. If GitHub is unavailable, use the net-disk resources posted in the creator updates.', 'update.auto': 'Check for updates on startup', 'update.autoNote': 'You can still check manually; nothing is downloaded or installed automatically.', 'notice.updateKicker': 'Update available', 'notice.updateTitle': 'Version {v} is available', 'notice.updateBody': 'Open GitHub to read the notes and download it.',
    'about.expand': 'Expand', 'about.collapse': 'Collapse',
    'settings.title': 'Settings', 'settings.language': 'Language', 'settings.close': 'Close', 'nav.works': 'Discography', 'lib.none': 'No local library',
    'nav.live': 'LIVE',
    'settings.note': 'The language switches right away. Song and album titles stay in their original language.',
    'settings.androidNote': 'Android alpha: local library, lyrics and furigana study only (singing readings from UtaTen); Bilibili audio, sign-in and CD are not included yet.',
    'desktopLyrics.title': 'Desktop lyrics', 'desktopLyrics.buttonTitle': 'Desktop lyrics: click once to open, twice to lock, three times to close', 'desktopLyrics.note': 'Show current lyrics and word-by-word Chinese translation above other windows. Hover to drag and open the controls for font size, previous/next track, play/pause, playback order, volume and lock. When locked, clicks pass through and the controls cannot open; press {key} to unlock, or triple-click then single-click the main lyrics button to reopen. You can also turn this switch off and on again.', 'desktopLyrics.noteNoKey': 'Show current lyrics and word-by-word Chinese translation above other windows. Hover to drag and open the controls for font size, previous/next track, play/pause, playback order, volume and lock. When locked, clicks pass through and the controls cannot open; triple-click then single-click the main lyrics button to reopen, or turn this switch off and on again.', 'desktopLyrics.lock': 'Lock desktop lyrics', 'desktopLyrics.lockNote': 'While locked, clicks pass through and the control panel cannot be opened. Unlock with {key}, or triple-click then single-click the main lyrics button.', 'desktopLyrics.lockNoteNoKey': 'While locked, clicks pass through and the control panel cannot be opened. Triple-click then single-click the main lyrics button to unlock.',
    'np.loading': 'Loading lyrics…', 'np.empty': 'No lyrics for this song', 'np.failed': 'Couldn’t load the lyrics',
    'np.open': 'Open lyrics', 'np.pick': 'Pick a song first', 'np.back': 'Back',
    'np.sync': 'Lyric sync', 'np.sync.title': 'Lyric sync (fine-tune for online sources / live recordings)', 'np.sync.auto': 'Auto fit',
    'np.sync.offset': 'Current offset', 'np.sync.earlier': 'Show lyrics 0.5s earlier', 'np.sync.later': 'Show lyrics 0.5s later',
    'np.sync.reset': 'Reset', 'np.sync.resetTitle': 'Restore auto fit',
    'np.sync.hintOnline': 'Auto-fitted to the video length; your fine-tuning is remembered for this video',
    'np.sync.hintLocal': 'Fine-tuning is remembered for this song’s local file',
    'np.sync.toastOffset': 'Lyric offset', 'np.sync.toastResetOnline': 'Lyrics reset to auto fit', 'np.sync.toastResetLocal': 'Lyrics reset to default sync',
    'nav.cd': 'CD', 'cd.title': 'CD / Optical drive', 'cd.refresh': 'Refresh', 'cd.detecting': 'Detecting drives…',
    'cd.noDrive': 'No optical drive found', 'cd.noDisc': 'No readable audio CD in the drive', 'cd.drive': 'Drive',
    'cd.tracks': '{n} tracks', 'cd.total': 'Total {t}', 'cd.track': 'Track {n}',
    'cd.cached': 'Ripped', 'cd.uncached': 'Not ripped', 'cd.ripPlay': 'Rip & play', 'cd.play': 'Play',
    'cd.ripping': 'Ripping…', 'cd.ripAll': 'Rip all', 'cd.ripAllProgress': 'Ripping {done}/{total}…',
    'cd.ripFail': 'Rip failed', 'cd.playFail': 'Couldn’t play the CD audio', 'cd.done': 'Rip complete',
    'cd.needDisc': 'Insert an audio CD into the drive and refresh',
    'cd.audioNote': 'Auto mode prefers MCI direct playback: pause stops the disc immediately and remembers the position, then resumes from there. If MCI is unavailable it tries the libcdio buffered stream, and finally falls back to ripped WAV. You can also choose MCI, the libcdio buffered stream or ripped WAV only; a manual choice never switches to another mode automatically.',
    'cd.albumRecognized': 'Album recognized: {title} (matched by track durations)', 'cd.liveRecognized': 'Possible LIVE: {title} (durations only — needs audio confirmation)',
    'cd.ambiguous': 'Durations are close — possible ambiguity', 'cd.unknownDisc': 'Unrecognized disc — tracks shown by number, lyrics not loaded',
    'cd.mciFallback': 'MCI unavailable — trying the libcdio buffered stream automatically',
    'cd.mciUnavailable': 'MCI is unavailable — press play to retry, or choose another playback mode',
    'cd.mciStopped': 'MCI stopped — press play again to switch to the buffered stream automatically',
    'cd.streamFallback': 'The buffered stream is also unavailable — falling back to the ripped WAV',
    'cd.streamUnavailable': 'The libcdio buffered stream is unavailable — press play to retry, or choose another playback mode',
    'cd.engineLabel': 'Playback', 'cd.engineAuto': 'Auto', 'cd.engineMci': 'MCI', 'cd.engineStream': 'libcdio stream', 'cd.engineWav': 'Ripped WAV',
    'cd.engineAutoToast': 'CD playback: Auto (MCI first, automatic fallback)', 'cd.engineMciToast': 'CD playback: MCI only',
    'cd.engineStreamToast': 'CD playback: libcdio buffered stream only', 'cd.engineWavToast': 'CD playback: ripped WAV only (drive stays idle)',
    'cd.openWavDir': 'Open WAV folder', 'cd.openWavDirFail': 'Couldn’t open the WAV folder',
    'cd.recommended': 'Recommended',
    'bili.userFallback': 'Bilibili user',
    'list.queue': 'Queue', 'list.work': 'Current selection',
    'mode.order': 'Play in order', 'mode.shuffle': 'Shuffle', 'mode.one': 'Repeat one',
    'toast.biliSourceOn': 'Bilibili source enabled (lossy, personal preview only)', 'toast.biliSourceOff': 'Bilibili source disabled',
    'toast.biliModeBili': 'Using the Bilibili source only', 'toast.biliModeMix': 'Local first: mixing local and Bilibili sources',
    'toast.biliLoggedInAs': 'Signed in to Bilibili: ', 'toast.biliLoginOk': 'Signed in to Bilibili', 'toast.biliLoginOpenFail': 'Couldn’t open the Bilibili sign-in window',
    'toast.biliLogoutOk': 'Signed out of Bilibili', 'toast.biliLogoutFail': 'Couldn’t sign out of Bilibili',
    'toast.biliCacheCleared': 'Online cache cleared', 'toast.biliCacheClearFail': 'Couldn’t clear the online cache',
    'toast.playFailLocal': 'Playback failed — the local audio may be missing',
    'toast.onlineNotice': 'Online audio comes from a Bilibili video and is lossy — personal preview only',
    'toast.onlinePlayFail': 'Online playback failed. Try again or import a local file.',
    'toast.onlineUnavailable': 'Online source unavailable', 'toast.onlineUnavailableDetail': 'Online source unavailable: {e}',
    'toast.localNoAudioOpenMv': 'No local audio · opening the MV for you',
    'toast.localNoAudio': 'No local audio for this song · import it in My Library, or enable the Bilibili source in Settings',
    'toast.localReadFailOnlineFail': 'Couldn’t read the local file, and the online source is unavailable too',
    'toast.localReadFailDetail': 'Couldn’t read the local file, and the online source is unavailable too: {e}',
    'toast.localReadFail': 'Playback failed: the audio can’t be read (you can enable the Bilibili source in Settings)',
    'toast.noPlayable': 'Nothing playable here', 'toast.noPlayableLocal': 'No playable local audio here',
    'toast.noAudioFound': 'No audio files found', 'toast.importFail': 'Import failed. Please try again.', 'toast.noTrackMatched': 'No tracks recognized',
    'error.map_path_not_allowed': 'This file is outside the allowed library folders.', 'error.map_file_missing': 'The file no longer exists or was moved.', 'error.map_not_audio': 'This is not a supported audio file.', 'error.map_failed': 'Couldn’t save the match. Please try again.',
    'toast.scanning': 'Scanning the library…', 'toast.scanFail': 'Scan failed',
    'toast.importing': 'Importing {n} files…', 'toast.imported': 'Imported {n} tracks', 'toast.importedPartial': '{n} not recognized',
    'toast.queueAdded': 'Added to the queue',
    'toast.noSourceCandidates': 'No alternative online source was found',
    'api.loginUnavailable': 'Sign-in service unavailable', 'api.onlineServiceUnavailable': 'Online audio service unavailable', 'api.networkError': 'Network error — couldn’t reach the online audio service',
  },
  ja: {
    'nav.home': 'ホーム', 'nav.albums': 'アルバム', 'nav.singles': 'シングル', 'nav.mvs': 'MV', 'nav.library': 'マイライブラリ',
    'search.placeholder': '曲・アルバム・MVを検索', 'search.label': '検索',
    'player.none': '停止中', 'player.pick': '曲を選んでください',
    'player.single': 'シングル', 'unit.trackShort': '曲', 'player.mute': 'ミュート',
    'player.onlineTitle': 'オンライン音源（非可逆）· 提供：lldazell', 'player.onlineBadge': 'オンライン',
    'np.study': 'ふりがな表示（歌詞を拡大）',
    'player.shuffle': 'シャッフル', 'player.order': '順番に再生', 'player.one': '1曲リピート', 'player.prev': '前へ', 'player.play': '再生 / 一時停止', 'player.next': '次へ',
    'player.repeat': 'リピート', 'player.volume': '音量', 'player.queue': 'キュー', 'player.mv': 'MV',
    'queue.title': '再生キュー', 'queue.empty': 'キューは空です', 'queue.hint': '曲をここにドラッグするか、曲の行のキューボタンで追加できます。', 'queue.remove': 'キューから削除', 'queue.added': 'キューに追加しました', 'modal.open': 'ブラウザで開く', 'modal.externalPaused': 'ブラウザで開きました。アプリ内の MV は一時停止しました。',
    'settings.title': '設定', 'settings.language': '言語', 'settings.close': '閉じる', 'nav.works': 'ディスコグラフィー', 'lib.none': 'ローカル未接続',
    'nav.live': 'LIVE',
    'settings.note': '表示言語はすぐに切り替わります。曲名・アルバム名は原文のままです。',
    'settings.androidNote': 'Android 初版：ローカル曲庫・歌詞・唱音学習（唱音データは UtaTen 由来）のみ。B 站のオンライン音源、ログイン、CD は未対応です。',
    'desktopLyrics.title': 'デスクトップ歌詞', 'desktopLyrics.buttonTitle': 'デスクトップ歌詞：1回で表示、2回でロック、3回で非表示', 'desktopLyrics.note': '現在の歌詞をデスクトップ最前面に表示し、中国語の歌詞も一文字ずつハイライトします。マウスを重ねると移動でき、文字サイズ・前の曲/次の曲・再生/一時停止・再生順・音量・ロックの操作パネルが開きます。ロック中はマウスが透過してパネルを開けません。{key} で解除するか、メイン画面の歌詞ボタンを3回クリックして閉じ、1回クリックして開き直してください（このスイッチをオフにしてからオンに戻すこともできます）。', 'desktopLyrics.noteNoKey': '現在の歌詞をデスクトップ最前面に表示し、中国語の歌詞も一文字ずつハイライトします。マウスを重ねると移動でき、文字サイズ・前の曲/次の曲・再生/一時停止・再生順・音量・ロックの操作パネルが開きます。ロック中はマウスが透過してパネルを開けません。メイン画面の歌詞ボタンを3回クリックして閉じ、1回クリックして開き直すか、このスイッチをオフにしてからオンに戻してください。', 'desktopLyrics.lock': 'デスクトップ歌詞をロック', 'desktopLyrics.lockNote': 'ロック中はマウスが透過し、操作パネルも開けません。{key} で解除するか、メイン画面の歌詞ボタンを3回クリックして閉じ、1回クリックして開き直します。', 'desktopLyrics.lockNoteNoKey': 'ロック中はマウスが透過し、操作パネルも開けません。メイン画面の歌詞ボタンを3回クリックして閉じ、1回クリックして開き直します。',
    'about.title': 'このアプリについて', 'about.author': '作者', 'about.version': 'バージョン', 'about.build': 'ビルド', 'about.buildId': 'ビルド ID', 'about.license': 'ライセンス', 'about.note': '公式ビルドには SHA-256 と署名が付きます。ハッシュまたは署名が一致しないパッケージは実行しないでください。', 'about.diagnostics': '診断ファイルを保存', 'update.check': '更新を確認', 'update.checking': '確認中…', 'update.latest': '最新です（{v}）', 'update.available': '新しいバージョン {v} があります', 'update.failed': '更新の確認に失敗しました。後でもう一度お試しください', 'update.needsNewer': 'このバージョンには新しいリリースが必要です', 'update.open': 'ダウンロードページを開く', 'update.githubNote': '注意：更新確認には GitHub が必要です。GitHub にアクセスできない場合は、投稿者の更新情報に記載されたネットディスクのリンクをご利用ください。', 'update.auto': '起動時に更新を確認', 'update.autoNote': 'オフでも設定から手動で確認できます。自動ダウンロードやインストールは行いません。', 'notice.updateKicker': '更新のお知らせ', 'notice.updateTitle': 'バージョン {v} が公開されました', 'notice.updateBody': 'GitHub で更新内容を確認してダウンロードできます。',
    'about.expand': '展開', 'about.collapse': '閉じる',
    'bili.source': 'Bilibili を音源として使う', 'bili.note': 'ローカルに無い曲は Bilibili 動画の音声トラックで再生します（非可逆・個人試聴用）。',
    'bili.login': 'Bilibili にログイン', 'bili.account': 'Bilibili アカウント', 'bili.loggingIn': 'ログイン中…',
    'bili.loggedIn': 'ログイン済み', 'bili.loggedOut': '未ログイン', 'bili.logout': 'ログアウト',
    'bili.cache': 'オンラインキャッシュ', 'bili.clear': '削除',
    'bili.modeTitle': '音源モード', 'bili.modeMixShort': 'ローカル優先', 'bili.modeBiliShort': 'Bのみ',
    'bili.modeMix': 'Bilibili 音源とローカル音源を併用（ローカル優先）', 'bili.modeMixDesc': 'ローカルにファイルがあればローカルを再生し、無ければ Bilibili の音声トラックを使う',
    'bili.modeBili': 'Bilibili 音源のみ使用', 'bili.modeBiliDesc': 'ローカルにファイルがあっても Bilibili 動画の音声トラックを使う',
    'bili.cachePolicy': 'オンライン音声キャッシュは直近 2 曲のみ保持し、3 曲目の再生開始時に最も古い 1 曲を自動削除します。終了時に音声キャッシュを消去します（ログイン状態と歌詞タイミングは保持）。',
    'bili.pickTitle': 'オンライン音源を選択', 'bili.pickDesc': '公式動画が見つかりません。再生する Bilibili 動画を選択してください：', 'bili.cancel': 'キャンセル',
    'bili.repickTitle': 'オンライン音源を選び直す', 'bili.repickDesc': 'この曲に使う Bilibili 動画を選択してください（変更すると進捗バーと歌詞が新しい長さに合わせて更新されます）：',
    'bili.current': '現在',
    'np.loading': '歌詞を読み込み中…', 'np.empty': 'この曲には歌詞がありません', 'np.failed': '歌詞を読み込めませんでした',
    'np.open': '歌詞を開く', 'np.pick': '先に曲を選んでください', 'np.back': '戻る',
    'np.sync': '歌詞同期', 'np.sync.title': '歌詞同期（オンライン音源・ライブ録音用の微調整）', 'np.sync.auto': '自動調整',
    'np.sync.offset': '現在のオフセット', 'np.sync.earlier': '歌詞を 0.5 秒早める', 'np.sync.later': '歌詞を 0.5 秒遅らせる',
    'np.sync.reset': 'リセット', 'np.sync.resetTitle': '自動調整に戻す',
    'np.sync.hintOnline': '動画の長さに合わせて自動調整済み。微調整はこの動画ごとに記憶されます',
    'np.sync.hintLocal': '微調整はこの曲のローカルファイルごとに記憶されます',
    'np.sync.toastOffset': '歌詞オフセット', 'np.sync.toastResetOnline': '歌詞を自動調整に戻しました', 'np.sync.toastResetLocal': '歌詞を標準同期に戻しました',
    'nav.cd': 'CD', 'cd.title': 'CD / 光学ドライブ', 'cd.refresh': '更新', 'cd.detecting': 'ドライブを検出中…',
    'cd.noDrive': '光学ドライブが見つかりません', 'cd.noDisc': 'ドライブに読み取れる音楽 CD がありません', 'cd.drive': 'ドライブ',
    'cd.tracks': '{n} トラック', 'cd.total': '合計 {t}', 'cd.track': 'トラック {n}',
    'cd.cached': '取得済み', 'cd.uncached': '未取得', 'cd.ripPlay': '取得して再生', 'cd.play': '再生',
    'cd.ripping': '取得中…', 'cd.ripAll': 'すべて取得', 'cd.ripAllProgress': '{done}/{total} を取得中…',
    'cd.ripFail': '取得に失敗しました', 'cd.playFail': 'CD 音声を再生できません', 'cd.done': '取得完了',
    'cd.needDisc': '音楽 CD をドライブに入れて更新してください',
    'cd.audioNote': '自動モードは MCI 直接再生を優先します。一時停止時にすぐ停止して位置を記録し、再開時はその位置から続けます。MCI が使えない場合は libcdio のバッファ再生を試し、最後に取得済み WAV へ切り替えます。MCI のみ・libcdio バッファ再生のみ・取得済み WAV のみを手動で選ぶこともできます。手動選択で失敗しても、他の方式へ自動では切り替えません。',
    'cd.albumRecognized': 'アルバムを認識：{title}（トラック長で照合）', 'cd.liveRecognized': 'LIVE の可能性：{title}（長さのみ・音声での確認が必要）',
    'cd.ambiguous': '長さが近く、曖昧な可能性があります', 'cd.unknownDisc': '未認識のディスク — トラック番号で表示し、歌詞は読み込みません',
    'cd.mciFallback': 'MCI が使えないため、libcdio のバッファ再生に自動で切り替えます',
    'cd.mciUnavailable': 'MCI が使えません。再生を押して再試行するか、別の再生方式を選んでください',
    'cd.mciStopped': 'MCI が停止しました。もう一度再生するとバッファ再生に自動で切り替えます',
    'cd.streamFallback': 'バッファ再生も使えないため、取得した WAV に切り替えます',
    'cd.streamUnavailable': 'libcdio のバッファ再生が使えません。再生を押して再試行するか、別の再生方式を選んでください',
    'cd.engineLabel': '再生方式', 'cd.engineAuto': '自動', 'cd.engineMci': 'MCI', 'cd.engineStream': 'libcdio バッファ', 'cd.engineWav': '取得済み WAV',
    'cd.engineAutoToast': 'CD 再生方式：自動（MCI 優先・失敗時は自動で切り替え）', 'cd.engineMciToast': 'CD 再生方式：MCI のみ',
    'cd.engineStreamToast': 'CD 再生方式：libcdio バッファ再生のみ', 'cd.engineWavToast': 'CD 再生方式：取得済み WAV（ドライブは回しません）',
    'cd.openWavDir': 'WAV フォルダーを開く', 'cd.openWavDirFail': 'WAV フォルダーを開けません',
    'cd.recommended': 'おすすめ',
    'bili.userFallback': 'Bilibili ユーザー',
    'list.queue': '再生キュー', 'list.work': '現在の作品',
    'mode.order': '順番に再生', 'mode.shuffle': 'シャッフル', 'mode.one': '1曲リピート',
    'toast.biliSourceOn': 'Bilibili 音源を有効にしました（非可逆・個人試聴用）', 'toast.biliSourceOff': 'Bilibili 音源を無効にしました',
    'toast.biliModeBili': 'Bilibili 音源のみ使用します', 'toast.biliModeMix': 'ローカル優先：ローカル音源と Bilibili 音源を併用します',
    'toast.biliLoggedInAs': 'Bilibili にログイン済み：', 'toast.biliLoginOk': 'Bilibili へのログインに成功しました', 'toast.biliLoginOpenFail': 'Bilibili のログイン画面を開けませんでした',
    'toast.biliLogoutOk': 'Bilibili からログアウトしました', 'toast.biliLogoutFail': 'Bilibili からログアウトできませんでした',
    'toast.biliCacheCleared': 'オンラインキャッシュを削除しました', 'toast.biliCacheClearFail': 'オンラインキャッシュを削除できませんでした',
    'toast.playFailLocal': '再生に失敗しました。ローカル音源が無い可能性があります',
    'toast.onlineNotice': 'オンライン音源は Bilibili 動画の音声トラックです（非可逆・個人試聴用）',
    'toast.onlinePlayFail': 'オンライン音源の再生に失敗しました。再試行するか、ローカルファイルを取り込んでください',
    'toast.onlineUnavailable': 'オンライン音源を利用できません', 'toast.onlineUnavailableDetail': 'オンライン音源を利用できません：{e}',
    'toast.localNoAudioOpenMv': 'ローカル音源なし · MV を開きます',
    'toast.localNoAudio': 'この曲のローカル音源がありません · 「マイライブラリ」で取り込むか、設定で Bilibili 音源を有効にしてください',
    'toast.localReadFailOnlineFail': 'ローカルファイルを読み込めず、オンライン音源も利用できません',
    'toast.localReadFailDetail': 'ローカルファイルを読み込めず、オンライン音源も利用できません：{e}',
    'toast.localReadFail': '再生に失敗しました：音声を読み込めません（設定で Bilibili 音源を有効にできます）',
    'toast.noPlayable': '再生できる音源がありません', 'toast.noPlayableLocal': '再生できるローカル音源がありません',
    'toast.noAudioFound': '音声ファイルが見つかりません', 'toast.importFail': '取り込みに失敗しました。もう一度お試しください', 'toast.noTrackMatched': '曲を認識できませんでした',
    'error.map_path_not_allowed': 'このファイルは許可されたライブラリフォルダー外にあります', 'error.map_file_missing': 'ファイルが見つかりません（移動または削除された可能性）', 'error.map_not_audio': '対応していない音声形式です', 'error.map_failed': '一致情報を保存できませんでした。もう一度お試しください',
    'toast.scanning': 'ライブラリをスキャン中…', 'toast.scanFail': 'スキャンに失敗しました',
    'toast.importing': '{n} 個のファイルを取り込み中…', 'toast.imported': '{n} 曲を取り込みました', 'toast.importedPartial': '{n} 個を認識できませんでした',
    'toast.queueAdded': 'キューに追加しました',
    'toast.noSourceCandidates': '選択できるオンライン音源が見つかりませんでした',
    'api.loginUnavailable': 'ログインサービスを利用できません', 'api.onlineServiceUnavailable': 'オンライン音源サービスを利用できません', 'api.networkError': 'ネットワークエラー：オンライン音源を取得できません',
  },
};

const PHRASES: Record<Exclude<Lang, 'zh'>, Record<string, string>> = {
  en: {
    首页: 'Home', 专辑: 'Albums', 单曲: 'Singles', 'MV 映像': 'Music Videos', 我的曲库: 'My Library',
    查看全部: 'View all', 播放全部: 'Play all', '专辑 MV': 'Album MVs', 返回专辑: 'Back to albums',
    全部专辑: 'All albums', 播放: 'Play', '观看 MV': 'Watch MV', 本地: 'Local', 拖入: 'Imported',
    匹配情况: 'Library status', 选择音频文件: 'Select audio files', 扫描整个文件夹: 'Scan a folder',
    重新扫描: 'Rescan', 尚未选择目录: 'No folder selected', 连接你已有的音乐文件: 'Add your local music',
    播放队列: 'Queue', 队列是空的: 'The queue is empty', 在浏览器打开: 'Open in browser', 关闭: 'Close',
    设置: 'Settings', 语言: 'Language', 曲名: 'Title', 收录专辑: 'Album', 发行: 'Released', 歌曲: 'Songs',
    已匹配: 'Matched', 曲目总数: 'Total tracks', 完成度: 'Coverage', 可多选: 'multi-select',
    没有未匹配的文件: 'No unmatched files',
    '没有未匹配的文件。': 'No unmatched files.',
    '选择文件夹后显示未匹配的文件。': 'Unmatched files appear after scanning.',
    随机播放全部: 'Shuffle all',
    '把夏天写进夜色里，': 'Write summer into the night,',
    '再唱一首不结束的歌。': 'and sing a song that never ends.',
    没有找到这张专辑: 'Album not found', 'MV 数据准备中': 'Loading music videos',
    本地暂无音频: 'No local audio', 暂无歌词: 'No lyrics yet', 作品目录: 'Discography',
    模式: 'Mode', 顺序: 'In order',
    '搜索歌曲、专辑、MV': 'Search songs, albums, videos',
    未在播放: 'Nothing playing', 选一首开始: 'Choose a song to start',
    上一首: 'Previous', 下一首: 'Next', '播放 / 暂停': 'Play / pause', 音量: 'Volume',
    加入播放队列: 'Add to queue',
    未连接本地曲库: 'No local library',
    '没有拿到文件路径，试试用「选择音频文件」': 'No file path received — try “Select audio files”.',
    '松开，导入音乐': 'Drop to import music',
    '支持文件或文件夹 · 复制进曲库，重新打开也在': 'Files or folders · copied into the library and kept for next launch',
    '把歌曲拖进来，或者直接用专辑顺序播放': 'Drag songs here, or simply play in album order',
    '当前顺序来自：': 'Current order from: ',
    '已导入，但没有匹配到曲目': 'Imported, but no tracks were matched',
    尚未选择曲库文件夹: 'No library folder selected yet',
    '已匹配：': 'Matched: ',
    'MP3 / FLAC / M4A / WAV / OGG / OPUS · 可多选': 'MP3 / FLAC / M4A / WAV / OGG / OPUS · multiple files allowed',
    或: 'or',
    '，适合整张专辑或整个曲库。': ' — ideal for whole albums or an entire library.',
    '。序号与歌手前缀会自动去除。': '. Track numbers and artist prefixes are removed automatically.',
    '文件名包含曲名即可，例如': 'Filenames just need the song title, e.g.',
    手动匹配: 'Match manually',
    '手动匹配 · ': 'Match manually · ',
    搜索曲目: 'Search tracks',
    没有匹配的曲目: 'No matching tracks',
    朗读: 'Reading',
    纯音乐: 'Instrumental',
    开场: 'Opening',
    谢幕: 'Encore',
    'LIVE 现场': 'LIVE Concerts',
    'Concerts · 点歌直接空降到那一首': 'Concerts · jump straight to any song',
    'LIVE 数据加载中…': 'Loading LIVE data…',
    '全场从头播': 'Play the full show',
    视频: 'Video',
    '还没有 LIVE 数据': 'No LIVE data yet',
    返回: 'Back',
    在线: 'Online',
    试试日文原名或更短的关键词: 'Try the Japanese title or a shorter keyword',
    '张数字单曲 · 其中': 'digital singles · of which',
    首不在专辑里: 'not on an album',
    匹配曲目: 'Matching tracks',
  },
  ja: {
    首页: 'ホーム', 专辑: 'アルバム', 单曲: 'シングル', 'MV 映像': 'MV', 我的曲库: 'マイライブラリ',
    查看全部: 'すべて見る', 播放全部: 'すべて再生', '专辑 MV': 'アルバムMV', 返回专辑: 'アルバムに戻る',
    全部专辑: 'すべてのアルバム', 播放: '再生', '观看 MV': 'MVを見る', 本地: 'ローカル', 拖入: '取り込み',
    匹配情况: '照合状況', 选择音频文件: '音声ファイルを選択', 扫描整个文件夹: 'フォルダをスキャン',
    重新扫描: '再スキャン', 尚未选择目录: 'フォルダ未選択', 连接你已有的音乐文件: 'ローカル音楽を読み込む',
    播放队列: 'キュー', 队列是空的: 'キューは空です', 在浏览器打开: 'ブラウザで開く', 关闭: '閉じる',
    设置: '設定', 语言: '言語', 曲名: '曲名', 收录专辑: '収録アルバム', 発行: '配信日', 歌曲: '曲',
    已匹配: '一致', 曲目总数: '総曲数', 完成度: 'カバー率', 可多选: '複数選択可',
    '没有未匹配的文件。': '一致しないファイルはありません。',
    '选择文件夹后显示未匹配的文件。': 'スキャン後に一致しなかったファイルが表示されます。',
    随机播放全部: 'シャッフル再生',
    '把夏天写进夜色里，': '夏を夜の色に綴って、',
    '再唱一首不结束的歌。': '終わらない歌を歌おう。',
    没有找到这张专辑: 'アルバムが見つかりません', 'MV 数据准备中': 'MVを準備中',
    本地暂无音频: 'ローカル音源なし', 暂无歌词: '歌詞がありません', 作品目录: 'ディスコグラフィー',
    模式: 'モード', 顺序: '順番',
    '搜索歌曲、专辑、MV': '曲・アルバム・MVを検索',
    未在播放: '停止中', 选一首开始: '曲を選んでください',
    上一首: '前へ', 下一首: '次へ', '播放 / 暂停': '再生 / 一時停止', 音量: '音量',
    加入播放队列: 'キューに追加',
    未连接本地曲库: 'ローカル未接続',
    '没有拿到文件路径，试试用「选择音频文件」': 'ファイルパスを取得できませんでした。「音声ファイルを選択」をお試しください。',
    '松开，导入音乐': 'ドロップして音楽を取り込む',
    '支持文件或文件夹 · 复制进曲库，重新打开也在': 'ファイル・フォルダ対応 · ライブラリにコピーされ、次回起動時も残ります',
    '把歌曲拖进来，或者直接用专辑顺序播放': '曲をここにドラッグするか、アルバム順にそのまま再生',
    '当前顺序来自：': '再生順の元：',
    '已导入，但没有匹配到曲目': '取り込み済みですが、一致する曲がありません',
    尚未选择曲库文件夹: 'ライブラリフォルダ未選択',
    '已匹配：': '一致：',
    'MP3 / FLAC / M4A / WAV / OGG / OPUS · 可多选': 'MP3 / FLAC / M4A / WAV / OGG / OPUS · 複数選択可',
    或: 'または',
    '，适合整张专辑或整个曲库。': '。アルバム単位やライブラリ全体に最適です。',
    '。序号与歌手前缀会自动去除。': '。曲番号とアーティスト名の接頭辞は自動で取り除かれます。',
    '文件名包含曲名即可，例如': 'ファイル名に曲名が含まれていれば OK。例：',
    手动匹配: '手動で照合',
    '手动匹配 · ': '手動で照合 · ',
    搜索曲目: '曲を検索',
    没有匹配的曲目: '一致する曲がありません',
    朗读: '朗読',
    纯音乐: 'インスト',
    开场: 'オープニング',
    谢幕: 'アンコール',
    'LIVE 现场': 'LIVE 公演',
    'Concerts · 点歌直接空降到那一首': '公演 · 曲を選ぶとその曲に直接ジャンプ',
    'LIVE 数据加载中…': 'LIVE データを読み込み中…',
    '全场从头播': '公演を最初から再生',
    视频: '動画',
    '还没有 LIVE 数据': 'LIVE データはまだありません',
    返回: '戻る',
    在线: 'オンライン',
    试试日文原名或更短的关键词: '日本語の正式タイトルや短いキーワードをお試しください',
    '张数字单曲 · 其中': '枚のデジタルシングル · うち',
    首不在专辑里: '曲はアルバム未収録',
    匹配曲目: '曲を照合中',
  },
};

const ALBUM_DESC: Record<Exclude<Lang, 'zh'>, Record<string, string>> = {
  en: {
    natsukusa: 'Summer grass, youth and farewell — the debut mini album where Yorushika’s storytelling began.',
    makeinu: 'A coming-of-age suite for the underdog. “Just a Sunny Day for You” broke through.',
    dakara: 'Letters from a young man to Elma — the first half of “That’s Why I Gave Up on Music”.',
    elma: 'Elma’s answer from the other side. Sea colors, diaries and silence complete the story.',
    tousaku: 'A statement on creation, borrowing and originality. Brass and poetry in the night.',
    sousaku: 'The sequel to “Plagiarism”, featuring “Spring Thief” and “False Moon”.',
    gentou: 'A “listenable art book” with painter Takashi Kato: 25 pieces in two chapters.',
    nininshou: '22 songs addressed to “you”. Past singles rewoven into a new long-form work.',
  },
  ja: {
    natsukusa: '夏、少年、そして別れ。ヨルシカの物語性を確立したデビューミニアルバム。',
    makeinu: '負け犬のための青春組曲。『ただ君に晴れ』がブレイクのきっかけに。',
    dakara: '一人の青年がエルマに宛てた手紙。『音楽を辞めた』物語の前半。',
    elma: 'エルマ側からの返答。海の色、日記、静けさが物語を完成させる。',
    tousaku: '創作、借用、独自性についての宣言。夜の金管と詩。',
    sousaku: '『盗作』の物語を引き継ぐ創作アルバム。『春泥棒』『嘘月』などを収録。',
    gentou: '画家・加藤隆との「聴ける画集」。25曲を二章で構成。',
    nininshou: '「あなた」に向けた22曲。過去のシングルを編み直した新たな長編。',
  },
};

/** 长段落单独一张表：整段替换，避免逐词硬翻 */
const PHRASES_LONG: Record<Exclude<Lang, 'zh'>, Record<string, string>> = {
  en: {
    '由 n-buna 与 suis 组成的双人乐队。以文学性的歌词与夏日、夜晚的意象，构筑只属于「夜鹿」的世界。':
      'A duo of n-buna and suis — literary lyrics, summer light and night air, building a world that could only be Yorushika.',
    '本播放器不内置任何音频。选择音频文件，或扫描一个文件夹，程序会按文件名自动匹配曲目，之后即可离线播放。':
      'No music is bundled. Pick some audio files or point the app at a folder — tracks are matched by filename and play offline from then on.',
    '拖入会复制进播放器曲库并永久保存；整张专辑更推荐「扫描整个文件夹」，不占额外空间。副本位置：%LOCALAPPDATA%\\YorushikaPlayer\\library':
      'Dropped files are copied into the player’s own library and kept. For whole albums, “Scan a folder” is the better choice — it links to your files instead of copying them. Copies live in %LOCALAPPDATA%\\YorushikaPlayer\\library',
    '曲库只在本机读取，不上传、不复制文件。': 'Everything stays on this computer. Nothing is uploaded.',
    'MV 均来自 B 站官方账号或官方投稿的转载，内嵌播放；部分曲目官方未发布 MV，故未收录。':
      'Every video here is an official Bilibili upload, or a repost of one, and plays right inside the player. Songs without an official MV simply aren’t listed.',
    '点击卡片可在播放器内观看，或跳转 B 站原页面。': 'Click a card to watch it here, or open the original page on Bilibili.',
    '高清画质需要登录 B 站账号（点右上「在浏览器打开」登录后再看更清晰）；到这里播放同样计入该 UP 的播放量，喜欢的话去 B 站点个关注。':
      'HD quality needs a Bilibili account (use “Open in browser” at the top right to sign in, then watch in higher quality). Playing here still counts as a view for this uploader — if you enjoy it, follow them on Bilibili.',
  },
  ja: {
    '由 n-buna 与 suis 组成的双人乐队。以文学性的歌词与夏日、夜晚的意象，构筑只属于「夜鹿」的世界。':
      'n-bunaとsuisの二人組。文学的な歌詞と、夏の光と夜の気配で、ヨルシカにしかない世界を描いていく。',
    '本播放器不内置任何音频。选择音频文件，或扫描一个文件夹，程序会按文件名自动匹配曲目，之后即可离线播放。':
      '音源は入っていません。音声ファイルを選ぶかフォルダを指定すると、ファイル名から曲を照合して、そのままオフラインで再生できます。',
    '拖入会复制进播放器曲库并永久保存；整张专辑更推荐「扫描整个文件夹」，不占额外空间。副本位置：%LOCALAPPDATA%\\YorushikaPlayer\\library':
      'ドロップしたファイルはプレイヤーのライブラリにコピーされ、残ります。アルバム単位なら「フォルダをスキャン」がおすすめで、コピーは作られません。コピー先：%LOCALAPPDATA%\\YorushikaPlayer\\library',
    '曲库只在本机读取，不上传、不复制文件。': '読み込みはこの端末の中だけ。アップロードはしません。',
    'MV 均来自 B 站官方账号或官方投稿的转载，内嵌播放；部分曲目官方未发布 MV，故未收录。':
      'MVはすべてB站の公式アカウント、または公式投稿の転載で、プレイヤー内で再生されます。公式MVがない曲は載せていません。',
    '点击卡片可在播放器内观看，或跳转 B 站原页面。': 'カードをクリックするとここで再生、またはB站の元ページを開きます。',
    '高清画质需要登录 B 站账号（点右上「在浏览器打开」登录后再看更清晰）；到这里播放同样计入该 UP 的播放量，喜欢的话去 B 站点个关注。':
      '高画質の視聴には Bilibili アカウントが必要です（右上の「ブラウザで開く」からログインするとより高画質で視聴できます）。ここでの再生もこの投稿者の再生数にカウントされます。気に入ったら Bilibili でフォローしてください。',
  },
};

export function t(key: string): string {
  return STATIC[lang.value]?.[key] ?? STATIC.zh[key] ?? key;
}

const PATTERNS: Array<[RegExp, (m: RegExpMatchArray, l: Exclude<Lang, 'zh'>) => string]> = [
  [/^(\d+) 张作品 · (\d+) 首曲目$/, (m, l) => (l === 'en' ? `${m[1]} releases · ${m[2]} tracks` : `${m[1]}作品 · ${m[2]}曲`)],
  [/^(\d+) 首$/, (m, l) => (l === 'en' ? `${m[1]} tracks` : `${m[1]}曲`)],
  [/^Music Videos · (\d+) 支$/, (m, l) => (l === 'en' ? `Music Videos · ${m[1]}` : `MV · ${m[1]}本`)],
  [/^(\d+) 个结果$/, (m, l) => (l === 'en' ? `${m[1]} results` : `${m[1]}件`)],
  [/^本地曲库 · 已匹配 (\d+) 首$/, (m, l) => (l === 'en' ? `Local library · ${m[1]} tracks matched` : `ローカル · ${m[1]}曲一致`)],
  [/^已导入 (\d+) 首到播放器曲库$/, (m, l) => (l === 'en' ? `${m[1]} tracks imported` : `${m[1]}曲を取り込み済み`)],
  [/^没有找到「(.+)」$/, (m, l) => (l === 'en' ? `No results for “${m[1]}”` : `「${m[1]}」が見つかりません`)],
  [/^播放《(.+)》$/, (m, l) => (l === 'en' ? `Play “${m[1]}”` : `「${m[1]}」を再生`)],
  [/^(\d+) 张作品 · (\d+) 首曲目$/, (m, l) => (l === 'en' ? `${m[1]} releases · ${m[2]} tracks` : `${m[1]}作品 · ${m[2]}曲`)],
  [/^专辑 \/ (.+)$/, (m, l) => (l === 'en' ? `Albums / ${m[1]}` : `アルバム / ${m[1]}`)],
  [/^搜索 \/ (.+)$/, (m, l) => (l === 'en' ? `Search / ${m[1]}` : `検索 / ${m[1]}`)],
  [/^已匹配：(.+)$/, (m, l) => (l === 'en' ? `Matched: ${m[1]}` : `一致：${m[1]}`)],
  [/^已导入，当前已匹配 (\d+) 首$/, (m, l) => (l === 'en' ? `Imported · ${m[1]} tracks matched so far` : `取り込み済み · ${m[1]}曲が一致`)],
  [/^正在扫描曲库：(\d+)\/(\d+) (.+)$/, (m, l) => (l === 'en' ? `Scanning library: ${m[1]}/${m[2]} ${m[3]}` : `ライブラリをスキャン中：${m[1]}/${m[2]} ${m[3]}`)],
  [/^已拖入 \/ 已选择但没识别到（(\d+)）$/, (m, l) => (l === 'en' ? `Dropped / selected but not recognized (${m[1]})` : `ドロップ／選択したが認識できなかった曲（${m[1]}）`)],
  [/^(.+) · 点歌直接空降到那一首$/, (m, l) => (l === 'en' ? `${m[1]} · jump straight to any song` : `${m[1]} · 曲を選ぶと直接ジャンプ`)],
  [/^(.+) · (\d+) 段$/, (m, l) => (l === 'en' ? `${m[1]} · ${m[2]} parts` : `${m[1]} · ${m[2]}トラック`)],
  [/^(\d+) 段$/, (m, l) => (l === 'en' ? `${m[1]} parts` : `${m[1]}トラック`)],
  [/^(\d+) 首不在专辑里$/, (m, l) => (l === 'en' ? `${m[1]} not on any album` : `${m[1]}曲はアルバム未収録`)],
];

export function tr(text: string): string {
  const l = lang.value;
  if (l === 'zh') return text;
  const s = text.trim();
  if (!s) return text;
  const long = PHRASES_LONG[l]?.[s];
  if (long) return text.replace(s, long);
  const dict = PHRASES[l];
  if (dict[s]) return text.replace(s, dict[s]);
  for (const [re, fn] of PATTERNS) {
    const m = s.match(re);
    if (m) return text.replace(s, fn(m, l));
  }
  return text;
}

export function albumDesc(a: { id: string; desc: string }): string {
  const l = lang.value;
  return (l !== 'zh' && ALBUM_DESC[l]?.[a.id]) || a.desc;
}

let translating = false;
let scheduled = 0;
/** 是否还有被原地翻译过的 DOM 需要切回中文时还原 */
let hasTranslatedDom = false;

/**
 * 记住每个文本节点/属性翻译前的原文。
 * DOM 原地翻译会把中文换成英文/日文，切语言时不能拿「已经是日文的文本」去查英文词典，
 * 必须拿最初的中文原文重新翻译，否则 日→英 / 英→日 会切不动。
 */
const textMemo = new WeakMap<Node, { src: string; out: string }>();
const attrMemo = new WeakMap<Element, Record<string, { src: string; out: string }>>();

export function translateTree(root: ParentNode = document.body): void {
  if (translating || !root) return;
  const toChinese = lang.value === 'zh';
  if (toChinese && !hasTranslatedDom) return;
  translating = true;
  try {
    const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        if (/^(SCRIPT|STYLE|OPTION)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
        if (p.closest('[data-no-i18n]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const nodes: Node[] = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const raw = node.nodeValue || '';
      const memo = textMemo.get(node);
      // 当前值等于上次翻译输出 → 说明这次变化来自切换语言，取最初原文重新翻译；
      // 否则是 Vue 渲染出的新文本，直接当作新原文。
      const src = memo && raw === memo.out ? memo.src : raw;
      const next = toChinese ? src : tr(src);
      if (next !== raw) node.nodeValue = next;
      textMemo.set(node, { src, out: next });
    }
    root.querySelectorAll('[title],[placeholder],[aria-label]').forEach((el) => {
      if (el.closest('[data-no-i18n]')) return;
      const memos = attrMemo.get(el) ?? {};
      for (const attr of ['title', 'placeholder', 'aria-label']) {
        const raw = el.getAttribute(attr);
        if (!raw) continue;
        const memo = memos[attr];
        const src = memo && raw === memo.out ? memo.src : raw;
        const next = toChinese ? src : tr(src);
        if (next !== raw) el.setAttribute(attr, next);
        memos[attr] = { src, out: next };
      }
      attrMemo.set(el, memos);
    });
    hasTranslatedDom = !toChinese;
  } finally {
    translating = false;
  }
}

/** 启动时应用服务端持久化的语言，不写回、不重载。 */
export function applyLangPreference(next: Lang): void {
  if (!['zh', 'en', 'ja'].includes(next)) return;
  lang.value = next;
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : next;
  scheduleTranslate();
}

/** 语言切换后原地翻译/还原整页；不刷新页面，播放中的音乐不会被中断。 */
export async function setLang(next: Lang): Promise<void> {
  if (!['zh', 'en', 'ja'].includes(next)) return;
  lang.value = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* 忽略 */
  }
  document.documentElement.lang = next === 'zh' ? 'zh-CN' : next;
  await savePrefs({ lang: next });
  scheduleTranslate();
}

export function scheduleTranslate(): void {
  // 中文且已经没有已翻译 DOM 时，不需要在每次 Vue 重渲染后扫一遍整棵树。
  if (lang.value === 'zh' && !hasTranslatedDom) return;
  window.clearTimeout(scheduled);
  scheduled = window.setTimeout(() => translateTree(document.body), 40);
}

/** 启动时挂一个观察器：Vue 每次重渲染后补一遍翻译 */
export function installAutoTranslate(): void {
  document.documentElement.lang = lang.value === 'zh' ? 'zh-CN' : lang.value;
  const obs = new MutationObserver(() => scheduleTranslate());
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  scheduleTranslate();
}
