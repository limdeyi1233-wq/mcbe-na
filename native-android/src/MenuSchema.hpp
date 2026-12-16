#pragma once
// The settings page in LeviLauncher's in-game Mod Menu (a "V2" config schema).

#include <string>

#include "Settings.hpp"

namespace na_optimizer {

/// Schema JSON for pl::modmenu::setConfigSchemaJson, showing the current values of `s`.
std::string buildMenuSchema(Settings const& s, bool refreshSupported);

} // namespace na_optimizer
