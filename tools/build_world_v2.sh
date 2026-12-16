#!/bin/sh
# Rebuilds every v2 world data file in the right order (deterministic, seeds are fixed).
#   terrain/zones/albedo : tools/gen_world_v2.py, tools/gen_albedo_v2.py   (run once; they only depend on the original files)
#   plots                : tools/gen_plots_v2.py                           (run once)
#   coarse heightmap     : python3 tools/gen_chunks_v2.py                  (after gen_world_v2; tiles are served from the full map by /api/world/h/x/z)
set -e
cd "$(dirname "$0")/.."
export SRC=. OUT=./out_v2 PYTHONPATH=tools
cp out_v2/world_plots_v2.pre_roads.json out_v2/world_plots_v2.json
python3 tools/gen_roads_v2.py        # ring road, spokes, plot access roads, trails (+ re-aims plot gates)
python3 tools/gen_village_v2.py      # village streets, plazas, parking, houses, lamps, trees
python3 tools/finalize_roads.py      # cleans/relaxes road polylines, prunes village props
python3 tools/gen_trees_v2.py        # 80k trees incl. village landscaping
python3 tools/apply_village_v2.py    # embeds houses in server.mjs / world_extras.js, copies data files to the project root
