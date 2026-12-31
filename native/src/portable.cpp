#ifdef OWL_PORTABLE
#include <windows.h>

#include <cstdio>
#include <cstring>
#include <vector>

#include "compat.hpp"
#include "portable.hpp"

#include "assets_list.h" // made by build.sh: {resource number, file name}

static bool same(const std::string& file, const void* data, size_t size) {
  FILE* f = fopen(file.c_str(), "rb");
  if (!f) return false;
  std::vector<char> have(size + 1);
  const bool ok = fread(have.data(), 1, size + 1, f) == size && memcmp(have.data(), data, size) == 0;
  fclose(f);
  return ok;
}

bool unpackAssets(const std::string& folder) {
  mkdir(folder.c_str(), 0777);
  for (const auto& asset : ASSETS) {
    HRSRC found = FindResourceA(nullptr, MAKEINTRESOURCEA(asset.number), MAKEINTRESOURCEA(10)); // RCDATA
    if (!found) return false;
    const void* data = LockResource(LoadResource(nullptr, found));
    const size_t size = SizeofResource(nullptr, found);
    const std::string file = folder + asset.name;
    if (same(file, data, size)) continue;
    FILE* f = fopen(file.c_str(), "wb");
    if (!f) return false;
    const bool ok = fwrite(data, 1, size, f) == size;
    if (fclose(f) != 0 || !ok) return false;
  }
  return true;
}
#endif
