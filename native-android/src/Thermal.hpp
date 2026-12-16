#pragma once
// Phone temperature status from Android's thermal API (Android 11+). On older systems the status
// stays unknown and the thermal frame limit has no effect.

namespace na_optimizer::thermal {

/// Starts listening for status changes. Safe to call when the API is missing.
void start();
void stop();

/// AThermalStatus: -1 unknown, 0 none, 1 light, 2 moderate, 3 severe, 4 critical, 5 emergency, 6 shutdown.
int status();

/// Short label for the overlay.
char const* label(int status);

} // namespace na_optimizer::thermal
