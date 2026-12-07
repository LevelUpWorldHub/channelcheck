#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <sys/iomsg.h>
#include <sys/neutrino.h>

/* Sends one _IO_READ to /dev/left. The two servers then MsgSend to each other. */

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
    io_read_t msg;
    char reply = 0;
    char line[96];
    int fd;

    prove_log("CHANNELCHECK_MARKER scenario=deadlock event=start");
    fd = open("/dev/left", O_RDONLY);
    if (fd == -1) {
        if (errno == EACCES) {
            prove_log("CHANNELCHECK_MARKER scenario=deadlock event=connect-failed errno=EACCES call=open");
        } else {
            snprintf(line, sizeof line,
                     "CHANNELCHECK_MARKER scenario=deadlock event=connect-failed errno=other value=%d call=open",
                     errno);
            prove_log(line);
        }
        return EXIT_FAILURE;
    }
    memset(&msg, 0, sizeof msg);
    msg.i.type = _IO_READ;
    msg.i.combine_len = sizeof msg.i;
    msg.i.nbytes = 1;
    msg.i.xtype = _IO_XTYPE_NONE;
    prove_log("CHANNELCHECK_MARKER scenario=deadlock event=entered");
    if (MsgSend(fd, &msg.i, sizeof msg.i, &reply, 1) == -1) {
        prove_log("CHANNELCHECK_MARKER scenario=deadlock event=finished");
        return EXIT_FAILURE;
    }
    prove_log("CHANNELCHECK_MARKER scenario=deadlock event=finished");
    return EXIT_SUCCESS;
}
