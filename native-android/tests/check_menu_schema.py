"""Validates the Mod Menu schema printed by dump_menu_schema.

The structural rules mirror ValidateConfigSchemaJson in LiteLDev/preloader-android
(src/pl/runtime/ModMenuBridge.cpp): a schema that breaks them is rejected and the settings page
silently disappears. The rest checks that every setting is on the page with a valid current value.

usage: check_menu_schema.py <dump_menu_schema executable>
"""

import json
import subprocess
import sys

MAX_STRING = 2048
MAX_DESCRIPTION = 1024  # bytes (UTF-8)
VALID_TYPES = {
    "toggle", "slider_int", "slider_float", "range_slider", "choice", "multi_choice", "toggle_group",
    "ordered_list", "color", "keybind", "text", "multiline_text", "button", "info", "section",
}
VALID_STYLES = {"auto", "radio", "segmented", "dropdown", "chips", "checklist"}
VALID_OPS = {"equals", "not_equals", "truthy", "falsy", "contains"}
SETTINGS = {
    "showOverlay", "overlayDetails", "overlayCorner", "overlayTextSize", "fpsLimit", "thermalLimit",
    "thermalLimitFps", "vsync", "refreshRate",
}


def size(text):
    return len(text.encode("utf-8"))


def check(schema):
    problems = []
    fail = problems.append
    if schema.get("version") != 2:
        fail("version must be 2")
    categories = schema.get("categories", [])
    nodes = schema.get("nodes", [])
    if len(categories) > 48 or len(nodes) > 512:
        fail("too many categories or nodes")
    category_ids = set()
    for c in categories:
        cid = c.get("id", "")
        if not cid or cid in category_ids or size(c.get("description", "")) > MAX_DESCRIPTION:
            fail(f"bad category {c}")
        category_ids.add(cid)
    default = schema.get("default_category", "")
    if default and default not in category_ids:
        fail(f"default_category {default} is not a category")

    node_ids, keys = set(), {}
    for n in nodes:
        nid, key, ntype = n.get("id", ""), n.get("key", ""), n.get("type", "")
        style = n.get("style", "auto")
        if not nid or nid in node_ids:
            fail(f"node id missing or repeated: {nid!r}")
        node_ids.add(nid)
        if ntype not in VALID_TYPES or style not in VALID_STYLES:
            fail(f"{nid}: bad type {ntype!r} or style {style!r}")
        if n.get("category") and n["category"] not in category_ids:
            fail(f"{nid}: unknown category {n['category']}")
        if ntype not in ("section", "info", "toggle_group") and not key:
            fail(f"{nid}: needs a key")
        for field in ("title", "section", "unit"):
            if size(n.get(field, "")) > MAX_STRING:
                fail(f"{nid}: {field} too long")
        if size(n.get("description", "")) > MAX_DESCRIPTION:
            fail(f"{nid}: description is {size(n['description'])} bytes, over {MAX_DESCRIPTION}")
        values = set()
        for o in n.get("options", []):
            value = o.get("value", "")
            if value and value in values:
                fail(f"{nid}: repeated option {value}")
            values.add(value)
        for field in ("visible_when", "enabled_when"):
            for cond in n.get(field, []):
                if not cond.get("key") or cond.get("op", "equals") not in VALID_OPS:
                    fail(f"{nid}: bad condition {cond}")
                elif cond["key"] not in SETTINGS:
                    fail(f"{nid}: condition on unknown setting {cond['key']}")
        if key:
            keys[key] = n

    missing = SETTINGS - keys.keys()
    if missing:
        fail(f"settings missing from the page: {sorted(missing)}")
    for key, n in keys.items():
        current = n.get("current_value")
        if not n.get("default_value"):
            fail(f"{key}: no default value")
        if current is None:
            fail(f"{key}: no current value")
        elif n["type"] == "choice" and current not in {o["value"] for o in n.get("options", [])}:
            fail(f"{key}: current value {current} is not one of the options")
        elif n["type"] == "toggle" and current not in ("true", "false"):
            fail(f"{key}: toggle value {current}")
    return problems


def main():
    exe = sys.argv[1]
    failed = False
    for refresh in ("1", "0"):
        out = subprocess.run([exe, refresh], check=True, capture_output=True, text=True).stdout
        problems = check(json.loads(out))
        for p in problems:
            print(f"refresh={refresh}: {p}")
        failed |= bool(problems)
    if failed:
        sys.exit(1)
    print("menu schema ok")


if __name__ == "__main__":
    main()
