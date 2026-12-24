PS5_PAYLOAD_SDK ?= /tmp/opencode/ps5-payload-sdk
include $(PS5_PAYLOAD_SDK)/toolchain/prospero.mk

all: inkjet-files.elf

inkjet-files.elf: inkjet-files.c sha256.h icon/param.json icon/icon0.png
	$(CC) -std=c23 -O2 -Wall -Wextra -Werror -Wl,--build-id=none -o $@ inkjet-files.c -lSceNet -lSceIpmi -lSceAppInstUtil -lSceUserService -lSceSystemService

clean:
	rm -f inkjet-files.elf
