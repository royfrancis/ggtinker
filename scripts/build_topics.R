# Builds topics/<id>.json from every topics/src/<id>.src.json that has "builder": "auto".
# Argument kinds are inferred from the function's formals() and refined by per-function hints:
#   kinds      {arg: "number" | {kind, ...}}   force a kind
#   choices    {arg: [..]}                      quoted choices (select)
#   exprchoices{arg: [..]}                      raw R snippets (select)
#   samples    {arg: [..]}                      values the test sweep may use for string/number/expr arguments
#   initial    {arg: {field: value}}            pre-filled value (needed for required arguments)
#   groups     {"Group name": [args..]}         accordion groups (default group: "Arguments")
#   extra      [arg specs]                      arguments that are not formals (e.g. labs(x = ))
#   help       {arg: "Description"}             short documentation excerpts for controls missing local Rd help
#   exclude    [args..]                         extra arguments to leave out
#   aes        "auto" | false | [names]         aesthetics for layer functions (from the geom's default_aes)
#   aes_from   "GeomHline"                      geom to read aesthetics from when the layer cannot be built bare
#   aes_exclude[names]                          aesthetics already mapped in the plot recipe
#   kinds_regex{"(colour|fill)$": "colour"}     kind by argument-name pattern (when no explicit hint matches)
#   group_prefixes {"Group": ["prefix."]}       accordion group by argument-name prefix
#   no_map     [aes names]                      these aesthetics can only be set (e.g. colour along a ribbon)
#   skip_values{arg: [values]}                  values the test sweep should not try (legal, but need other settings)
#   set_only   true                             aesthetics can only be set to a value, not mapped to a column
#   all_skip   [args..]                         left out of the "all arguments at once" test sample
#   dataset    "mpg"                            R expression giving the columns offered for mapping / vars
#   category   "Points and labels"              groups functions in the picker. Set topic.categoryFilter
#                                               to the label for the all-functions option to show a separate filter.
# Topic-level (or per-function) fields that are copied to the page unchanged and used by makeCode():
#   package    "ggrepel"                        package the functions live in (default: ggplot2). It must be installed;
#                                               declare it in pixi.toml and pin its browser version in scripts/setup_r.R
#   preamble   ["library(ggrepel)", ...]        lines placed before the plot code
#   assign     "p"                              name the plot recipe is assigned to
#   after      [parts]                          parts (like plot) placed after the plot, one per line
#   webr       ["ggrepel"]                      additional packages the playground installs on first use in webR
#   text_aes   ["tooltip", "data_id"]           aesthetics that take a character string (the value box is text, not a number)
#   site       {section, sectionBlurb, blurb, menu, order}
#                                               makes the page an extension package: build_site.R adds a home-page section
#                                               for it and a navbar entry under `menu` (default "Extensions"). Delete the
#                                               source file to remove the package; its generated files are cleaned up.
# Run from the project root:  Rscript scripts/build_topics.R [id ...]
suppressMessages({
  library(ggplot2)
  library(jsonlite)
})
source("scripts/argument_help.R")

ids <- commandArgs(trailingOnly = TRUE)
files <- list.files("topics/src", pattern = "\\.src\\.json$", full.names = TRUE)

POSITIONS <- c("identity", "dodge", "dodge2", "fill", "stack", "jitter", "jitterdodge", "nudge")
LINETYPES <- c("solid", "dashed", "dotted", "dotdash", "longdash", "twodash", "blank")
DEFAULT_EXCLUDE <- c("mapping", "data", "...", "na.rm", "inherit.aes", "stat", "key_glyph", "check.aes", "check.param")
report <- character()
problems <- character()  # collected so one run lists every bad hint

is_missing_default <- function(d) missing(d)
is_deprecated <- function(d) is.call(d) && identical(d[[1]], as.name("deprecated"))

infer_kind <- function(name, d) {
  if (name == "position" && is.character(d)) return(list(kind = "choice", choices = as.list(POSITIONS)))
  if (name == "orientation") return(list(kind = "choice", choices = list("x", "y")))
  if (is.logical(d) && length(d) == 1) return(list(kind = "logical"))
  if (is.call(d) && identical(d[[1]], as.name("c"))) {
    v <- tryCatch(eval(d), error = function(e) NULL)
    if (is.character(v)) return(list(kind = "choice", choices = as.list(v)))
    return(list(kind = "expr", inferred = TRUE))
  }
  if (is.character(d) && length(d) == 1) return(list(kind = "string", inferred = TRUE))
  if (is.numeric(d) && length(d) == 1) return(list(kind = "number"))
  list(kind = "expr", inferred = TRUE)
}

# Name-based kinds used when inference would otherwise leave a raw R expression (NULL/call defaults).
ARROWS <- c("arrow()", "arrow(length = unit(0.3, \"cm\"))", "arrow(type = \"closed\")")
default_regex_kind <- function(a) {
  if (grepl("(colour|fill)$", a)) return(list(kind = "colour"))
  if (grepl("linetype$", a)) return(list(kind = "choice", choices = as.list(LINETYPES[LINETYPES != "blank"])))
  if (grepl("(linewidth|size|alpha|stroke|shape|width|height|ratio|padding)$", a)) return(list(kind = "number"))
  if (a == "arrow") return(list(kind = "exprchoice", choices = as.list(ARROWS)))
  NULL
}

# `text` lists aesthetics that take a character string (the topic's `text_aes` hint)
value_kind <- function(a, text = character()) {
  if (a %in% text) return(list(valueKind = "text"))
  if (a %in% c("colour", "color", "fill", "ink", "paper", "accent") || grepl("(colour|color|fill)$", a)) return(list(valueKind = "colour"))
  if (a %in% c("linetype", "bordertype") || grepl("linetype$", a)) return(list(valueKind = "select", options = as.list(LINETYPES)))
  if (a == "fontface") return(list(valueKind = "select", options = list("plain", "bold", "italic", "bold.italic")))
  if (a == "family") return(list(valueKind = "select", options = list("sans", "serif", "mono")))
  list(valueKind = "num")
}

# The namespace a function (or geom) is looked up in: the function's package, else the topic's, else ggplot2.
pkg_of <- function(f, topic) f[["package"]] %||% topic[["package"]] %||% "ggplot2"
find_obj <- function(name, pkg) {
  for (p in unique(c(pkg, "ggplot2"))) {
    ns <- asNamespace(p)
    if (exists(name, ns, inherits = FALSE)) return(get(name, ns))
  }
  stop("cannot find ", name, " in ", pkg)
}

layer_aes <- function(f, pkg) {
  if (!is.null(f$aes_from)) return(names(find_obj(f$aes_from, pkg)$default_aes))
  x <- tryCatch(find_obj(f$name, pkg)(), error = function(e) NULL)
  if (is.null(x)) {
    problems <<- c(problems, paste0(f$name, ": cannot build the layer to read its aesthetics; set aes_from or aes: false"))
    return(character())
  }
  names(x$geom$default_aes)
}

as_kind <- function(k) if (is.character(k)) list(kind = k) else k

build_function <- function(f, topic) {
  pkg <- pkg_of(f, topic)
  # ggiraph's *_interactive layers only take `...`; their arguments are the plain geom's (`formals_from`)
  fun <- find_obj(f[["formals_from"]] %||% f$name, pkg)
  fm <- formals(fun)
  docs <- list(rd_help(f$name, pkg))
  if (identical(pkg, "ggiraph") && startsWith(f$name, "geom_")) docs <- c(docs, list(rd_help("interactive_parameters", pkg)))
  if (!is.null(f[["formals_from"]])) docs <- c(docs, list(rd_help(f[["formals_from"]])))
  if (pkg != "ggplot2") docs <- c(docs, list(rd_help(f$name)))
  # Some public wrappers take documented options through `...` and forward to a shared constructor.
  delegates <- intersect(all.names(body(fun), functions = TRUE),
                         c("continuous_scale", "discrete_scale", "binned_scale", "coord_cartesian"))
  if (grepl("^scale_.*_manual$", f$name)) delegates <- "discrete_scale"
  if (f$name %in% c("geom_density_2d", "geom_density_2d_filled")) delegates <- "geom_contour"
  docs <- c(docs, lapply(delegates, rd_help))
  hints <- list(kinds = f[["kinds"]], choices = f[["choices"]], exprchoices = f[["exprchoices"]], samples = f[["samples"]], initial = f[["initial"]])
  # aesthetics of a layer count as known names too (a hint may pre-fill one)
  is_layer <- grepl("^(geom|stat)_", f$name)
  aes_names <- if (is_layer && !isFALSE(f[["aes"]])) {
    aes <- unlist(f[["aes"]])
    if (is.character(aes) && !identical(aes, "auto")) aes else layer_aes(f, pkg)
  } else character()
  known <- c(names(fm), vapply(f[["extra"]] %||% list(), `[[`, "", "name"), aes_names)
  bad <- setdiff(unlist(f[["all_skip"]]), known)
  if (length(bad)) problems <<- c(problems, paste0(f$name, ": all_skip names unknown arguments: ", paste(bad, collapse = ", ")))
  f[["all_skip"]] <- setdiff(unlist(f[["all_skip"]]), bad)
  for (h in names(hints)) {
    bad <- setdiff(names(hints[[h]]), known)
    if (length(bad)) problems <<- c(problems, paste0(f$name, ": '", h, "' names unknown arguments: ", paste(bad, collapse = ", ")))
    hints[[h]] <- hints[[h]][setdiff(names(hints[[h]]), bad)]
  }
  for (h in c("kinds", "choices", "exprchoices", "samples", "initial")) f[[h]] <- f[[h]][setdiff(names(f[[h]]), bad_names <- setdiff(names(f[[h]]), known))]
  data_expr <- f[["dataset"]] %||% topic$dataset
  df <- if (!is.null(data_expr)) eval(parse(text = data_expr)) else NULL
  cols <- if (!is.null(df)) as.list(names(df)) else list()
  # a column that suits an aesthetic: few-level discrete for colour/shape/linetype, a many-valued number otherwise
  suggest <- function(a) {
    if (is.null(df)) return(NULL)
    nuniq <- vapply(df, function(x) length(unique(x)), 1L)
    small <- names(df)[!vapply(df, is.numeric, NA) & nuniq >= 2 & nuniq <= 6]
    big <- names(df)[vapply(df, is.numeric, NA) & nuniq > 6]
    discrete <- a %in% c("colour", "color", "fill", "shape", "linetype", "bordertype", "fontface", "family", "ink", "paper", "accent")
    pick <- if (discrete) small else big
    if (length(pick)) pick[[1]] else NULL
  }
  group_of <- function(a, default) {
    for (g in names(f[["groups"]])) if (a %in% unlist(f[["groups"]][[g]])) return(g)
    for (g in names(f[["group_prefixes"]])) if (any(startsWith(a, unlist(f[["group_prefixes"]][[g]])))) return(g)
    default
  }
  regex_kind <- function(a) {
    for (pat in names(f[["kinds_regex"]])) if (grepl(pat, a)) return(as_kind(f[["kinds_regex"]][[pat]]))
    NULL
  }
  # US-spelling twins (border.color next to border.colour) are left out
  twins <- names(fm)[grepl("color", names(fm)) & sub("color", "colour", names(fm)) %in% names(fm)]
  skip <- c(DEFAULT_EXCLUDE, unlist(f[["exclude"]]), twins)
  out <- list()

  # aesthetics (layers only)
  if (is_layer && !isFALSE(f[["aes"]])) {
    nm <- setdiff(aes_names, c("x", "y", unlist(f[["aes_exclude"]])))
    for (a in nm) {
      s <- c(list(name = a, kind = "aes", group = "Aesthetics", columns = cols, desc = "map to a column, or set one value"), value_kind(a, unlist(f[["text_aes"]] %||% topic[["text_aes"]])))
      s$suggest <- suggest(a)
      # fontface/family only take specific values, so they cannot be mapped to an arbitrary column
      if (a %in% c("fontface", "family") || a %in% unlist(f[["no_map"]]) || isTRUE(f[["set_only"]])) s$mapOK <- FALSE
      out[[length(out) + 1]] <- s
    }
  }

  for (a in names(fm)) {
    d <- fm[[a]]
    if (a %in% skip && is.null(f[["kinds"]][[a]]) && is.null(f[["choices"]][[a]]) && is.null(f[["exprchoices"]][[a]])) next
    if (!missing(d) && is_deprecated(d)) next
    desc <- if (missing(d)) "required" else paste("default:", paste(deparse(d), collapse = ""))
    spec <- if (!is.null(f[["choices"]][[a]])) list(kind = "choice", choices = as.list(f[["choices"]][[a]]))
      else if (!is.null(f[["exprchoices"]][[a]])) list(kind = "exprchoice", choices = as.list(f[["exprchoices"]][[a]]))
      else if (!is.null(f[["kinds"]][[a]])) as_kind(f[["kinds"]][[a]])
      else if (!is.null(regex_kind(a))) regex_kind(a)
      else if (missing(d)) { problems <<- c(problems, paste0(f$name, ": required argument '", a, "' needs a kind (kinds/choices/exprchoices) or exclude")); next }
      else {
        k <- infer_kind(a, d)
        if (identical(k$kind, "expr")) { r <- default_regex_kind(a); if (!is.null(r)) k <- r }
        k
      }
    spec$name <- a
    spec$desc <- desc
    spec$group <- group_of(a, "Arguments")
    if (spec$kind %in% c("vars", "aes")) spec$columns <- cols
    # a string argument's own default is always a valid value for the sweep to try
    if (identical(spec$kind, "string") && is.null(f[["samples"]][[a]]) && !missing(d) && is.character(d)) spec$samples <- list(d)
    if (isTRUE(spec$inferred) && is.null(spec$samples)) report <<- c(report, sprintf("  %s(%s): inferred %s", f$name, a, spec$kind))
    spec$inferred <- NULL
    out[[length(out) + 1]] <- spec
  }
  for (e in f[["extra"]]) {
    e$group <- e$group %||% group_of(e$name, "Arguments")
    if (e$kind %in% c("vars", "aes")) e$columns <- cols
    out[[length(out) + 1]] <- e
  }

  # hints that apply to any argument, however its kind was decided
  out <- lapply(out, function(a) {
    if (!is.null(f[["samples"]][[a$name]])) a$samples <- as.list(f[["samples"]][[a$name]])
    if (!is.null(f[["initial"]][[a$name]])) a$initial <- f[["initial"]][[a$name]]
    if (a$name %in% unlist(f[["all_skip"]])) a$allSkip <- TRUE
    if (!is.null(f[["skip_values"]][[a$name]])) a$skipValues <- as.list(f[["skip_values"]][[a$name]])
    if (a$kind %in% c("string", "expr") && is.null(a$samples)) {
      report <<- c(report, sprintf("  %s(%s): %s has no samples (skipped by the sweep)", f$name, a$name, a$kind))
    }
    a$subgroup <- a$subgroup %||% ""
    a$inherits <- list()
    a$rel <- FALSE
    a$help <- f$help[[a$name]] %||% topic$help[[a$name]] %||%
      argument_help(a$name, docs, aesthetic = identical(a$kind, "aes") || f$name == "annotate")
    if (is.null(a$help) && f$name %in% c("labs", "lims", "expand_limits", "xlim", "ylim", "wrap_plots")) {
      a$help <- docs[[1]]$arguments[["..."]]
    }
    a
  })
  # a name that is both an aesthetic and a parameter (e.g. width) is offered once, as the aesthetic
  dup <- duplicated(vapply(out, `[[`, "", "name"))
  if (any(dup)) {
    report <<- c(report, sprintf("  %s: dropped duplicate argument(s): %s", f$name, paste(vapply(out[dup], `[[`, "", "name"), collapse = ", ")))
    out <- out[!dup]
  }
  # order: aesthetics, then named groups in the order given, then the rest
  gorder <- c("Aesthetics", names(f[["groups"]]), names(f[["group_prefixes"]]), "Arguments")
  out <- out[order(match(vapply(out, `[[`, "", "group"), gorder), seq_along(out))]

  fn <- list(name = f$name, optional = isTRUE(f[["optional"]]), args = out)
  if (!is.null(f[["layout"]])) fn$layout <- f[["layout"]]
  if (!is.null(f[["category"]])) fn$category <- f[["category"]]
  if (!is.null(f[["plot"]])) fn$plot <- f[["plot"]]
  for (k in c("preamble", "assign", "after")) if (!is.null(f[[k]])) fn[[k]] <- f[[k]]
  fn
}

`%||%` <- function(a, b) if (is.null(a)) b else a

pending <- list()
for (file in files) {
  topic <- read_json(file)
  if (!identical(topic$builder, "auto")) next
  if (length(ids) && !topic$id %in% ids) next
  report <- character()
  topic$functions <- lapply(topic$functions, build_function, topic = topic)
  topic$builder <- NULL
  topic$dataset <- NULL
  topic$site <- NULL  # navigation metadata for build_site.R, not part of the page
  topic$text_aes <- NULL  # build-time hint
  topic$help <- NULL  # descriptions are copied to individual controls
  pending[[topic$id]] <- topic
  n <- vapply(topic$functions, function(f) length(f$args), 1L)
  cat(sprintf("%-16s %2d functions, %3d arguments\n", topic$id, length(n), sum(n)))
  if (length(report)) cat(paste(report, collapse = "\n"), "\n", sep = "")
}
unknown <- setdiff(ids, names(pending))
if (length(unknown)) problems <- c(problems, paste0("Unknown auto-built topic(s): ", paste(unknown, collapse = ", ")))
if (length(problems)) {
  cat("\nPROBLEMS (", length(problems), "):\n", paste0(" - ", problems, collapse = "\n"), "\n", sep = "")
  quit(status = 1)
}
for (topic in pending) {
  write_json(topic, file.path("topics", paste0(topic$id, ".json")), auto_unbox = TRUE, pretty = TRUE, null = "null")
}
# a topic whose source file is gone (a removed package) leaves no page definition behind
if (!length(ids)) {
  have <- sub("\\.src\\.json$", "", basename(files))
  for (f in list.files("topics", pattern = "\\.json$", full.names = TRUE)) {
    if (!sub("\\.json$", "", basename(f)) %in% have) { file.remove(f); cat("removed ", f, " (no source)\n", sep = "") }
  }
}
