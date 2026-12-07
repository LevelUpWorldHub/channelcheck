# QNX SDP 8.0 — secpol denial probe. Host analysis does not need qcc.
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
all: gate_rm gate_client ifs

gate_rm: gate_rm.c
	$(QCC) -V$(QCC_V) -Wall -Wextra -o $@ gate_rm.c -lsecpol

gate_client: gate_client.c
	$(QCC) -V$(QCC_V) -Wall -Wextra -o $@ gate_client.c

deny.secpol.bin: deny.secpol
	$(SECPOLCOMPILE) -o $@ deny.secpol

ifs: gate_rm gate_client deny.secpol.bin deny.build
	$(MKIFS) deny.build deny.ifs

clean:
	rm -f gate_rm gate_client deny.ifs deny.secpol.bin
