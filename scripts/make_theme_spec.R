# Generates topics/theme.json: the hand-written topics/src/theme.src.json with the argument list of
# ggplot2::theme() filled in (one entry per argument).
# Run from the project root:  Rscript scripts/make_theme_spec.R
# The site's browser ggplot2 (webR repo) is 4.0.3; check this against the version used here.
suppressMessages({
  library(ggplot2)
  library(jsonlite)
})
source("scripts/argument_help.R")

et <- get_element_tree()
args <- setdiff(names(formals(theme)), c("...", "complete", "validate"))
doc <- rd_help("theme")

class_of <- function(x) {
  cl <- x$class
  if (is.character(cl)) paste(cl, collapse = "|") else if (inherits(cl, "S7_class")) cl@name else "other"
}

# Valid values for arguments that take a string (the element tree does not list them).
choices <- list(
  legend.position = c("right", "left", "top", "bottom", "inside", "none"),
  legend.direction = c("horizontal", "vertical"),
  legend.location = c("panel", "plot"),
  legend.box = c("horizontal", "vertical"),
  legend.box.just = c("top", "bottom", "left", "right", "center"),
  legend.text.position = c("top", "bottom", "left", "right"),
  legend.title.position = c("top", "bottom", "left", "right"),
  strip.clip = c("on", "off", "inherit"),
  strip.placement = c("inside", "outside"),
  plot.title.position = c("panel", "plot"),
  plot.caption.position = c("panel", "plot"),
  plot.tag.location = c("margin", "plot", "panel")
)
just <- c("center", "left", "right", "top", "bottom")
justification <- list(
  legend.key.justification = just,
  legend.justification = just,
  legend.justification.top = just,
  legend.justification.bottom = just,
  legend.justification.left = just,
  legend.justification.right = just,
  legend.justification.inside = just,
  plot.tag.position = c("topleft", "top", "topright", "left", "right", "bottomleft", "bottom", "bottomright")
)

kind_of <- function(name, cls) {
  if (name %in% names(choices)) return("choice")
  if (name %in% names(justification)) return("justification")
  if (name == "legend.position.inside") return("pair")
  if (name == "aspect.ratio") return("number")
  if (cls == "logical") return("logical")
  if (grepl("margin", cls)) return("margin")
  if (grepl("unit", cls)) return("unit")
  switch(cls,
    element_line = "line", element_rect = "rect", element_text = "text",
    element_point = "point", element_polygon = "polygon", element_geom = "geom",
    stop("unclassified argument: ", name, " (", cls, ")")
  )
}

# group / subgroup used for the sidebar accordions
placement <- function(name) {
  base <- c("line", "rect", "text", "title", "point", "polygon", "geom", "spacing", "margins", "aspect.ratio")
  if (name %in% base) return(c("Base elements", ""))
  if (startsWith(name, "axis.")) {
    sub <- if (grepl("^axis\\.minor\\.ticks\\.length", name)) "Minor tick lengths"
      else if (grepl("^axis\\.minor\\.ticks", name)) "Minor ticks"
      else if (grepl("^axis\\.ticks\\.length", name)) "Tick lengths"
      else if (grepl("^axis\\.ticks", name)) "Ticks"
      else if (grepl("^axis\\.line", name)) "Lines"
      else if (grepl("^axis\\.text", name)) "Text"
      else "Titles"
    return(c("Axis", sub))
  }
  if (startsWith(name, "legend.")) {
    sub <- if (grepl("text|title", name)) "Text and title"
      else if (grepl("key", name)) "Keys"
      else if (grepl("background|frame|ticks|axis.line", name)) "Background, frame, ticks"
      else "Layout"
    return(c("Legend", sub))
  }
  if (startsWith(name, "panel.")) {
    sub <- if (grepl("grid", name)) "Grid"
      else if (grepl("spacing|widths|heights|ontop", name)) "Spacing and size"
      else "Background and border"
    return(c("Panel", sub))
  }
  if (startsWith(name, "plot.")) {
    sub <- if (grepl("title|subtitle|caption|tag", name)) "Title, subtitle, caption, tag" else "Background and margin"
    return(c("Plot", sub))
  }
  if (startsWith(name, "strip.")) return(c("Strip", ""))
  stop("no group for argument: ", name)
}

spec <- lapply(args, function(name) {
  el <- et[[name]]
  cls <- class_of(el)
  kind <- kind_of(name, cls)
  pl <- placement(name)
  out <- list(
    name = name, group = pl[[1]], subgroup = pl[[2]], kind = kind,
    desc = if (is.character(el$description)) el$description else "",
    inherits = as.list(as.character(el$inherit)),
    rel = grepl("rel", cls)
  )
  out$help <- doc$arguments[[name]]
  if (is.null(out$help) && nzchar(out$desc)) out$help <- out$desc
  if (kind == "choice") out$choices <- as.list(choices[[name]])
  if (kind == "justification") out$choices <- as.list(justification[[name]])
  out
})

topic <- read_json("topics/src/theme.src.json")
topic$functions <- lapply(topic$functions, function(f) {
  if (identical(f$args, "$theme")) f$args <- spec
  f
})
write_json(topic, "topics/theme.json", auto_unbox = TRUE, pretty = TRUE, null = "null")
cat("wrote topics/theme.json:", length(spec), "arguments (ggplot2", as.character(packageVersion("ggplot2")), ")\n")
print(table(vapply(spec, `[[`, "", "kind")))
print(table(vapply(spec, `[[`, "", "group")))
