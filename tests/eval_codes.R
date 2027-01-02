# Evaluate generated sample codes the way the page does, and report failures.
# Usage: Rscript tests/eval_codes.R [samples.json ...]   (default: tests/sample_codes.json)
# EVAL_SHARD="k/n" evaluates only every n-th sample (offset k); tests/run_sweep.sh runs the shards as separate processes.
# (fork()-based parallelism crashes R on macOS, and socket clusters need local port binding.)
suppressMessages({ library(ggplot2); library(jsonlite) })
# widget_html() is the page's own helper for interactive (ggiraph) output; the extension packages come from R_LIBS
if (file.exists("_playground.qmd")) { source("tests/page_render.R"); load_render_code(); widget_html <- get("widget_html", globalenv()) }
cat("ggplot2", as.character(packageVersion("ggplot2")), "\n")
files <- commandArgs(trailingOnly = TRUE)
if (!length(files)) files <- "tests/sample_codes.json"
shard <- as.integer(strsplit(Sys.getenv("EVAL_SHARD", "0/1"), "/")[[1]])

eval_one <- function(s) {
  f <- tempfile(fileext = ".png")
  warns <- character()
  res <- tryCatch(withCallingHandlers({
    # Open the PNG device first, as the page does: ggplot2 measures text while building,
    # and with no device open R would start a default one (Rplots.pdf, or webR's canvas).
    png(f, width = 400, height = 300, res = 72)
    p <- eval(parse(text = s$code))
    if (inherits(p, "htmlwidget")) {
      # ggiraph: girafe() has already drawn the plot into SVG; check the widget can become a page document
      stopifnot(nchar(widget_html(p)) > 1000)
    } else {
      # a patchwork is composed from its plots, as in the page's render_code()
      gt <- if (inherits(p, "patchwork")) patchwork::patchworkGrob(p) else ggplot_gtable(ggplot_build(p))
      grid::grid.newpage(); grid::grid.draw(gt)
    }
    dev.off()
    "ok"
  }, warning = function(w) { warns <<- c(warns, conditionMessage(w)); invokeRestart("muffleWarning") }),
  error = function(e) { while (!is.null(dev.list())) dev.off(); paste("ERROR:", conditionMessage(e)) })
  while (!is.null(dev.list())) dev.off()
  unlink(f)
  list(name = s$name, label = s$label, res = res, warns = unique(warns), code = s$code)
}

total <- 0; errors <- 0; warned <- 0
for (file in files) {
  samples <- fromJSON(file, simplifyVector = FALSE)
  samples <- samples[(seq_along(samples) - 1) %% shard[2] == shard[1]]
  results <- lapply(samples, eval_one)
  bad <- Filter(function(r) !is.list(r) || r$res != "ok" || length(r$warns), results)
  e <- sum(vapply(results, function(r) !is.list(r) || r$res != "ok", NA)); w <- length(bad) - e
  total <- total + length(samples); errors <- errors + e; warned <- warned + w
  cat(sprintf("%-34s %4d samples, %d errors, %d warnings-only\n", basename(file), length(samples), e, w))
  for (r in bad) {
    if (!is.list(r)) { cat("- worker failed\n"); next }
    cat(sprintf("  - %s [%s]: %s%s\n", r$name, r$label, substr(gsub("\n", " ", r$res), 1, 170),
                if (length(r$warns)) paste0(" | WARN: ", substr(paste(r$warns, collapse = "; "), 1, 150)) else ""))
  }
}
cat(sprintf("TOTAL %d samples, %d errors, %d warnings-only\n", total, errors, warned))
quit(status = if (errors) 1 else 0)
