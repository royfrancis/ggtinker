#!/bin/sh
# Regenerate everything from the hand-written sources and render the site.
# Usage: pixi run build
set -e
Rscript scripts/make_theme_spec.R   > /dev/null   # topics/theme.json
Rscript scripts/make_facets_spec.R  > /dev/null   # topics/facets.json
Rscript scripts/build_topics.R                   # every other topic (prints what it had to guess)
Rscript scripts/build_site.R                     # page stubs, _quarto.yml, index.qmd
quarto render
