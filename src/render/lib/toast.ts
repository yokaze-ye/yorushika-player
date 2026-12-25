import { ref } from 'vue';

export const toastMsg = ref('');
let toastTimer = 0;

export function toast(msg: string, ms = 2200): void {
  toastMsg.value = msg;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastMsg.value = ''), ms);
}
