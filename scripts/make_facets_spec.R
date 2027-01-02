# Generates topics/facets.json from its source with the arguments of facet_wrap() and
# facet_grid() filled in. The kind/choices of each argument are hand-curated below; the script fails if
# ggplot2 gains or drops an argument that is not covered here.
# Run from the project root:  Rscript scripts/make_facets_spec.R
suppressMessages({
  library(ggplot2)
  library(jsonlite)
})
source("scripts/argument_help.R")

cols <- names(mpg)
GROUPS <- c(vars = "Which variables", layout = "Layout", scales = "Scales and space", labels = "Labels and axes")

`%||%` <- function(a, b) if (is.null(a)) b else a
arg <- function(name, kind, group, choices = NULL, positional = FALSE, samples = NULL, skip = NULL) {
  list(name = name, kind = kind, group = GROUPS[[group]], choices = choices, positional = positional,
       samples = if (!is.null(samples)) as.list(samples), skipValues = if (!is.null(skip)) as.list(skip))
}
# `initial`: columns ticked when the page opens, so it starts with a facet showing
vars_arg <- function(name, positional = FALSE, initial = NULL, suggest = NULL) {
  a <- arg(name, "vars", "vars", positional = positional)
  a$columns <- as.list(cols)
  if (!is.null(initial)) a$initial <- list(cols = as.list(initial))
  a$suggest <- suggest %||% initial   # what the test sweep ticks: a column with few levels
  a
}
scales <- c("fixed", "free", "free_x", "free_y")
labellers <- c("label_value", "label_both", "label_context", "label_parsed")
axes <- c("margins", "all", "all_x", "all_y")

overlay <- list(
  facet_wrap = list(
    vars_arg("facets", positional = TRUE, initial = "class"),
    arg("nrow", "number", "layout", samples = "4"), arg("ncol", "number", "layout", samples = "4"),
    arg("dir", "choice", "layout", c("h", "v", "lt", "tl", "lb", "bl", "rt", "tr", "rb", "br")),
    arg("as.table", "logical", "layout"),
    arg("strip.position", "choice", "layout", c("top", "bottom", "left", "right")),
    arg("scales", "choice", "scales", scales),
    arg("space", "choice", "scales", c("fixed", "free_x", "free_y")),
    arg("shrink", "logical", "scales"), arg("drop", "logical", "scales"),
    arg("labeller", "choice", "labels", labellers, skip = "label_parsed"),
    arg("axes", "choice", "labels", axes), arg("axis.labels", "choice", "labels", axes)
  ),
  facet_grid = list(
    vars_arg("rows", initial = "drv"), vars_arg("cols", suggest = "cyl"),
    arg("as.table", "logical", "layout"),
    arg("switch", "choice", "layout", c("x", "y", "both")),
    arg("scales", "choice", "scales", scales),
    arg("space", "choice", "scales", scales),
    arg("shrink", "logical", "scales"), arg("drop", "logical", "scales"), arg("margins", "logical", "scales"),
    arg("labeller", "choice", "labels", labellers, skip = "label_parsed"),
    arg("axes", "choice", "labels", axes), arg("axis.labels", "choice", "labels", axes)
  )
)

is_deprecated <- function(x) is.call(x) && identical(x[[1]], as.name("deprecated"))

build_args <- function(fn) {
  fm <- formals(get(fn))
  doc <- rd_help(fn)
  live <- names(fm)[!vapply(fm, is_deprecated, NA)]
  live <- setdiff(live, "...")
  covered <- vapply(overlay[[fn]], `[[`, "", "name")
  if (!setequal(live, covered)) {
    stop(fn, ": arguments differ from the overlay. Missing: ", paste(setdiff(live, covered), collapse = ", "),
         "; extra: ", paste(setdiff(covered, live), collapse = ", "))
  }
  lapply(overlay[[fn]], function(a) {
    d <- fm[[a$name]]
    a$desc <- if (missing(d) || identical(d, quote(expr = ))) "required" else paste("default:", paste(deparse(d), collapse = ""))
    a$help <- doc$arguments[[a$name]]
    a$subgroup <- ""
    a$inherits <- list()
    a$rel <- FALSE
    if (is.null(a$choices)) a$choices <- NULL else a$choices <- as.list(a$choices)
    if (!isTRUE(a$positional)) a$positional <- NULL
    a[vapply(a, is.null, NA)] <- NULL
    a
  })
}

topic <- read_json("topics/src/facets.src.json")
topic$functions <- lapply(topic$functions, function(f) {
  f$args <- build_args(f$name)
  f
})
write_json(topic, "topics/facets.json", auto_unbox = TRUE, pretty = TRUE, null = "null")
cat("wrote topics/facets.json (ggplot2 ", as.character(packageVersion("ggplot2")), "): ",
    paste(vapply(topic$functions, function(f) paste0(f$name, " ", length(f$args)), ""), collapse = ", "), "\n", sep = "")
