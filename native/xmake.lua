-- NA Optimizer (native): a LeviLamina client mod for Minecraft Bedrock on Windows.
-- Build:  xmake f -y -p windows -a x64 -m release --target_type=client
--         xmake
-- Output: bin/na-optimizer/ (na-optimizer.dll + manifest.json)

add_rules("mode.debug", "mode.release")

add_repositories("levimc-repo https://github.com/LiteLDev/xmake-repo.git")

-- This mod only does client-side work (rendering, particles, zoom, overlay).
option("target_type")
    set_default("client")
    set_showmenu(true)
    set_values("client")
option_end()

-- LeviLamina releases are tied to one game version: 26.60.x targets client 1.26.60.5.
add_requires("levilamina 26.60.14", {configs = {target_type = "client"}})
add_requires("levibuildscript 0.6.1")

if not has_config("vs_runtime") then
    set_runtimes("MD")
end

target("na-optimizer")
    add_rules("@levibuildscript/linkrule")
    add_rules("@levibuildscript/modpacker", {modName = "na-optimizer", modVersion = "1.0.0", modPlatform = "client"})
    add_defines("NOMINMAX", "UNICODE", "_HAS_CXX23=1")
    set_exceptions("none") -- To avoid conflicts with /EHa.
    add_cxflags("/EHa", "/utf-8", "/W4", "/w44265", "/w44289", "/w44296", "/w45263", "/w44738", "/w45204")
    add_cxflags(
        "/EHs",
        "-Wno-microsoft-cast",
        "-Wno-invalid-offsetof",
        "-Wno-c++2b-extensions",
        "-Wno-microsoft-include",
        "-Wno-overloaded-virtual",
        "-Wno-ignored-qualifiers",
        "-Wno-missing-field-initializers",
        "-Wno-potentially-evaluated-expression",
        "-Wno-pragma-system-header-outside-header",
        {tools = {"clang_cl"}}
    )
    set_toolchains("clang-cl")
    add_packages("levilamina")
    set_kind("shared")
    set_languages("c++20")
    set_symbols("debug")
    add_headerfiles("src/**.h")
    add_files("src/**.cpp")
    add_includedirs("src")
