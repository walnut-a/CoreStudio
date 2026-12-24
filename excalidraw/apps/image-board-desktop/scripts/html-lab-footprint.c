// macOS-only benchmark helper. PIDs come from the test browser's CDP session.
#include <libproc.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>

int main(int argc, char **argv) {
    if (argc < 2) return 1;
    unsigned long long bytes = 0;
    for (int i = 1; i < argc; i++) {
        struct rusage_info_v0 info;
        int pid = atoi(argv[i]);
        if (pid <= 0 || proc_pid_rusage(pid, RUSAGE_INFO_V0, (rusage_info_t *)&info)) {
            perror("proc_pid_rusage");
            return 1;
        }
        bytes += info.ri_phys_footprint;
    }
    printf("%llu\n", bytes);
    return 0;
}
