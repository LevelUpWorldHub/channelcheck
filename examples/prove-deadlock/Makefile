# QNX SDP 8.0 — MsgSend deadlock probe. Host analysis does not need qcc.
QCC ?= qcc
MKIFS ?= mkifs
SECPOLCOMPILE ?= secpolcompile
CPU ?= x86_64

ifeq ($(CPU),aarch64le)
QCC_V := gcc_ntoaarch64le
else
QCC_V := gcc_ntox86_64
endif

.PHONY: all ifs clean
all: left_rm right_rm trigger ifs

left_rm: left_rm.c
	$(QCC) -V$(QCC_V) -Wall -Wextra -o $@ left_rm.c -lsecpol

right_rm: right_rm.c
	$(QCC) -V$(QCC_V) -Wall -Wextra -o $@ right_rm.c -lsecpol

trigger: trigger.c
	$(QCC) -V$(QCC_V) -Wall -Wextra -o $@ trigger.c

deadlock.secpol.bin: deadlock.secpol
	$(SECPOLCOMPILE) -o $@ deadlock.secpol

ifs: left_rm right_rm trigger deadlock.secpol.bin deadlock.build
	$(MKIFS) deadlock.build deadlock.ifs

clean:
	rm -f left_rm right_rm trigger deadlock.ifs deadlock.secpol.bin
