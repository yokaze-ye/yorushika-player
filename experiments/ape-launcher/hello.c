#include <stdio.h>
#include <unistd.h>

int main(int argc, char **argv) {
    printf("APE hello from %s\\n", argc > 0 ? argv[0] : "unknown");
    printf("sizeof(void*)=%zu\\n", sizeof(void *));
    return 0;
}
