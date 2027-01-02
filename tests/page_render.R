# Runs the page's own render_code() (taken from _playground.qmd) on plot code, as webR does.
# Usage: Rscript tests/page_render.R <samples.json> [n]   - renders n samples (default 5) and reports each result
#        Rscript tests/page_render.R -e '<R code>'          - renders one piece of code
# Source it (`source("tests/page_render.R")`) to get load_render_code().
suppressMessages({ library(ggplot2); library(jsonlite) })
load_render_code <- function(qmd = "_playground.qmd") {
  lines <- readLines(qmd, warn = FALSE)
  start <- grep("^```\\{webr\\}", lines)[1]
  end <- start + which(lines[(start + 1):length(lines)] == "```")[1]
  chunk <- lines[(start + 1):(end - 1)]
  chunk <- chunk[!grepl("^#\\|", chunk)]
  env <- globalenv()
  eval(parse(text = chunk), envir = env)
  env$render_code
}
if (sys.nframe() == 0) {
  render_code <- load_render_code()
  args <- commandArgs(trailingOnly = TRUE)
  codes <- if (identical(args[1], "-e")) list(list(name = "-e", label = "", code = args[2])) else {
    s <- fromJSON(args[1], simplifyVector = FALSE)
    s[seq_len(min(length(s), if (length(args) > 1) as.integer(args[2]) else 5))]
  }
  for (s in codes) {
    out <- fromJSON(render_code(s$code))
    kind <- if (!is.null(out$error)) paste("ERROR:", out$error) else if (!is.null(out$html)) sprintf("html %d bytes", nchar(out$html)) else sprintf("png %d bytes", nchar(out$png))
    cat(sprintf("%-22s %-28s %s | ms %s\n", s$name, s$label, kind, paste(unlist(out$ms), collapse = "/")))
    if (length(out$warnings)) cat("   warnings:", paste(unlist(out$warnings), collapse = "; "), "\n")
  }
}
