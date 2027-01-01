# Run from the native folder, inside devkitPro's image (see build.sh).
include $(DEVKITPRO)/libnx/switch_rules
VERSION ?= 0.4
OUT := out/switch
PORTLIBS := $(DEVKITPRO)/portlibs/switch
ARCH := -march=armv8-a+crc+crypto -mtune=cortex-a57 -mtp=soft -fPIE
CXXFLAGS := -std=gnu++17 -O2 -ffunction-sections $(ARCH) -D__SWITCH__ -Ithird_party -isystem $(LIBNX)/include -isystem $(PORTLIBS)/include -isystem $(PORTLIBS)/include/SDL2
C_DEFINES := -D_GNU_SOURCE -DMINIZ_NO_ARCHIVE_APIS -D__SWITCH__
CFLAGS := -std=gnu11 -O2 -w -ffunction-sections $(ARCH) $(C_DEFINES) -isystem $(LIBNX)/include
LDFLAGS := -specs=$(LIBNX)/switch.specs $(ARCH) -L$(LIBNX)/lib -L$(PORTLIBS)/lib
LIBS := $(shell $(PORTLIBS)/bin/sdl2-config --libs)
OBJS := $(patsubst src/%.cpp,$(OUT)/%.o,$(wildcard src/*.cpp)) $(OUT)/quickjs-amalgam.o $(OUT)/miniz.o

all: $(OUT)/OfflineWaifuLifeNative.nro

$(OUT)/%.o: src/%.cpp src/app.hpp src/audio.hpp src/files.hpp src/js.hpp src/pad.hpp src/ui.hpp
	@mkdir -p $(OUT)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(OUT)/quickjs-amalgam.o: third_party/quickjs/quickjs-amalgam.c
	@mkdir -p $(OUT)
	$(CC) $(CFLAGS) -c $< -o $@

$(OUT)/miniz.o: third_party/miniz/miniz.c
	@mkdir -p $(OUT)
	$(CC) $(CFLAGS) -c $< -o $@

WEBP := $(wildcard third_party/webp/src/*/*.c)
WEBP_OBJS := $(patsubst %.c,$(OUT)/webp-%.o,$(notdir $(WEBP)))
OBJS += $(WEBP_OBJS)
vpath %.c third_party/webp/src/dec third_party/webp/src/dsp third_party/webp/src/utils

$(OUT)/webp-%.o: %.c
	@mkdir -p $(OUT)
	$(CC) $(CFLAGS) -w -Ithird_party/webp -c $< -o $@

$(OUT)/owl.elf: $(OBJS)
	$(CXX) $(LDFLAGS) $(OBJS) $(LIBS) -o $@

$(OUT)/OfflineWaifuLifeNative.nro: $(OUT)/owl.elf
	@mkdir -p $(OUT)/romfs
	cp assets/* $(OUT)/romfs/
	cp $(OUT)/rules.js $(OUT)/romfs/
	nacptool --create "Offline Waifu Life Native" "theStyleWithin" "$(VERSION)" $(OUT)/owl.nacp
	elf2nro $< $@ --icon=switch/icon.jpg --nacp=$(OUT)/owl.nacp --romfsdir=$(OUT)/romfs
