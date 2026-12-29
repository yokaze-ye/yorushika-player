import { Module } from '@nestjs/common';
import { AppLogger } from './core/logger.service';
import { APP_PATHS, resolvePaths } from './core/paths';
import { BiliService } from './modules/bili/bili.service';
import { CdService } from './modules/cd/cd.service';
import { CdMciService } from './modules/cd/cd-mci.service';
import { CdStreamService } from './modules/cd/cd-stream.service';
import { FuriganaService } from './modules/furigana/furigana.service';
import { JsbService } from './modules/jsb/jsb.service';
import { LibraryService } from './modules/library/library.service';
import { PreferencesService } from './modules/preferences/preferences.service';
import { ServerService } from './modules/server/server.service';
import { UpdateService } from './modules/update/update.service';
import { VersionService } from './modules/version/version.service';
import { WindowService } from './modules/window/window.service';
import { DesktopLyricsService } from './modules/desktop-lyrics/desktop-lyrics.service';

/**
 * 主进程根模块：
 *   core/      进程级基础设施（路径、日志）
 *   modules/   领域模块（曲库、本地服务、窗口、桥接、版本）
 * 模块之间用 Nest 的依赖注入解耦，preload 桥作为唯一对渲染层暴露的出口。
 */
@Module({
  providers: [
    { provide: APP_PATHS, useFactory: resolvePaths },
    AppLogger,
    VersionService,
    LibraryService,
    PreferencesService,
    WindowService,
    DesktopLyricsService,
    FuriganaService,
    BiliService,
    CdService,
    CdMciService,
    CdStreamService,
    ServerService,
    UpdateService,
    JsbService,
  ],
  exports: [AppLogger, VersionService, LibraryService, PreferencesService, WindowService, DesktopLyricsService, FuriganaService, BiliService, CdService, CdMciService, CdStreamService, ServerService, UpdateService, JsbService],
})
export class AppModule {}
