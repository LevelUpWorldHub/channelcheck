#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#include <secpol/secpol.h>
#include <sys/dispatch.h>
#include <sys/iofunc.h>
#include <sys/iomsg.h>
#include <sys/neutrino.h>
#include <sys/resmgr.h>

/*
 * Single-threaded resource manager. io_read MsgSends an _IO_READ to /dev/right.
 * right_rm does the opposite. The trigger's MsgSend is what enters this handler.
 * Marker lines are the guest contract for scripts/qnx-prove.sh, not a captured log.
 */

static resmgr_connect_funcs_t connect_funcs;
static resmgr_io_funcs_t io_funcs;
static iofunc_attr_t attr;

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

static int io_read(resmgr_context_t *ctp, io_read_t *msg, RESMGR_OCB_T *ocb) {
    io_read_t outbound;
    char reply = 0;
    int fd;
    int status;
    /* QNX 8: _msg_info has no cred member; ask the kernel for the client creds. */
    struct _client_info cinfo;
    if (ConnectClientInfo(ctp->info.scoid, &cinfo, 0) == -1 || cinfo.cred.euid != 0) {
        return EPERM;
    }
    if ((status = iofunc_read_verify(ctp, msg, ocb, NULL)) != EOK) {
        return status;
    }
    memset(&outbound, 0, sizeof outbound);
    outbound.i.type = _IO_READ;
    outbound.i.combine_len = sizeof outbound.i;
    outbound.i.nbytes = 1;
    outbound.i.xtype = _IO_XTYPE_NONE;
    fd = open("/dev/right", O_RDONLY);
    if (fd == -1) {
        return EIO;
    }
    prove_log("CHANNELCHECK_MARKER scenario=deadlock event=handler name=left_rm");
    if (MsgSend(fd, &outbound.i, sizeof outbound.i, &reply, 1) == -1) {
        return EIO;
    }
    MsgReply(ctp->rcvid, 1, &reply, 1);
    return _RESMGR_NOREPLY;
}

int main(void) {
    dispatch_t *dpp;
    dispatch_context_t *ctp;
    resmgr_attr_t resmgr_attr;
    int id;
    int chid;

    chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
    if (chid == -1) {
        return EXIT_FAILURE;
    }
    dpp = dispatch_create_channel(chid, 0);
    if (dpp == NULL) {
        return EXIT_FAILURE;
    }
    iofunc_func_init(_RESMGR_CONNECT_NFUNCS, &connect_funcs, _RESMGR_IO_NFUNCS, &io_funcs);
    io_funcs.read = io_read;
    iofunc_attr_init(&attr, S_IFCHR | 0600, 0, 0);
    memset(&resmgr_attr, 0, sizeof resmgr_attr);
    id = resmgr_attach(dpp, &resmgr_attr, "/dev/left", _FTYPE_ANY, 0,
                       &connect_funcs, &io_funcs, &attr);
    if (id == -1) {
        return EXIT_FAILURE;
    }
    secpol_transition_type(NULL, "left_t", 0);
    prove_log("CHANNELCHECK_MARKER scenario=deadlock event=server-up name=left_rm");

    ctp = dispatch_context_alloc(dpp);
    if (ctp == NULL) {
        return EXIT_FAILURE;
    }
    while (1) {
        ctp = dispatch_block(ctp);
        if (ctp == NULL) {
            return EXIT_FAILURE;
        }
        dispatch_handler(ctp);
    }
}
