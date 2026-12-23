/** 会改变状态的操作统一失败结果；渲染层据此显示原因和可执行按钮。 */
export interface ActionFailure {
  ok: false;
  code: string;
  message: string;
  retryable: boolean;
  detail?: string;
}

export function fail(code: string, message: string, retryable = false, detail?: string): ActionFailure {
  return { ok: false, code, message, retryable, ...(detail ? { detail } : {}) };
}
