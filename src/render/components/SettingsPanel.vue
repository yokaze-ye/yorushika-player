<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Lang } from '../lib/i18n';
import { lang, setLang, t } from '../lib/i18n';
import { api } from '../lib/api';
import { checkForUpdates, openUpdatePage, setAutoUpdateCheck, updates } from '../lib/updates';
import {
  desktopLyrics,
  refreshDesktopLyricsState,
  setDesktopLyricsLocked,
  setDesktopLyricsVisible,
} from '../lib/desktop-lyrics';
import {
  about,
  appVersion,
  bili,
  clearBiliCache,
  loadBiliStatus,
  loginBili,
  logoutBili,
  setBiliMode,
  setBiliSource,
} from '../lib/store';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ (e: 'close'): void }>();
function toggleDesktopLyrics(): void {
  void setDesktopLyricsVisible(!desktopLyrics.visible);
}
function toggleDesktopLyricsLock(): void {
  void setDesktopLyricsLocked(!desktopLyrics.locked);
}

const langs: Array<{ id: Lang; label: string }> = [
  { id: 'zh', label: '简体中文' },
  { id: 'en', label: 'English' },
  { id: 'ja', label: '日本語' },
];

const aboutOpen = ref(false);
const modeOpen = ref(false);
function pickBiliMode(mode: 'mix' | 'bili'): void {
  setBiliMode(mode);
  modeOpen.value = false;
}
const versionText = computed(() => `YORUSHIKA PLAYER · ${appVersion.value || 'v1.0.0'}`);
const buildText = computed(() => {
  const a = about.value;
  if (!a) return '—';
  return [a.buildDate, a.buildTime].filter(Boolean).join(' ') || '—';
});
const cacheText = computed(() => {
  const b = bili.cache.bytes;
  if (!b) return '0 MB';
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
});

// 只有用户打开设置且确实启用了在线音源时才查 B 站账号，不在启动时无条件联网。
watch(
  () => props.open,
  (open) => {
    if (open && bili.enabled) void loadBiliStatus();
    if (open) void refreshDesktopLyricsState();
  },
  { immediate: true },
);

async function exportDiagnostics(): Promise<void> {
  const data = await api.diagnostics();
  if (!data) return;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `yorushika-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function checkUpdateNow(): Promise<void> {
  await checkForUpdates();
}
const updateText = computed(() => {
  const r = updates.result;
  if (!r) return '';
  if (!r.ok) return t('update.failed');
  if (r.available) return (t('update.available') as string).replace('{v}', r.latestVersion || '');
  if (r.error === 'needs-newer-app') return t('update.needsNewer');
  return (t('update.latest') as string).replace('{v}', r.currentVersion || '');
});
const updateState = computed(() => {
  const r = updates.result;
  if (!r) return '';
  if (!r.ok) return 'error';
  return r.available ? 'available' : 'latest';
});
</script>

<template>
  <div class="settings" :class="{ open }" @click.self="emit('close')">
    <div class="settings-box">
      <div class="settings-head">
        <b>{{ t('settings.title') }}</b>
        <button class="ctl" :title="t('settings.close')" @click="emit('close')">
          <svg><use href="#i-x" /></svg>
        </button>
      </div>
      <div class="settings-row">
        <div class="settings-label">{{ t('settings.language') }}</div>
        <div class="seg">
          <button
            v-for="l in langs"
            :key="l.id"
            :class="{ active: lang === l.id }"
            @click="setLang(l.id)"
          >
            {{ l.label }}
          </button>
        </div>
      </div>
      <div class="settings-note">{{ t('settings.note') }}</div>

      <div class="settings-label about-label">{{ t('about.title') }}</div>

      <!-- B 站音源开关 + 账号入口 -->
      <div class="bili-row">
        <div class="bili-text">
          <b>{{ t('bili.source') }}</b>
          <span>{{ t('bili.note') }}</span>
        </div>
        <div class="bili-mode">
          <button
            class="bili-mode-btn"
            type="button"
            :title="t('bili.modeTitle')"
            :aria-label="t('bili.modeTitle')"
            :aria-expanded="modeOpen"
            :disabled="!bili.enabled"
            @click.stop="modeOpen = !modeOpen"
          >
            <span>{{ bili.mode === 'bili' ? t('bili.modeBiliShort') : t('bili.modeMixShort') }}</span>
            <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
          </button>
          <div v-if="modeOpen" class="bili-mode-menu" role="menu" @click.stop>
            <button
              class="bili-mode-opt"
              :class="{ on: bili.mode === 'mix' }"
              type="button"
              role="menuitemradio"
              :aria-checked="bili.mode === 'mix'"
              @click="pickBiliMode('mix')"
            >
              <span class="bili-mode-opt-text">
                <b>{{ t('bili.modeMix') }}</b>
                <i>{{ t('bili.modeMixDesc') }}</i>
              </span>
            </button>
            <button
              class="bili-mode-opt"
              :class="{ on: bili.mode === 'bili' }"
              type="button"
              role="menuitemradio"
              :aria-checked="bili.mode === 'bili'"
              @click="pickBiliMode('bili')"
            >
              <span class="bili-mode-opt-text">
                <b>{{ t('bili.modeBili') }}</b>
                <i>{{ t('bili.modeBiliDesc') }}</i>
              </span>
            </button>
          </div>
        </div>
        <button
          class="switch"
          role="switch"
          :aria-checked="bili.enabled"
          :aria-label="t('bili.source')"
          :class="{ on: bili.enabled }"
          @click="setBiliSource(!bili.enabled)"
        >
          <i />
        </button>
        <button
          class="bili-arrow"
          :title="bili.account.loggedIn ? t('bili.account') : t('bili.login')"
          :aria-label="bili.account.loggedIn ? t('bili.account') : t('bili.login')"
          :disabled="bili.loading"
          @click="loginBili()"
        >
          <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
      <div class="bili-account">
        <span v-if="bili.loading">{{ t('bili.loggingIn') }}</span>
        <template v-else-if="bili.account.loggedIn">
          <span>{{ t('bili.loggedIn') }} · {{ bili.account.uname || t('bili.userFallback') }}</span>
          <button class="link" @click="logoutBili()">{{ t('bili.logout') }}</button>
        </template>
        <span v-else>{{ t('bili.loggedOut') }}</span>
        <span v-if="bili.cache.count > 0" class="bili-cache">
          {{ t('bili.cache') }} {{ cacheText }} ·
          <button class="link" @click="clearBiliCache()">{{ t('bili.clear') }}</button>
        </span>
      </div>
      <div class="bili-policy">{{ t('bili.cachePolicy') }}</div>

      <!-- 作者：默认只显示这一行，点展开才看下面的版本信息 -->
      <div class="about-author">
        <span class="about-k">{{ t('about.author') }}</span>
        <span class="about-v">{{ about?.author || '时雨丸子' }}</span>
        <button class="about-toggle" :aria-expanded="aboutOpen" @click="aboutOpen = !aboutOpen">
          <span>{{ aboutOpen ? t('about.collapse') : t('about.expand') }}</span>
          <svg :class="{ open: aboutOpen }" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>
      <div v-if="aboutOpen" class="about-details">
        <div class="about-grid">
          <span class="about-k">{{ t('about.version') }}</span>
          <span class="about-v">{{ about?.display || appVersion || '—' }}</span>
          <span class="about-k">{{ t('about.build') }}</span>
          <span class="about-v">{{ buildText }}</span>
          <span class="about-k">{{ t('about.buildId') }}</span>
          <span class="about-v mono">{{ about?.buildId || '—' }}</span>
          <span class="about-k">{{ t('about.license') }}</span>
          <span class="about-v">{{ about?.license || 'MIT' }}</span>
        </div>
        <div class="about-note">{{ t('about.note') }}</div>
        <div class="about-actions">
          <button class="about-action" type="button" @click="exportDiagnostics">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 21h14" /></svg>
            {{ t('about.diagnostics') }}
          </button>
          <button class="about-action" type="button" :disabled="updates.checking" @click="checkUpdateNow">
            <svg viewBox="0 0 24 24" :class="{ spin: updates.checking }" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
            {{ updates.checking ? t('update.checking') : t('update.check') }}
          </button>
        </div>
        <div v-if="updateText" class="about-update" :class="updateState" role="status" aria-live="polite">
          <span class="about-update-dot" aria-hidden="true"></span>
          <span class="about-update-text">{{ updateText }}</span>
          <button
            v-if="updates.result?.ok && updates.result.available"
            type="button"
            class="about-update-link"
            @click="openUpdatePage"
          >
            {{ t('update.open') }}
          </button>
        </div>
        <div class="about-update-note">{{ t('update.githubNote') }}</div>
        <div class="about-update-pref">
          <div>
            <b>{{ t('update.auto') }}</b>
            <span>{{ t('update.autoNote') }}</span>
          </div>
          <button
            class="switch"
            type="button"
            role="switch"
            :aria-checked="updates.autoCheck"
            :aria-label="t('update.auto')"
            :class="{ on: updates.autoCheck }"
            @click="setAutoUpdateCheck(!updates.autoCheck)"
          >
            <i />
          </button>
        </div>
      </div>

      <div v-if="desktopLyrics.supported" class="desktop-lyrics-pref">
        <div>
          <b>{{ t('desktopLyrics.title') }}</b>
          <span>{{ t('desktopLyrics.note') }}</span>
        </div>
        <button
          class="switch"
          type="button"
          role="switch"
          :aria-checked="desktopLyrics.visible"
          :aria-label="t('desktopLyrics.title')"
          :class="{ on: desktopLyrics.visible }"
          @click="toggleDesktopLyrics"
        >
          <i />
        </button>
      </div>
      <div v-if="desktopLyrics.supported && desktopLyrics.visible" class="desktop-lyrics-pref">
        <div>
          <b>{{ t('desktopLyrics.lock') }}</b>
          <span>{{ t('desktopLyrics.lockNote') }}</span>
        </div>
        <button
          class="switch"
          type="button"
          role="switch"
          :aria-checked="desktopLyrics.locked"
          :aria-label="t('desktopLyrics.lock')"
          :class="{ on: desktopLyrics.locked }"
          @click="toggleDesktopLyricsLock"
        >
          <i />
        </button>
      </div>

      <div class="settings-ver">{{ versionText }}</div>
    </div>
  </div>
</template>
