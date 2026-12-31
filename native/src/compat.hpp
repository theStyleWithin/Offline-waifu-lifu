// The few places where Windows differs. Its file names are UTF-8 here too: see win/app.manifest.
#pragma once
#include <sys/stat.h>
#ifdef _WIN32
#include <direct.h>
#define mkdir(path, mode) _mkdir(path)
#endif
