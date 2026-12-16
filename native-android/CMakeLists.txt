# NA Optimizer for LeviLauncher on Android (ARM64), loaded by LeviLauncher's native preloader.
#
# Android build (see .github/workflows/native-android.yml):
#   cmake -S native-android -B build/android -G Ninja \
#     -DCMAKE_TOOLCHAIN_FILE=$ANDROID_NDK/build/cmake/android.toolchain.cmake \
#     -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-28 -DANDROID_STL=c++_shared \
#     -DPRELOADER_ANDROID_ROOT=<LiteLDev/preloader-android checkout> -DCMAKE_BUILD_TYPE=Release
#   cmake --build build/android --target levipack
#   -> build/android/na-optimizer-<version>-arm64-v8a.levipack
#
# Host build (no Android toolchain): only the unit tests for the frame timing logic.
#   cmake -S native-android -B build/host && cmake --build build/host && ctest --test-dir build/host

cmake_minimum_required(VERSION 3.22)
project(na_optimizer_android LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

set(MOD_DIR_NAME "na-optimizer") # folder under mods/, which is also the mod id
set(MOD_NAME "NA Optimizer")
set(MOD_AUTHOR "NA Optimizer")
set(MOD_VERSION "1.0.0")

set(PRELOADER_ANDROID_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/third_party/preloader"
    CACHE PATH "Path to a LiteLDev/preloader-android checkout")

if(NOT ANDROID)
    enable_testing()
    add_executable(logic_tests tests/LogicTests.cpp)
    target_include_directories(logic_tests PRIVATE src)
    target_compile_options(logic_tests PRIVATE -Wall -Wextra -Wpedantic -Werror)
    add_test(NAME logic COMMAND logic_tests)

    # The Mod Menu page only needs the preloader's headers.
    if(EXISTS "${PRELOADER_ANDROID_ROOT}/include/pl/ModMenuConfig.hpp")
        find_package(Python3 REQUIRED COMPONENTS Interpreter)
        add_executable(dump_menu_schema tests/DumpMenuSchema.cpp src/MenuSchema.cpp)
        target_include_directories(dump_menu_schema PRIVATE src "${PRELOADER_ANDROID_ROOT}/include")
        target_compile_options(dump_menu_schema PRIVATE -Wall -Wextra -Wpedantic -Werror -Wno-missing-field-initializers)
        add_test(NAME menu_schema
                 COMMAND Python3::Interpreter "${CMAKE_CURRENT_SOURCE_DIR}/tests/check_menu_schema.py" $<TARGET_FILE:dump_menu_schema>)
    else()
        message(WARNING "PRELOADER_ANDROID_ROOT not found: skipping the Mod Menu schema test")
    endif()
    return()
endif()

if(NOT ANDROID_ABI STREQUAL "arm64-v8a")
    message(FATAL_ERROR "LeviLauncher's preloader mods are arm64-v8a only; got ${ANDROID_ABI}")
endif()

if(NOT EXISTS "${PRELOADER_ANDROID_ROOT}/include/pl/Mod.hpp")
    message(FATAL_ERROR "PRELOADER_ANDROID_ROOT does not point to preloader-android: ${PRELOADER_ANDROID_ROOT}")
endif()

# Builds libpreloader.so to link against; LeviLauncher provides the real one at run time, so it is not
# packaged. It also fetches fmt, nlohmann_json, Boost.PFR and magic_enum, which pl/Config.hpp uses.
if(NOT TARGET preloader)
    add_subdirectory("${PRELOADER_ANDROID_ROOT}" "${CMAKE_BINARY_DIR}/_preloader")
endif()

set(CMAKE_LIBRARY_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/out")

add_library(na_optimizer SHARED
    src/Mod.cpp
    src/MenuSchema.cpp
    src/Graphics.cpp
    src/Overlay.cpp
    src/Thermal.cpp
)
target_include_directories(na_optimizer PRIVATE src "${PRELOADER_ANDROID_ROOT}/include")
target_compile_options(na_optimizer PRIVATE
    -Wall -Wextra -Wpedantic -Werror
    -Wno-missing-field-initializers # designated initializers leave some fields at their defaults on purpose
    -fvisibility=hidden -fvisibility-inlines-hidden
)
# 16 KB page alignment, required on newer Android devices.
target_link_options(na_optimizer PRIVATE "-Wl,-z,max-page-size=16384")

find_library(LOG_LIB log REQUIRED)
find_library(ANDROID_LIB android REQUIRED)
find_library(EGL_LIB EGL REQUIRED)
target_link_libraries(na_optimizer PRIVATE
    preloader
    nlohmann_json::nlohmann_json
    Boost::pfr
    magic_enum::magic_enum
    fmt::fmt
    "${LOG_LIB}"
    "${ANDROID_LIB}"
    "${EGL_LIB}"
    ${CMAKE_DL_LIBS}
)

add_custom_command(TARGET na_optimizer POST_BUILD
    COMMAND "${CMAKE_STRIP}" --strip-unneeded "$<TARGET_FILE:na_optimizer>"
    VERBATIM
)

configure_file(manifest.json.in "${CMAKE_BINARY_DIR}/manifest.json" @ONLY)

# The .levipack is a zip with one folder, named after the mod, holding what goes into mods/<name>/.
set(PACKAGE_ROOT "${CMAKE_BINARY_DIR}/package")
set(PACKAGE_MOD_DIR "${PACKAGE_ROOT}/${MOD_DIR_NAME}")
set(PACKAGE_FILE "${CMAKE_BINARY_DIR}/${MOD_DIR_NAME}-${MOD_VERSION}-arm64-v8a.levipack")
add_custom_target(levipack ALL
    COMMAND "${CMAKE_COMMAND}" -E rm -rf "${PACKAGE_ROOT}"
    COMMAND "${CMAKE_COMMAND}" -E make_directory "${PACKAGE_MOD_DIR}"
    COMMAND "${CMAKE_COMMAND}" -E copy "$<TARGET_FILE:na_optimizer>" "${PACKAGE_MOD_DIR}/libna_optimizer.so"
    COMMAND "${CMAKE_COMMAND}" -E copy "${CMAKE_BINARY_DIR}/manifest.json" "${PACKAGE_MOD_DIR}/manifest.json"
    COMMAND "${CMAKE_COMMAND}" -E copy "${CMAKE_CURRENT_SOURCE_DIR}/icon.png" "${PACKAGE_MOD_DIR}/icon.png"
    COMMAND "${CMAKE_COMMAND}" -E chdir "${PACKAGE_ROOT}" "${CMAKE_COMMAND}" -E tar cf "${PACKAGE_FILE}" --format=zip "${MOD_DIR_NAME}"
    DEPENDS na_optimizer
    VERBATIM
)
