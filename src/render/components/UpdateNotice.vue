<script setup lang="ts">
import { computed } from 'vue';
import { t } from '../lib/i18n';
import { dismissUpdateNotice, openUpdatePage, updates } from '../lib/updates';

const show = computed(
  () => !!updates.result?.ok && !!updates.result.available && !updates.dismissed,
);
const version = computed(() => updates.result?.latestVersion || '');
</script>

<template>
  <Transition name="un">
    <aside v-if="show" class="update-notice" role="status" aria-live="polite">
      <div class="un-head">
        <span class="un-kicker">{{ t('notice.updateKicker') }}</span>
        <button
          type="button"
          class="un-close"
          :title="t('bili.cancel')"
          :aria-label="t('bili.cancel')"
          @click="dismissUpdateNotice()"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <div class="un-title">{{ (t('notice.updateTitle') as string).replace('{v}', version) }}</div>
      <p class="un-body">{{ t('notice.updateBody') }}</p>
      <div class="un-actions">
        <button type="button" class="un-btn" @click="openUpdatePage()">{{ t('update.open') }}</button>
      </div>
    </aside>
  </Transition>
</template>
