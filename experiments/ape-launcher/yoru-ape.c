#include <cosmo.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <limits.h>

static const char *TOP = "Yorushika-1.1.16-win-linux";

static int run(const char *cmd) {
    printf("> %s\n", cmd);
    return system(cmd);
}

int main(int argc, char **argv) {
    char self[PATH_MAX];
    char dir[PATH_MAX];
    if (!realpath(argc > 0 ? argv[0] : ".", self)) {
        fprintf(stderr, "realpath failed\n");
        return 1;
    }
    const char *slash = strrchr(self, '/');
    const char *bslash = strrchr(self, '\\');
    const char *sep = bslash > slash ? bslash : slash;
    if (!sep) {
        strcpy(dir, ".");
    } else {
        size_t n = (size_t)(sep - self);
        if (n >= sizeof(dir)) n = sizeof(dir) - 1;
        memcpy(dir, self, n);
        dir[n] = 0;
    }
    printf("Yorushika APE launcher — %s\nself: %s\ndir: %s\n", IsWindows() ? "Windows" : "Linux/Unix", self, dir);
    char cmd[8192];
    if (IsWindows()) {
        snprintf(cmd, sizeof(cmd),
                 "\"C:\\Windows\\System32\\tar.exe\" -xf \"%s\" -C \"%s\" \"%s/windows\"",
                 self, dir, TOP);
        if (run(cmd) != 0) {
            fprintf(stderr, "tar extraction failed\n");
            return 1;
        }
        snprintf(cmd, sizeof(cmd), "\"%s\\%s\\windows\\Yorushika.exe\"", dir, TOP);
        return run(cmd);
    } else {
        snprintf(cmd, sizeof(cmd),
                 "cd \"%s\" && unzip -q -o \"%s\" \"%s/linux/*\" && sh \"%s/%s/linux/start-yorushika.sh\"",
                 dir, self, TOP, dir, TOP);
        return run(cmd);
    }
}
