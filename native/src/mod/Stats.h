#pragma once

#include <atomic>
#include <cstdint>

namespace na_optimizer {

/// Counters shown in the overlay and by /naopt status. Updated from the render thread.
struct Stats {
    std::atomic<uint64_t> entitiesDrawn{0};
    std::atomic<uint64_t> entitiesCulled{0};
    std::atomic<uint64_t> particlesSpawned{0};
    std::atomic<uint64_t> particlesSkipped{0};
};

Stats& stats();

} // namespace na_optimizer
