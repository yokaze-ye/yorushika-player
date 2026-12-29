/**
 * Android 入口：先安装 window.yoru 兼容桥与 /api 本地实现，再加载现有 Vue 3 渲染层。
 */
import './mobile.css';
import './shim';
import '../../src/render/main';
