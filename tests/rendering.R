# Run from the project root: Rscript tests/rendering.R
source("tests/page_render.R")
render_code <- load_render_code()

test_rendering <- function() {
  plot <- 'ggplot(mpg, aes(displ, hwy)) + geom_point()'
  invisible(render_code(plot))
  device_file <- tempfile(fileext = ".png")
  png(device_file)
  device <- dev.cur()
  on.exit({
    if (device %in% dev.list()) dev.off(device)
    unlink(device_file)
  }, add = TRUE)
  devices <- dev.list()
  before <- list.files(tempdir(), recursive = TRUE, all.files = TRUE)
  out <- jsonlite::fromJSON(render_code(plot))
  stopifnot("a valid plot must produce a PNG" = is.character(out$png),
            "successful rendering must preserve other devices" = identical(dev.list(), devices))
  out <- jsonlite::fromJSON(render_code('stop("expected render failure")'))
  stopifnot("render errors must remain visible" = identical(out$error, "expected render failure"),
            "failed rendering must preserve other devices" = identical(dev.list(), devices),
            "PNG files must be cleaned on success and error" =
              identical(list.files(tempdir(), recursive = TRUE, all.files = TRUE), before))

  attachments <- search()
  out <- jsonlite::fromJSON(render_code(paste("library(ggrepel); lesson_data <- mpg;", plot)))
  stopifnot("extension preambles must render" = is.character(out$png),
            "lesson data must stay out of the global environment" =
              !exists("lesson_data", envir = globalenv(), inherits = FALSE),
            "extension packages must be detached after rendering" = identical(search(), attachments),
            "extension namespaces must stay loaded" = isNamespaceLoaded("ggrepel"))
  out <- jsonlite::fromJSON(render_code('library(ggrepel); stop("expected extension failure")'))
  stopifnot("failed extension renders must detach packages" = identical(search(), attachments),
            "failed extension renders must report the original error" =
              identical(out$error, "expected extension failure"))

  topic <- jsonlite::read_json("topics/scales.json")
  fn <- Filter(function(f) f$name == "scale_y_discrete", topic$functions)[[1]]
  code <- paste(sub("$fn", 'scale_y_discrete(limits = rev(sort(unique(mpg$class))))', unlist(fn$plot), fixed = TRUE), collapse = " + ")
  f <- tempfile(fileext = ".png")
  on.exit(unlink(f), add = TRUE)
  png(f)
  built <- ggplot_build(eval(parse(text = code)))
  stopifnot("the Y scale must apply to the class variable" =
              identical(built$layout$panel_params[[1]]$y$get_labels(), rev(sort(unique(mpg$class)))),
            "boxes must occupy categorical Y positions rather than highway mileage" =
              setequal(as.numeric(built$data[[1]]$y), seq_along(unique(mpg$class))))
  dev.off()

  suppressMessages(library(ggiraph))
  widget <- girafe(ggobj = ggplot(mpg, aes(displ, hwy)) + geom_point_interactive(aes(tooltip = model)))
  invisible(widget_html(widget))
  before <- list.files(tempdir(), recursive = TRUE, all.files = TRUE)
  html <- widget_html(widget)
  stopifnot("widget fonts must be embedded" = grepl("data:font/", html, fixed = TRUE),
            "relative font URLs must not escape the widget" = !grepl("url\\([\"']?\\.\\./fonts/", html),
            "widget directories must be cleaned" =
              identical(list.files(tempdir(), recursive = TRUE, all.files = TRUE), before))
  cat("renderer and discrete-scale tests passed\n")
}
test_rendering()
