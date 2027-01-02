# ggtinker

[![deploy](https://github.com/royfrancis/ggtinker/actions/workflows/main.yml/badge.svg)](https://github.com/royfrancis/ggtinker/actions/workflows/main.yml)

Explore ggplot2 interactively: change an argument and watch the plot and R code update, powered by Quarto and webR.

## Build and preview

Install [Pixi](https://pixi.sh), then run from the repository root:

```sh
pixi install
pixi run build
pixi run quarto preview
```

Pixi supplies R 4.6, Quarto, Node.js, R dependencies and compilation tools. Apple Silicon macOS and Linux x86-64 are supported. On macOS, compiling R packages also requires the Xcode Command Line Tools (`xcode-select --install`).

The build first runs `setup`, which installs the ggplot2 and extension-package
versions used by webR into the ignored project-local `.pixi/r-library` when
needed. It then regenerates the topic specifications and pages and renders the
site into `_site`. The first setup needs internet access; later builds reuse
the matching packages. Commit `pixi.lock` to keep the binary dependencies fixed.

Local R generates controls and tests plots; visitors' plots still run entirely
in the browser. To render existing generated pages without regenerating them:

```sh
pixi run quarto render
```

---

2027 • Roy Francis