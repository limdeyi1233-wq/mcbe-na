#include "Thermal.hpp"

#include <atomic>
#include <mutex>

#include <dlfcn.h>

namespace na_optimizer::thermal {
namespace {

// The thermal API exists from API level 30, newer than this library's minimum, so it is looked up
// at run time instead of linked.
struct AThermalManager;
using StatusCallback       = void (*)(void* data, int status);
using AcquireManagerFn     = AThermalManager* (*)();
using ReleaseManagerFn     = void (*)(AThermalManager*);
using GetCurrentStatusFn   = int (*)(AThermalManager*);
using RegisterListenerFn   = int (*)(AThermalManager*, StatusCallback, void*);
using UnregisterListenerFn = int (*)(AThermalManager*, StatusCallback, void*);

std::atomic<int> gStatus{-1};
std::mutex       gMutex;
AThermalManager* gManager = nullptr;
bool             gListening = false;
ReleaseManagerFn gRelease   = nullptr;
UnregisterListenerFn gUnregister = nullptr;

void onStatus(void*, int status) { gStatus.store(status, std::memory_order_relaxed); }

} // namespace

void start() {
    std::lock_guard lock(gMutex);
    if (gManager) return;
    void* lib = dlopen("libandroid.so", RTLD_NOW | RTLD_LOCAL);
    if (!lib) return;
    auto acquire  = reinterpret_cast<AcquireManagerFn>(dlsym(lib, "AThermal_acquireManager"));
    auto release  = reinterpret_cast<ReleaseManagerFn>(dlsym(lib, "AThermal_releaseManager"));
    auto current  = reinterpret_cast<GetCurrentStatusFn>(dlsym(lib, "AThermal_getCurrentThermalStatus"));
    auto reg      = reinterpret_cast<RegisterListenerFn>(dlsym(lib, "AThermal_registerThermalStatusListener"));
    auto unreg    = reinterpret_cast<UnregisterListenerFn>(dlsym(lib, "AThermal_unregisterThermalStatusListener"));
    if (!acquire || !release || !current || !reg || !unreg) return; // Android 10 or older
    AThermalManager* manager = acquire();
    if (!manager) return;
    gManager    = manager;
    gRelease    = release;
    gUnregister = unreg;
    gStatus.store(current(manager), std::memory_order_relaxed);
    gListening = reg(manager, onStatus, nullptr) == 0;
}

void stop() {
    std::lock_guard lock(gMutex);
    if (!gManager) return;
    if (gListening) gUnregister(gManager, onStatus, nullptr);
    gRelease(gManager);
    gManager   = nullptr;
    gListening = false;
    gStatus.store(-1, std::memory_order_relaxed);
}

int status() { return gStatus.load(std::memory_order_relaxed); }

char const* label(int status) {
    switch (status) {
    case 0: return "正常";
    case 1: return "微热";
    case 2: return "发热";
    case 3: return "很热";
    case 4: return "过热";
    case 5:
    case 6: return "极热";
    default: return "未知";
    }
}

} // namespace na_optimizer::thermal
