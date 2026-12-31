# Run from the native folder, inside devkitPro's image (see build.sh).
include $(DEVKITPRO)/libnx/switch_rules
VERSION ?= 0.2
OUT := out/switch
PORTLIBS := $(DEVKITPRO)/portlibs/switch
ARCH := -march=armv8-a+crc+crypto -mtune=cortex-a57 -mtp=soft -fPIE
CXXFLAGS := -std=gnu++17 -O2 -ffunction-sections $(ARCH) -D__SWITCH__ -Ithird_party -isystem $(LIBNX)/include -isystem $(PORTLIBS)/include -isystem $(PORTLIBS)/include/SDL2
LDFLAGS := -specs=$(LIBNX)/switch.specs $(ARCH) -L$(LIBNX)/lib -L$(PORTLIBS)/lib
LIBS := $(shell $(PORTLIBS)/bin/sdl2-config --libs)
OBJS := $(patsubst src/%.cpp,$(OUT)/%.o,$(wildcard src/*.cpp))

all: $(OUT)/OfflineWaifuLifeNative.nro

$(OUT)/%.o: src/%.cpp src/game.hpp src/ui.hpp
	@mkdir -p $(OUT)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(OUT)/owl.elf: $(OBJS)
	$(CXX) $(LDFLAGS) $(OBJS) $(LIBS) -o $@

$(OUT)/OfflineWaifuLifeNative.nro: $(OUT)/owl.elf
	@mkdir -p $(OUT)/romfs
	cp assets/* $(OUT)/romfs/
	nacptool --create "Offline Waifu Life Native" "theStyleWithin" "$(VERSION)" $(OUT)/owl.nacp
	elf2nro $< $@ --icon=switch/icon.jpg --nacp=$(OUT)/owl.nacp --romfsdir=$(OUT)/romfs
