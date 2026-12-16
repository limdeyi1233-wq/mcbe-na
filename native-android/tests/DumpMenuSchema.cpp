// Prints the Mod Menu schema so tests/check_menu_schema.py can validate it on the host.

#include <cstdio>

#include "MenuSchema.hpp"

int main(int argc, char** argv) {
    bool const refreshSupported = !(argc > 1 && argv[1][0] == '0');
    std::puts(na_optimizer::buildMenuSchema(na_optimizer::Settings{}, refreshSupported).c_str());
    return 0;
}
