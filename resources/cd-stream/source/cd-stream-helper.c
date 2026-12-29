/*
 * yoru-cd-stream: CD-DA raw PCM reader for Yorushika Player, using GNU libcdio directly.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (c) 2026 Yorushika Player contributors
 *
 * Reads 16-bit stereo 44.1 kHz PCM from an audio CD and writes it to stdout.
 * Format per sector: 2352 bytes (588 stereo frames).
 *
 * Usage:
 *   yoru-cd-stream --drive F: --start-lsn 150922 --sectors 21668 [--chunk 32]
 *   yoru-cd-stream --drive F: --toc
 */
#include <cdio/cdio.h>

#include <errno.h>
#include <fcntl.h>
#include <io.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static void usage(void)
{
    fprintf(stderr,
        "usage: yoru-cd-stream --drive <device> --start-lsn <lsn> --sectors <n> [--chunk <sectors>]\n"
        "       yoru-cd-stream --drive <device> --toc\n");
}

static int arg_int64(const char *name, const char *value, int64_t *out)
{
    char *end = NULL;
    if (!value || !*value) {
        fprintf(stderr, "missing value for %s\n", name);
        return 0;
    }
    errno = 0;
    long long v = strtoll(value, &end, 10);
    if (errno || !end || *end) {
        fprintf(stderr, "bad integer for %s: %s\n", name, value);
        return 0;
    }
    *out = (int64_t)v;
    return 1;
}

int main(int argc, char **argv)
{
    const char *drive = NULL;
    int want_toc = 0;
    int64_t start_lsn = -1;
    int64_t sectors = -1;
    int64_t chunk = 16;
    int have_start = 0, have_sectors = 0;

    for (int i = 1; i < argc; i++) {
        if (!strcmp(argv[i], "--drive") && i + 1 < argc) drive = argv[++i];
        else if (!strcmp(argv[i], "--start-lsn") && i + 1 < argc) { have_start = arg_int64("--start-lsn", argv[++i], &start_lsn); if (!have_start) return 2; }
        else if (!strcmp(argv[i], "--sectors") && i + 1 < argc) { have_sectors = arg_int64("--sectors", argv[++i], &sectors); if (!have_sectors) return 2; }
        else if (!strcmp(argv[i], "--chunk") && i + 1 < argc) { if (!arg_int64("--chunk", argv[++i], &chunk)) return 2; }
        else if (!strcmp(argv[i], "--toc")) want_toc = 1;
        else if (!strcmp(argv[i], "--help") || !strcmp(argv[i], "-h")) { usage(); return 0; }
        else { fprintf(stderr, "unknown argument: %s\n", argv[i]); usage(); return 2; }
    }

    if (!drive) { usage(); return 2; }
    if (!want_toc && (!have_start || !have_sectors || start_lsn < 0 || sectors < 0)) {
        usage();
        return 2;
    }
    if (chunk < 1) chunk = 1;
    /* This USB bridge rejects RAW_READ requests above 16 sectors (WIN32 998). */
    if (chunk > 16) chunk = 16;

    CdIo_t *cdio = cdio_open(drive, DRIVER_UNKNOWN);
    if (!cdio) {
        fprintf(stderr, "cdio_open failed for %s\n", drive);
        return 3;
    }
    discmode_t dm = cdio_get_discmode(cdio);

    if (want_toc) {
        track_t first = cdio_get_first_track_num(cdio);
        track_t last = cdio_get_last_track_num(cdio);
        lsn_t last_lsn = cdio_get_disc_last_lsn(cdio);
        printf("{\"ok\":true,\"driver\":\"%s\",\"discMode\":%d,\"firstTrack\":%u,\"lastTrack\":%u,\"lastLsn\":%ld,\"tracks\":[",
               cdio_get_driver_name(cdio), (int)dm, (unsigned)first, (unsigned)last, (long)last_lsn);
        int count = 0;
        for (track_t t = first; t <= last; t++) {
            lsn_t lsn = cdio_get_track_lsn(cdio, t);
            if (count++) putchar(',');
            printf("{\"track\":%u,\"startLsn\":%ld,\"sectors\":%ld}",
                   (unsigned)t, (long)lsn, (long)cdio_get_track_sec_count(cdio, t));
        }
        printf("]}\n");
        cdio_destroy(cdio);
        return 0;
    }

    /* Windows stdout is text mode by default; PCM is binary. */
    _setmode(_fileno(stdout), _O_BINARY);

    uint8_t *batch = (uint8_t *)malloc((size_t)CD_FRAMESIZE_RAW * (size_t)chunk);
    if (!batch) {
        fprintf(stderr, "out of memory\n");
        cdio_destroy(cdio);
        return 5;
    }

    int64_t lsn = start_lsn;
    int64_t remaining = sectors;
    int failed = 0;
    while (remaining > 0) {
        uint32_t count = (uint32_t)(remaining > chunk ? chunk : remaining);
        driver_return_code_t rc = cdio_read_audio_sectors(cdio, batch, (lsn_t)lsn, count);
        if (rc != DRIVER_OP_SUCCESS) {
            fprintf(stderr, "cdio_read_audio_sectors failed at lsn %" PRId64 " (rsectors=%" PRId64 ", rc=%d)\n",
                    lsn, remaining, (int)rc);
            failed = 1;
            break;
        }
        size_t bytes = (size_t)count * CD_FRAMESIZE_RAW;
        if (fwrite(batch, 1, bytes, stdout) != bytes) {
            /* Consumer closed the pipe (e.g. user changed track) - normal stop. */
            failed = 2;
            break;
        }
        lsn += count;
        remaining -= count;
    }
    fflush(stdout);
    free(batch);
    cdio_destroy(cdio);
    return failed == 0 ? 0 : (failed == 2 ? 0 : 6);
}
