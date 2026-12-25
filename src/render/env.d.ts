/// <reference types="vite/client" />

import type { YoruBridge } from '../common/jsb';

declare global {
  /** 由 Vite 在构建时注入；生产构建固定为 false，相关分支会被删除。 */
  const __YORU_DEBUG_HOOKS__: boolean;

  interface Window {
    /** preload 注入的宿主桥；纯浏览器调试时为 undefined */
    yoru?: YoruBridge;
  }
}

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}

export {};
