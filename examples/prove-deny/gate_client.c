#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

#include <sys/neutrino.h>

/*
 * Opens /dev/gate and, only if that succeeds, MsgSends.
 * ChannelCheck predicts QNX-SEC-MISSING-ALLOW for that MsgSend.
 * The guest classifies errno with the EACCES constant from the headers it
 * was compiled against. The host report matches only errno=EACCES call=open.
 */

static void prove_log(const char *line) {
    FILE *serial;
    fprintf(stdout, "%s\n", line);
    fflush(stdout);
    serial = fopen("/dev/ser1", "w");
    if (serial != NULL) {
        fprintf(serial, "%s\n", line);
        fflush(serial);
        fclose(serial);
    }
}

int main(void) {
    int fd;
    char buf = 0;
    char line[96];

    prove_log("CHANNELCHECK_MARKER scenario=deny event=start");
    fd = open("/dev/gate", O_RDONLY);
    if (fd == -1) {
        if (errno == EACCES) {
            prove_log("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=open");
        } else {
            snprintf(line, sizeof line,
                     "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=%d call=open",
                     errno);
            prove_log(line);
        }
        return EXIT_FAILURE;
    }
    if (MsgSend(fd, &buf, sizeof buf, &buf, sizeof buf) == -1) {
        if (errno == EACCES) {
            prove_log("CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=EACCES call=msgsend");
        } else {
            snprintf(line, sizeof line,
                     "CHANNELCHECK_MARKER scenario=deny event=connect-failed errno=other value=%d call=msgsend",
                     errno);
            prove_log(line);
        }
        return EXIT_FAILURE;
    }
    prove_log("CHANNELCHECK_MARKER scenario=deny event=connect-ok");
    return EXIT_SUCCESS;
}
